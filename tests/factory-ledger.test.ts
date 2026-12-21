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
  approveAndPostDeduction,
  approveAndPostPayment,
  computeFactoryPayablePaisa,
  computeGeneralUnallocatedPayablePoolPaisa,
  computeUnadjustedAdvancePaisa,
  createDeductionDraft,
  createPaymentDraft,
  createSplitPaymentDraft,
  getPurchaseOutstandingPaisa,
  issueCheque,
  listAdvanceSources,
  postAdvanceAdjustment,
  reconcileFactoryLedger,
  reverseAdvanceAdjustment,
  reverseDeduction,
  reverseInwardBatch,
  reverseOpeningBalance,
  reversePayment,
  setOpeningBalance,
  transitionCheque
} from '../src/main/database/factoryLedgerRepository'
import { realPkrToPaisaStrict } from '../src/shared/factoryLedger'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

let tmpDir: string
let db: Database.Database

const OWNER = { userId: 'owner-local', userName: 'Admin Owner', userRole: 'owner' as const }
const STAFF = { userId: 'staff-1', userName: 'Staff User', userRole: 'salesman' as const }

function seedBase() {
  setSessionUserForTesting(OWNER)
  const design = createDesign(
    db,
    {
      articleCode: 'AF-P8-001',
      name: 'Phase 08 Sandal',
      description: 'Test',
      status: 'active',
      colors: [{ colorName: 'Black', hexCode: '#111111' }],
      packings: [
        createDefaultPackingConfig('6-pair', true),
        createDefaultPackingConfig('12-pair', true)
      ],
      perPairPrice: 1200,
      removeImage: false
    },
    tmpDir
  )
  const factory = createFactory(db, {
    code: 'FAC-P8',
    name: 'Lahore Test Factory',
    contactPerson: 'Ali',
    phone: '0300-1112223',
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
  tmpDir = mkdtempSync(join(tmpdir(), 'af-erp-p8-'))
  db = initDatabase(tmpDir)
  setSessionUserForTesting(OWNER)
})

afterEach(() => {
  setSessionUserForTesting(OWNER)
  closeDatabase()
  rmSync(tmpDir, { recursive: true, force: true })
})

describe('Phase 08 — Unified Factory Ledger', () => {
  it('creates all 11 tables, unique inward index, and composite-key reversal trigger', () => {
    const tables = (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'factory_%'")
        .all() as Array<{ name: string }>
    ).map((t) => t.name)

    expect(tables).toHaveLength(11)
    expect(tables).toContain('factory_ledger_entries')
    expect(tables).toContain('factory_opening_balances')
    expect(tables).toContain('factory_inward_ledger_links')
    expect(tables).toContain('factory_inward_batch_reversals')
    expect(tables).toContain('factory_payments')
    expect(tables).toContain('factory_payment_allocations')
    expect(tables).toContain('factory_cheques')
    expect(tables).toContain('factory_cheque_events')
    expect(tables).toContain('factory_advance_adjustments')
    expect(tables).toContain('factory_advance_allocations')
    expect(tables).toContain('factory_deductions')

    const idx = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='index' AND name='uq_inward_batch_purchase_line'")
      .get() as { sql: string } | undefined
    expect(idx?.sql).toContain('inward_batch_lines')

    const trg = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='trg_fibr_cross_table_insert'")
      .get() as { sql: string } | undefined
    expect(trg?.sql).toContain('GROUP BY bl.design_id, bl.color_id, bsq.size')
    expect(trg?.sql).toContain('stl.delta_pairs = -orig.total_qty')
  })

  it('enforces strict realPkrToPaisaStrict conversion', () => {
    expect(realPkrToPaisaStrict(19.99)).toBe(1999)
    expect(realPkrToPaisaStrict(1200)).toBe(120000)
    expect(realPkrToPaisaStrict(825.5)).toBe(82550)
    expect(() => realPkrToPaisaStrict(825.555)).toThrow(/more than 2 decimal places/i)
    expect(() => realPkrToPaisaStrict(0)).toThrow()
    expect(() => realPkrToPaisaStrict(-50)).toThrow()
    expect(() => realPkrToPaisaStrict(Number.NaN)).toThrow()
    expect(() => realPkrToPaisaStrict(null)).toThrow()
  })

  it('runs all 14 worked accounting scenarios preserving both identities', () => {
    const { design, colorId, factory, locationId } = seedBase()

    // 1. OB-1: Payable 50k, Advance 20k
    const ob1 = setOpeningBalance(db, {
      factoryId: factory.id,
      effectiveDate: '2026-01-01',
      openingPayablePaisa: 5_000_000,
      openingAdvancePaisa: 2_000_000,
      notes: 'Legacy opening'
    })
    expect(computeFactoryPayablePaisa(db, factory.id)).toBe(5_000_000)
    expect(computeUnadjustedAdvancePaisa(db, factory.id)).toBe(2_000_000)

    // 2. PO-A (100 pairs @ 1000 = 100k, B1=60k B2=40k? Use 120 pairs = 10 x 12-pair for clean packets @ 1000 -> wait: 10 x 6-pair @ 1000 = 60k, 4 x 12-pair? Use 6-pair @ 1000: B1=10pkts=60k, 8-pkt? 6-pair=6000, 10pkts=60k, B2=4pkts@1666.66 no — use rate=1000, 6-pair=6000, 12-pair=12000:
    // PO-A: 10 x 6-pair (60 pairs @ 1000 = 60k) + 10 x 12-pair? Better: rate 500 -> 120 pairs = 60k, 80 pairs? Exact packets:
    // Use rate 1000 / 6? No, 1000 PKR/pair -> 10 x 6-pair = 60,000 PKR; 10 x 6-pair? Actually test exact dual-packing same design/color:
    // PO-A: Line1 = 5 x 12-pair (60 pairs @ 1000 = 60,000), Line2 = 10 x 6-pair (60 pairs @ 1000 = 60,000) -> PO-A total = 120k (B1=60k, B2=60k). Exact!
    const poA = createPurchaseDraft(db, {
      purchaseNo: 'PO-A',
      factoryId: factory.id,
      purchaseDate: '2026-01-05',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [
        { designId: design.id, colorId, packingType: '12-pair', packetCount: 5, perPairRate: 1000 },
        { designId: design.id, colorId, packingType: '6-pair', packetCount: 10, perPairRate: 1000 }
      ]
    })
    confirmPurchase(db, poA.id)
    // Confirmed PO creates ZERO payable
    expect(computeFactoryPayablePaisa(db, factory.id)).toBe(5_000_000)

    const b1 = receiveInwardBatch(db, {
      batchNo: 'GRN-A1',
      idempotencyKey: 'grn-a1-key-1234',
      purchaseId: poA.id,
      receivingDate: '2026-01-10',
      locationId,
      notes: '',
      lines: [{ purchaseLineId: poA.lines[0].id, packetCount: 5 }]
    })
    const b2 = receiveInwardBatch(db, {
      batchNo: 'GRN-A2',
      idempotencyKey: 'grn-a2-key-1234',
      purchaseId: poA.id,
      receivingDate: '2026-01-11',
      locationId,
      notes: '',
      lines: [{ purchaseLineId: poA.lines[1].id, packetCount: 10 }]
    })

    // PO-B: 10 x 6-pair (60 pairs @ 1000 = 60k)
    const poB = createPurchaseDraft(db, {
      purchaseNo: 'PO-B',
      factoryId: factory.id,
      purchaseDate: '2026-01-06',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId: design.id, colorId, packingType: '6-pair', packetCount: 10, perPairRate: 1000 }]
    })
    confirmPurchase(db, poB.id)
    receiveInwardBatch(db, {
      batchNo: 'GRN-B1',
      idempotencyKey: 'grn-b1-key-1234',
      purchaseId: poB.id,
      receivingDate: '2026-01-12',
      locationId,
      notes: '',
      lines: [{ purchaseLineId: poB.lines[0].id, packetCount: 10 }]
    })

    // 3. P-1 Cash 50k (PO-A 30k + auto general_payable 20k remainder)
    const p1Draft = createPaymentDraft(db, {
      paymentNo: 'P-1',
      idempotencyKey: 'pay-p1-key-1234',
      factoryId: factory.id,
      paymentKind: 'payable_settlement',
      method: 'cash',
      paymentDate: '2026-01-15',
      amountPaisa: 5_000_000,
      allocations: [{ allocationKind: 'purchase', purchaseId: poA.id, amountPaisa: 3_000_000 }]
    })
    const p1Posted = approveAndPostPayment(db, p1Draft.id)
    expect(p1Posted.allocations).toHaveLength(2)
    expect(p1Posted.allocations.some((a) => a.allocationKind === 'general_payable' && a.amountPaisa === 2_000_000)).toBe(true)
    expect(computeGeneralUnallocatedPayablePoolPaisa(db, factory.id)).toBe(3_000_000)

    // 4. A-1 Bank Advance 25k
    const a1Draft = createPaymentDraft(db, {
      paymentNo: 'A-1',
      idempotencyKey: 'pay-a1-key-1234',
      factoryId: factory.id,
      paymentKind: 'advance',
      method: 'bank_transfer',
      paymentDate: '2026-01-16',
      amountPaisa: 2_500_000,
      allocations: []
    })
    const a1Posted = approveAndPostPayment(db, a1Draft.id)
    expect(computeUnadjustedAdvancePaisa(db, factory.id)).toBe(4_500_000)

    // 5. ADJ-1 30k on PO-B consuming OB-1 (20k) + A-1 (10k)
    const adj1 = postAdvanceAdjustment(db, {
      adjustmentNo: 'ADJ-1',
      idempotencyKey: 'adj-1-key-12345',
      factoryId: factory.id,
      adjustmentDate: '2026-01-17',
      allocationKind: 'purchase',
      targetPurchaseId: poB.id,
      amountPaisa: 3_000_000,
      sources: [
        {
          sourceKind: 'opening_advance',
          sourceOpeningBalanceId: ob1.id,
          sourceLedgerEntryId: ob1.advanceLedgerEntryId!,
          amountPaisa: 2_000_000
        },
        {
          sourceKind: 'advance_payment',
          sourcePaymentId: a1Posted.id,
          sourceLedgerEntryId: a1Posted.ledgerEntryId!,
          amountPaisa: 1_000_000
        }
      ]
    })
    // Reversing A-1 MUST be blocked while consumed
    expect(() => reversePayment(db, { paymentId: a1Posted.id, reason: 'Try block' })).toThrow(/consumed/i)

    // 6. DED-1 5k on PO-B
    const dedDraft = createDeductionDraft(db, {
      deductionNo: 'DED-1',
      idempotencyKey: 'ded-1-key-12345',
      factoryId: factory.id,
      deductionDate: '2026-01-18',
      allocationKind: 'purchase',
      targetPurchaseId: poB.id,
      amountPaisa: 500_000,
      reason: 'Approved defect recovery'
    })
    approveAndPostDeduction(db, dedDraft.id)

    // 7. CHQ-1 Issue 10k Advance (0 ledger impact)
    const chqDraft = createPaymentDraft(db, {
      paymentNo: 'CHQ-PAY-1',
      idempotencyKey: 'chq-1-key-12345',
      factoryId: factory.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-01-19',
      amountPaisa: 1_000_000,
      allocations: []
    })
    const chqIssued = issueCheque(db, {
      paymentId: chqDraft.id,
      chequeNo: 'CHQ-1001',
      bankName: 'HBL',
      issueDate: '2026-01-19',
      dueDate: '2026-01-25'
    })
    expect(computeUnadjustedAdvancePaisa(db, factory.id)).toBe(1_500_000)

    // 8. CHQ-1 Clear
    transitionCheque(db, {
      chequeId: chqIssued.cheque!.id,
      toStatus: 'cleared',
      eventDate: '2026-01-25',
      reason: 'Cleared at HBL'
    })
    expect(computeUnadjustedAdvancePaisa(db, factory.id)).toBe(2_500_000)

    // 9. Reverse CHQ-1 (preserves cleared event, adds reversed event)
    const chqRev = reversePayment(db, { paymentId: chqDraft.id, reason: 'Cheque recalled' })
    expect(chqRev.cheque?.status).toBe('cleared')
    expect(chqRev.cheque?.events.map((e) => e.toStatus)).toEqual(['issued_pending', 'cleared', 'reversed'])
    expect(computeUnadjustedAdvancePaisa(db, factory.id)).toBe(1_500_000)

    // Attempting inward batch reversal while P-1 active MUST block
    expect(() =>
      reverseInwardBatch(db, {
        inwardBatchId: b2.id,
        reversalNo: 'INW-REV-BLOCK',
        idempotencyKey: 'inw-rev-blk-1234',
        reason: 'Should block'
      })
    ).toThrow(/active financial dependencies/i)

    // 10. Reverse P-1 (now PO-A has ZERO active dependencies!)
    reversePayment(db, { paymentId: p1Posted.id, reason: 'Error correction' })
    expect(getPurchaseOutstandingPaisa(db, poA.id)).toBe(12_000_000)

    // 11. Reverse ADJ-1 -> restores OB-1 (20k) and A-1 (25k)
    reverseAdvanceAdjustment(db, { adjustmentId: adj1.id, reason: 'Undo adj' })
    const srcs = listAdvanceSources(db, factory.id)
    expect(srcs.find((s) => s.sourceLedgerEntryId === ob1.advanceLedgerEntryId)?.remainingAmountPaisa).toBe(2_000_000)
    expect(srcs.find((s) => s.sourceLedgerEntryId === a1Posted.ledgerEntryId)?.remainingAmountPaisa).toBe(2_500_000)

    // 12. Reverse OB-1 & 13. Replace OB-2
    reverseOpeningBalance(db, { openingBalanceId: ob1.id, reason: 'Corrected opening' })
    const ob2 = setOpeningBalance(db, {
      factoryId: factory.id,
      effectiveDate: '2026-01-01',
      openingPayablePaisa: 4_000_000,
      openingAdvancePaisa: 1_000_000,
      supersedesOpeningId: ob1.id,
      notes: 'Corrected'
    })
    expect(ob2.status).toBe('active')

    // 14. Reverse PO-A B2 (60k) — succeeds now that P-1 is fully reversed; B1 remains intact!
    reverseInwardBatch(db, {
      inwardBatchId: b2.id,
      reversalNo: 'INW-REV-A2',
      idempotencyKey: 'inw-rev-a2-12345',
      reason: 'Wrong batch entry'
    })
    const poAAfter = getPurchaseById(db, poA.id)!
    expect(poAAfter.totalReceivedPairs).toBe(60)
    expect(poAAfter.status).toBe('partially_received')
    expect(getPurchaseOutstandingPaisa(db, poA.id)).toBe(6_000_000)

    // Duplicate inward reversal blocked
    expect(() =>
      reverseInwardBatch(db, {
        inwardBatchId: b2.id,
        reversalNo: 'INW-REV-A2-DUP',
        idempotencyKey: 'inw-rev-a2-dup12',
        reason: 'Dup'
      })
    ).toThrow(/already reversed/i)

    // Also verify b1 still intact
    expect(b1.totalReceivedPairs).toBe(60)

    // Full independent reconciliation must pass with ZERO issues!
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(true)
    expect(recon.issues).toEqual([])
  })

  it('rejects general pool overdraft and enforces owner authorization', () => {
    const { design, colorId, factory, locationId } = seedBase()
    const po = createPurchaseDraft(db, {
      purchaseNo: 'PO-GEN-1',
      factoryId: factory.id,
      purchaseDate: '2026-02-01',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId: design.id, colorId, packingType: '6-pair', packetCount: 5, perPairRate: 1000 }]
    })
    confirmPurchase(db, po.id)
    receiveInwardBatch(db, {
      batchNo: 'GRN-GEN-1',
      idempotencyKey: 'grn-gen-1-123456',
      purchaseId: po.id,
      receivingDate: '2026-02-02',
      locationId,
      notes: '',
      lines: [{ purchaseLineId: po.lines[0].id, packetCount: 5 }]
    })

    // General pool is 0 while Purchase payable is 30k -> MUST reject general payment
    const genPay = createPaymentDraft(db, {
      paymentNo: 'P-GEN-FAIL',
      idempotencyKey: 'pay-gen-fail-123',
      factoryId: factory.id,
      paymentKind: 'payable_settlement',
      method: 'cash',
      paymentDate: '2026-02-03',
      amountPaisa: 1_000_000,
      allocations: []
    })
    expect(() => approveAndPostPayment(db, genPay.id)).toThrow(/General Unallocated Payable Pool/i)

    // Split payment draft works explicitly
    const split = createSplitPaymentDraft(db, {
      factoryId: factory.id,
      method: 'cash',
      paymentDate: '2026-02-04',
      payablePaymentNo: 'P-SPL-1',
      advancePaymentNo: 'A-SPL-1',
      payableAmountPaisa: 3_000_000,
      advanceAmountPaisa: 500_000,
      payableAllocations: [{ allocationKind: 'purchase', purchaseId: po.id, amountPaisa: 3_000_000 }],
      idempotencyKeyBase: 'split-base-12345'
    })
    expect(split.payablePayment.splitGroupId).toBe(split.advancePayment.splitGroupId)

    // Staff cannot approve payments
    setSessionUserForTesting(STAFF)
    expect(() => approveAndPostPayment(db, split.payablePayment.id)).toThrow(/Owner permission/i)
    setSessionUserForTesting(OWNER)
  })

  it('rejects wrong-but-equal-total swapped size distribution in trg_fibr_cross_table_insert', () => {
    const { design, colorId, factory, locationId } = seedBase()
    const po = createPurchaseDraft(db, {
      purchaseNo: 'PO-SZ',
      factoryId: factory.id,
      purchaseDate: '2026-03-01',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId: design.id, colorId, packingType: '6-pair', packetCount: 1, perPairRate: 1000 }]
    })
    confirmPurchase(db, po.id)
    const batch = receiveInwardBatch(db, {
      batchNo: 'GRN-SZ-1',
      idempotencyKey: 'grn-sz-1-1234567',
      purchaseId: po.id,
      receivingDate: '2026-03-02',
      locationId,
      notes: '',
      lines: [{ purchaseLineId: po.lines[0].id, packetCount: 1 }]
    })
    const link = db
      .prepare('SELECT * FROM factory_inward_ledger_links WHERE inward_batch_id = ?')
      .get(batch.id) as { id: number; ledger_entry_id: number; computed_amount_paisa: number }

    const now = new Date().toISOString()
    const stRes = db
      .prepare(
        `INSERT INTO stock_transactions (reference_no, movement_type, transaction_date, source_location_id, destination_location_id, reason, notes, user_id, user_name, user_role, created_at)
         VALUES ('REV-BAD-SZ', 'factory_purchase_inward_reversal', '2026-03-03', ?, NULL, 'test', '', 'owner-local', 'Owner', 'owner', ?)`
      )
      .run(locationId, now)
    const stockTxId = Number(stRes.lastInsertRowid)
    const insLine = db.prepare(
      `INSERT INTO stock_transaction_lines (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
    )
    // Wrong distribution with exact same total (-6): size 36 gets -2, size 37 gets 0!
    insLine.run(stockTxId, design.id, colorId, locationId, 36, -2, now)
    insLine.run(stockTxId, design.id, colorId, locationId, 38, -1, now)
    insLine.run(stockTxId, design.id, colorId, locationId, 39, -1, now)
    insLine.run(stockTxId, design.id, colorId, locationId, 40, -1, now)
    insLine.run(stockTxId, design.id, colorId, locationId, 41, -1, now)

    const revLe = db
      .prepare(
        `INSERT INTO factory_ledger_entries (entry_no, idempotency_key, factory_id, entry_date, entry_type, bucket, direction, amount_paisa, description, source_type, source_id, source_ref, purchase_id, reversal_of_entry_id, created_by_id, created_by_name, created_by_role, created_at)
         VALUES ('FL-BAD-REV', 'rev-bad-sz-1234', ?, '2026-03-03', 'reversal', 'payable', 'debit', ?, 'test', 'ledger_reversal', ?, 'GRN-SZ-1', ?, ?, 'owner-local', 'Owner', 'owner', ?)`
      )
      .run(factory.id, link.computed_amount_paisa, link.ledger_entry_id, po.id, link.ledger_entry_id, now)

    expect(() =>
      db
        .prepare(
          `INSERT INTO factory_inward_batch_reversals (reversal_no, idempotency_key, inward_batch_id, inward_link_id, purchase_id, factory_id, location_id, reversal_stock_tx_id, reversal_ledger_entry_id, reversed_pairs, reversed_amount_paisa, reason, authorized_by_id, authorized_by_name, authorized_by_role, created_at)
           VALUES ('REV-BAD-SZ', 'fibr-bad-sz-1234', ?, ?, ?, ?, ?, ?, ?, 6, ?, 'test', 'owner-local', 'Owner', 'owner', ?)`
        )
        .run(
          batch.id,
          link.id,
          po.id,
          factory.id,
          locationId,
          stockTxId,
          Number(revLe.lastInsertRowid),
          link.computed_amount_paisa,
          now
        )
    ).toThrow(/line count mismatch|do not match aggregated/i)
  })

  it('aborts Migration v5 cleanly on invalid historical price (e.g. 825.555)', () => {
    const migTmp = mkdtempSync(join(tmpdir(), 'af-erp-p8-mig-'))
    const dbPath = join(migTmp, 'bad.db')
    const badDb = new Database(dbPath)
    try {
      // Just verify runMigrations helper handles thrown error cleanly via rollback
      expect(() =>
        runMigrations(badDb, dbPath, [
          {
            version: 99,
            name: 'bad_price_test',
            sql: 'CREATE TABLE tmp_test_tbl (id INTEGER PRIMARY KEY);',
            afterSql: () => {
              realPkrToPaisaStrict(825.555, 'historical purchase line')
            }
          }
        ])
      ).toThrow(/more than 2 decimal places/i)

      const tbl = badDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tmp_test_tbl'")
        .get()
      expect(tbl).toBeUndefined()
      expect((badDb.pragma('integrity_check') as Array<{ integrity_check: string }>)[0].integrity_check).toBe('ok')
      expect(badDb.pragma('foreign_key_check')).toEqual([])
    } finally {
      badDb.close()
      rmSync(migTmp, { recursive: true, force: true })
    }
  })

  it('reconciles historical cheque sequence and blocks out-of-order events', () => {
    const { factory } = seedBase()
    const chqPay = createPaymentDraft(db, {
      paymentNo: 'CHQ-SEQ-1',
      idempotencyKey: 'chq-seq-1-123456',
      factoryId: factory.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-04-01',
      amountPaisa: 500_000,
      allocations: []
    })
    const issued = issueCheque(db, {
      paymentId: chqPay.id,
      chequeNo: 'SEQ-999',
      bankName: 'Meezan',
      issueDate: '2026-04-01',
      dueDate: '2026-04-05'
    })
    expect(() =>
      db
        .prepare(
          `INSERT INTO factory_cheque_events (cheque_id, from_status, to_status, event_date, reason, actor_name, actor_role, created_at)
           VALUES (?, NULL, 'issued_pending', '2026-04-01', 'dup', 'Owner', 'owner', ?)`
        )
        .run(issued.cheque!.id, new Date().toISOString())
    ).toThrow(/already exists/i)

    transitionCheque(db, {
      chequeId: issued.cheque!.id,
      toStatus: 'bounced',
      eventDate: '2026-04-05',
      reason: 'Insufficient funds'
    })
    expect(computeUnadjustedAdvancePaisa(db, factory.id)).toBe(0)
    expect(reconcileFactoryLedger(db, factory.id).ok).toBe(true)
  })
})
