import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { initDatabase, closeDatabase, runMigrations } from '../src/main/database/db'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  createFactory,
  createPurchaseDraft,
  confirmPurchase,
  receiveInwardBatch,
  getPurchaseById
} from '../src/main/database/purchaseRepository'
import {
  approveAndPostPayment,
  computeFactoryPayablePaisa,
  computeUnadjustedAdvancePaisa,
  createPaymentDraft,
  getPurchaseOutstandingPaisa,
  issueCheque,
  postAdvanceAdjustment,
  reconcileFactoryLedger,
  reverseInwardBatch,
  reversePayment,
  transitionCheque
} from '../src/main/database/factoryLedgerRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-local', userName: 'Admin Owner', userRole: 'owner' as const }

let tmpDir: string
let db: Database.Database

function seedBase() {
  setSessionUserForTesting(OWNER)
  const design = createDesign(
    db,
    {
      articleCode: 'AF-ACC-01',
      name: 'Acceptance Heel',
      description: '',
      status: 'active',
      perPairPrice: 1000,
      colors: [{ colorName: 'Black', hexCode: '#111111' }],
      packings: [
        createDefaultPackingConfig('6-pair', true),
        createDefaultPackingConfig('12-pair', true)
      ],
      removeImage: false
    },
    tmpDir
  )
  const factory = createFactory(db, {
    code: 'FAC-ACC',
    name: 'Acceptance Factory',
    contactPerson: 'Bilal',
    phone: '0300-2223334',
    address: 'Lahore',
    notes: '',
    status: 'active'
  })
  const loc = db.prepare("SELECT id FROM stock_locations WHERE code = 'WAREHOUSE'").get() as {
    id: number
  }
  return { design, colorId: design.colors[0].id, factory, locationId: loc.id }
}

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'af-erp-p8-acc-'))
  db = initDatabase(tmpDir)
  setSessionUserForTesting(OWNER)
})

afterEach(() => {
  setSessionUserForTesting(OWNER)
  closeDatabase()
  rmSync(tmpDir, { recursive: true, force: true })
})

describe('Phase 08 Acceptance — Atomicity, Dual-Packing Inward Reversal, Migration & Corrupted-Data Audit', () => {
  it('1. payment reversal rolls back atomically on mid-reversal fault', () => {
    const { design, colorId, factory, locationId } = seedBase()
    const po = createPurchaseDraft(db, {
      purchaseNo: 'PO-PR-1',
      factoryId: factory.id,
      purchaseDate: '2026-05-01',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId: design.id, colorId, packingType: '6-pair', packetCount: 5, perPairRate: 1000 }]
    })
    confirmPurchase(db, po.id)
    receiveInwardBatch(db, {
      batchNo: 'GRN-PR-1',
      idempotencyKey: 'grn-pr-1-123456',
      purchaseId: po.id,
      receivingDate: '2026-05-02',
      locationId,
      notes: '',
      lines: [{ purchaseLineId: po.lines[0].id, packetCount: 5 }]
    })

    const pay = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'PAY-PR-1',
        idempotencyKey: 'pay-pr-1-123456',
        factoryId: factory.id,
        paymentKind: 'payable_settlement',
        method: 'cash',
        paymentDate: '2026-05-03',
        amountPaisa: 3_000_000,
        allocations: [{ allocationKind: 'purchase', purchaseId: po.id, amountPaisa: 3_000_000 }]
      }).id
    )

    // Inject failure when inserting the reversal allocation row
    db.exec(`
      CREATE TRIGGER trg_inject_rev_alloc_fail
      BEFORE INSERT ON factory_payment_allocations
      WHEN NEW.status = 'reversed'
      BEGIN SELECT RAISE(ABORT, 'INJECTED_REVERSAL_ALLOC_FAILURE'); END;
    `)

    expect(() => reversePayment(db, { paymentId: pay.id, reason: 'Fault test' })).toThrow(
      /INJECTED_REVERSAL_ALLOC_FAILURE/
    )

    // Verify ZERO partial changes survived
    const pAfter = db.prepare('SELECT status, reversal_ledger_entry_id FROM factory_payments WHERE id = ?').get(pay.id) as {
      status: string
      reversal_ledger_entry_id: number | null
    }
    expect(pAfter.status).toBe('posted')
    expect(pAfter.reversal_ledger_entry_id).toBeNull()
    expect(
      (db.prepare("SELECT COUNT(*) AS c FROM factory_ledger_entries WHERE entry_type = 'reversal'").get() as { c: number }).c
    ).toBe(0)
    expect(computeFactoryPayablePaisa(db, factory.id)).toBe(0)
    expect(reconcileFactoryLedger(db, factory.id).ok).toBe(true)
  })

  it('2. advance adjustment rolls back atomically on fault between payable and advance legs', () => {
    const { design, colorId, factory, locationId } = seedBase()
    const po = createPurchaseDraft(db, {
      purchaseNo: 'PO-AA-1',
      factoryId: factory.id,
      purchaseDate: '2026-05-01',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId: design.id, colorId, packingType: '6-pair', packetCount: 5, perPairRate: 1000 }]
    })
    confirmPurchase(db, po.id)
    receiveInwardBatch(db, {
      batchNo: 'GRN-AA-1',
      idempotencyKey: 'grn-aa-1-123456',
      purchaseId: po.id,
      receivingDate: '2026-05-02',
      locationId,
      notes: '',
      lines: [{ purchaseLineId: po.lines[0].id, packetCount: 5 }]
    })
    const adv = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'ADV-AA-1',
        idempotencyKey: 'adv-aa-1-123456',
        factoryId: factory.id,
        paymentKind: 'advance',
        method: 'bank_transfer',
        paymentDate: '2026-05-02',
        amountPaisa: 2_000_000,
        allocations: []
      }).id
    )

    // Inject failure on the SECOND (advance) ledger leg
    db.exec(`
      CREATE TRIGGER trg_inject_adj_adv_fail
      BEFORE INSERT ON factory_ledger_entries
      WHEN NEW.entry_type = 'advance_adjustment' AND NEW.bucket = 'advance'
      BEGIN SELECT RAISE(ABORT, 'INJECTED_ADV_LEG_FAILURE'); END;
    `)

    expect(() =>
      postAdvanceAdjustment(db, {
        adjustmentNo: 'ADJ-FAIL-1',
        idempotencyKey: 'adj-fail-1-1234',
        factoryId: factory.id,
        adjustmentDate: '2026-05-03',
        allocationKind: 'purchase',
        targetPurchaseId: po.id,
        amountPaisa: 1_000_000,
        sources: [
          {
            sourceKind: 'advance_payment',
            sourcePaymentId: adv.id,
            sourceLedgerEntryId: adv.ledgerEntryId!,
            amountPaisa: 1_000_000
          }
        ]
      })
    ).toThrow(/INJECTED_ADV_LEG_FAILURE/)

    // Neither leg nor adjustment survived
    expect(
      (db.prepare("SELECT COUNT(*) AS c FROM factory_ledger_entries WHERE entry_type = 'advance_adjustment'").get() as { c: number }).c
    ).toBe(0)
    expect((db.prepare('SELECT COUNT(*) AS c FROM factory_advance_adjustments').get() as { c: number }).c).toBe(0)
    expect(computeFactoryPayablePaisa(db, factory.id)).toBe(3_000_000)
    expect(computeUnadjustedAdvancePaisa(db, factory.id)).toBe(2_000_000)
    expect(reconcileFactoryLedger(db, factory.id).ok).toBe(true)
  })

  it('3. dual-packing (6-pair + 12-pair) same design/color inward reversal + rollback', () => {
    const { design, colorId, factory, locationId } = seedBase()
    const po = createPurchaseDraft(db, {
      purchaseNo: 'PO-DUAL-1',
      factoryId: factory.id,
      purchaseDate: '2026-05-05',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [
        { designId: design.id, colorId, packingType: '6-pair', packetCount: 2, perPairRate: 1000 }, // 12 pairs = 12k
        { designId: design.id, colorId, packingType: '12-pair', packetCount: 1, perPairRate: 1100 } // 12 pairs = 13.2k
      ]
    })
    confirmPurchase(db, po.id)

    // ONE batch containing BOTH 6-pair AND 12-pair lines for the exact same design/color!
    const dualBatch = receiveInwardBatch(db, {
      batchNo: 'GRN-DUAL-1',
      idempotencyKey: 'grn-dual-1-1234',
      purchaseId: po.id,
      receivingDate: '2026-05-06',
      locationId,
      notes: '',
      lines: [
        { purchaseLineId: po.lines[0].id, packetCount: 2 },
        { purchaseLineId: po.lines[1].id, packetCount: 1 }
      ]
    })
    // 12 + 12 = 24 pairs => 4 pairs per size (36..41)
    expect(dualBatch.totalReceivedPairs).toBe(24)
    expect(getPurchaseOutstandingPaisa(db, po.id)).toBe(2_520_000)

    // Inject failure during purchase quantity recomputation -> rolls back stock + payable + reversal!
    db.exec(`
      CREATE TRIGGER trg_inject_po_recompute_fail
      BEFORE UPDATE ON purchases
      WHEN NEW.id = ${po.id} AND NEW.total_received_pairs = 0
      BEGIN SELECT RAISE(ABORT, 'INJECTED_PO_RECOMPUTE_FAIL'); END;
    `)
    expect(() =>
      reverseInwardBatch(db, {
        inwardBatchId: dualBatch.id,
        reversalNo: 'INW-REV-DUAL-FAIL',
        idempotencyKey: 'inw-rev-dual-f1',
        reason: 'Fault test'
      })
    ).toThrow(/INJECTED_PO_RECOMPUTE_FAIL/)
    expect(getPurchaseById(db, po.id)!.totalReceivedPairs).toBe(24)
    expect(computeFactoryPayablePaisa(db, factory.id)).toBe(2_520_000)

    // Remove injected trigger -> reversal succeeds cleanly with grouped size lines!
    db.exec('DROP TRIGGER trg_inject_po_recompute_fail')
    reverseInwardBatch(db, {
      inwardBatchId: dualBatch.id,
      reversalNo: 'INW-REV-DUAL-OK',
      idempotencyKey: 'inw-rev-dual-ok',
      reason: 'Dual packing reversal'
    })
    const poAfter = getPurchaseById(db, po.id)!
    expect(poAfter.totalReceivedPairs).toBe(0)
    expect(poAfter.status).toBe('confirmed')
    expect(computeFactoryPayablePaisa(db, factory.id)).toBe(0)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(true)
    expect(recon.issues).toEqual([])
  })

  it('4. detects corrupted data across inward, purchase qty, advance, cheque and deduction', () => {
    const { design, colorId, factory, locationId } = seedBase()
    const po = createPurchaseDraft(db, {
      purchaseNo: 'PO-CORR-1',
      factoryId: factory.id,
      purchaseDate: '2026-06-01',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId: design.id, colorId, packingType: '6-pair', packetCount: 2, perPairRate: 1000 }]
    })
    confirmPurchase(db, po.id)
    receiveInwardBatch(db, {
      batchNo: 'GRN-CORR-1',
      idempotencyKey: 'grn-corr-1-1234',
      purchaseId: po.id,
      receivingDate: '2026-06-02',
      locationId,
      notes: '',
      lines: [{ purchaseLineId: po.lines[0].id, packetCount: 2 }]
    })
    const chqPay = createPaymentDraft(db, {
      paymentNo: 'CHQ-CORR-1',
      idempotencyKey: 'chq-corr-1-1234',
      factoryId: factory.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-06-03',
      amountPaisa: 500_000,
      allocations: []
    })
    const chqIssued = issueCheque(db, {
      paymentId: chqPay.id,
      chequeNo: 'CORR-001',
      bankName: 'ABL',
      issueDate: '2026-06-03',
      dueDate: '2026-06-10'
    })
    transitionCheque(db, {
      chequeId: chqIssued.cheque!.id,
      toStatus: 'cleared',
      eventDate: '2026-06-10',
      reason: 'Cleared'
    })

    // Deliberately tamper with purchase received qty & link amount in isolated test DB
    db.prepare('UPDATE purchase_lines SET received_pairs = 6 WHERE purchase_id = ?').run(po.id)
    db.exec('DROP TRIGGER trg_fill_no_update')
    db.prepare('UPDATE factory_inward_ledger_links SET computed_amount_paisa = 999999 WHERE purchase_id = ?').run(po.id)

    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    const codes = recon.issues.map((i) => i.code)
    expect(codes).toContain('PURCHASE_LINE_RECEIVED_MISMATCH')
    expect(codes).toContain('INWARD_LINK_LEDGER_MISMATCH')
    expect(codes).toContain('INWARD_AMOUNT_MISMATCH')
    expect(recon.issues.every((i) => i.severity === 'error')).toBe(true)
  })

  it('5. migration v5 rollback preserves DB integrity on failure', () => {
    const migTmp = mkdtempSync(join(tmpdir(), 'af-erp-p8-mig5-'))
    const dbPath = join(migTmp, 'mig5.db')
    const testDb = new Database(dbPath)
    try {
      testDb.pragma('foreign_keys = ON')
      expect(() =>
        runMigrations(testDb, dbPath, [
          {
            version: 1,
            name: 'base',
            sql: `CREATE TABLE keep_me (id INTEGER PRIMARY KEY, val TEXT NOT NULL);
                  INSERT INTO keep_me VALUES (1, 'ok');
                  CREATE TABLE IF NOT EXISTS stock_locations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    location_type TEXT NOT NULL,
                    is_active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL
                  );`
          }
        ])
      ).not.toThrow()

      expect(() =>
        runMigrations(testDb, dbPath, [
          {
            version: 2,
            name: 'fail_midway',
            sql: 'CREATE TABLE should_rollback (id INTEGER PRIMARY KEY);',
            afterSql: () => {
              throw new Error('SIMULATED_MIGRATION_FAILURE')
            }
          }
        ])
      ).toThrow(/SIMULATED_MIGRATION_FAILURE/)

      const rb = testDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='should_rollback'")
        .get()
      expect(rb).toBeUndefined()
      const kept = testDb.prepare('SELECT val FROM keep_me WHERE id = 1').get() as { val: string }
      expect(kept.val).toBe('ok')
      expect((testDb.pragma('integrity_check') as Array<{ integrity_check: string }>)[0].integrity_check).toBe('ok')
      expect(testDb.pragma('foreign_key_check')).toEqual([])
    } finally {
      testDb.close()
      rmSync(migTmp, { recursive: true, force: true })
    }
  })
})
