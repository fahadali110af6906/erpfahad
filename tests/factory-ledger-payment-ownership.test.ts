import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { initDatabase, closeDatabase } from '../src/main/database/db'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  createFactory,
  createPurchaseDraft,
  confirmPurchase,
  receiveInwardBatch
} from '../src/main/database/purchaseRepository'
import {
  approveAndPostPayment,
  createPaymentDraft,
  issueCheque,
  postAdvanceAdjustment,
  reconcileFactoryLedger,
  reversePayment,
  setOpeningBalance,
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
      articleCode: 'AF-PO-01',
      name: 'Ownership Heel',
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
  const f1 = createFactory(db, {
    code: 'FAC-1',
    name: 'Factory One',
    contactPerson: 'Ali',
    phone: '0300-1111111',
    address: 'Lahore',
    notes: '',
    status: 'active'
  })
  const f2 = createFactory(db, {
    code: 'FAC-2',
    name: 'Factory Two',
    contactPerson: 'Usman',
    phone: '0300-2222222',
    address: 'Kasur',
    notes: '',
    status: 'active'
  })
  const loc = db.prepare("SELECT id FROM stock_locations WHERE code = 'WAREHOUSE'").get() as {
    id: number
  }
  const po1 = createPurchaseDraft(db, {
    purchaseNo: 'PO-OWN-1',
    factoryId: f1.id,
    purchaseDate: '2026-08-01',
    expectedDeliveryDate: '',
    reference: '',
    notes: '',
    lines: [{ designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 5, perPairRate: 1000 }]
  })
  confirmPurchase(db, po1.id)
  receiveInwardBatch(db, {
    batchNo: 'GRN-OWN-1',
    idempotencyKey: 'grn-own-1-1234',
    purchaseId: po1.id,
    receivingDate: '2026-08-02',
    locationId: loc.id,
    notes: '',
    lines: [{ purchaseLineId: po1.lines[0].id, packetCount: 5 }]
  })
  return { design, colorId: design.colors[0].id, f1, f2, locationId: loc.id, po1 }
}

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'af-erp-p8-own-'))
  db = initDatabase(tmpDir)
  setSessionUserForTesting(OWNER)
})

afterEach(() => {
  setSessionUserForTesting(OWNER)
  closeDatabase()
  rmSync(tmpDir, { recursive: true, force: true })
})

describe('Phase 08 — 10 Payment & Source Ownership Corruption Tests', () => {
  it('1. detects posted advance payment with wrong original ledger amount', () => {
    const { f1 } = seedBase()
    const adv = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'ADV-O1',
        idempotencyKey: 'adv-o1-1234567',
        factoryId: f1.id,
        paymentKind: 'advance',
        method: 'cash',
        paymentDate: '2026-08-03',
        amountPaisa: 500_000,
        allocations: []
      }).id
    )
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET amount_paisa = 450000 WHERE id = ?').run(adv.ledgerEntryId!)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'PAYMENT_ORIGINAL_LEDGER_MISMATCH' && i.paymentId === adv.id)).toBe(true)
  })

  it('2. detects posted payable payment with wrong original ledger source_id', () => {
    const { f1, po1 } = seedBase()
    const pay = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'PAY-O2',
        idempotencyKey: 'pay-o2-1234567',
        factoryId: f1.id,
        paymentKind: 'payable_settlement',
        method: 'cash',
        paymentDate: '2026-08-03',
        amountPaisa: 1_000_000,
        allocations: [{ allocationKind: 'purchase', purchaseId: po1.id, amountPaisa: 1_000_000 }]
      }).id
    )
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET source_id = 99999 WHERE id = ?').run(pay.ledgerEntryId!)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'PAYMENT_ORIGINAL_LEDGER_MISMATCH' && i.paymentId === pay.id)).toBe(true)
  })

  it('3. detects reversed payment with missing reversal ledger entry', () => {
    const { f1 } = seedBase()
    const adv = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'ADV-O3',
        idempotencyKey: 'adv-o3-1234567',
        factoryId: f1.id,
        paymentKind: 'advance',
        method: 'cash',
        paymentDate: '2026-08-03',
        amountPaisa: 400_000,
        allocations: []
      }).id
    )
    const rev = reversePayment(db, { paymentId: adv.id, reason: 'Undo' })
    db.exec('DROP TRIGGER trg_fle_no_delete')
    db.pragma('foreign_keys = OFF')
    db.prepare('DELETE FROM factory_ledger_entries WHERE id = ?').run(rev.reversalLedgerEntryId!)
    db.pragma('foreign_keys = ON')
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'PAYMENT_REVERSAL_LEDGER_MISMATCH' && i.paymentId === adv.id)).toBe(true)
  })

  it('4. detects reversed payment with wrong reversal_of_entry_id', () => {
    const { f1 } = seedBase()
    const adv = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'ADV-O4',
        idempotencyKey: 'adv-o4-1234567',
        factoryId: f1.id,
        paymentKind: 'advance',
        method: 'cash',
        paymentDate: '2026-08-03',
        amountPaisa: 400_000,
        allocations: []
      }).id
    )
    const rev = reversePayment(db, { paymentId: adv.id, reason: 'Undo' })
    const otherLe = db.prepare('SELECT id FROM factory_ledger_entries WHERE id != ? LIMIT 1').get(adv.ledgerEntryId!) as { id: number }
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET reversal_of_entry_id = ?, source_id = ? WHERE id = ?').run(otherLe.id, otherLe.id, rev.reversalLedgerEntryId!)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'PAYMENT_REVERSAL_LEDGER_MISMATCH' && i.paymentId === adv.id)).toBe(true)
  })

  it('5. detects cheque amount differing from linked payment', () => {
    const { f1 } = seedBase()
    const cp = createPaymentDraft(db, {
      paymentNo: 'CHQ-O5',
      idempotencyKey: 'chq-o5-1234567',
      factoryId: f1.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-08-03',
      amountPaisa: 500_000,
      allocations: []
    })
    const issued = issueCheque(db, {
      paymentId: cp.id,
      chequeNo: 'O5-100',
      bankName: 'UBL',
      issueDate: '2026-08-03',
      dueDate: '2026-08-10'
    })
    db.exec('DROP TRIGGER trg_fc_guard_update')
    db.prepare('UPDATE factory_cheques SET amount_paisa = 999999 WHERE id = ?').run(issued.cheque!.id)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'CHEQUE_AMOUNT_MISMATCH' && i.chequeId === issued.cheque!.id)).toBe(true)
  })

  it('6. detects cheque factory differing from linked payment', () => {
    const { f1, f2 } = seedBase()
    const cp = createPaymentDraft(db, {
      paymentNo: 'CHQ-O6',
      idempotencyKey: 'chq-o6-1234567',
      factoryId: f1.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-08-03',
      amountPaisa: 500_000,
      allocations: []
    })
    const issued = issueCheque(db, {
      paymentId: cp.id,
      chequeNo: 'O6-100',
      bankName: 'HBL',
      issueDate: '2026-08-03',
      dueDate: '2026-08-10'
    })
    db.exec('DROP TRIGGER trg_fc_guard_update')
    db.prepare('UPDATE factory_cheques SET factory_id = ? WHERE id = ?').run(f2.id, issued.cheque!.id)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'CHEQUE_FACTORY_MISMATCH' && i.chequeId === issued.cheque!.id)).toBe(true)
  })

  it('7. detects source record belonging to another factory', () => {
    const { f1, f2 } = seedBase()
    const ob = setOpeningBalance(db, {
      factoryId: f1.id,
      effectiveDate: '2026-07-01',
      openingPayablePaisa: 300_000,
      openingAdvancePaisa: 0,
      notes: 'f1'
    })
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET factory_id = ? WHERE id = ?').run(f2.id, ob.payableLedgerEntryId!)
    const recon = reconcileFactoryLedger(db)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'SOURCE_FACTORY_MISMATCH' && i.ledgerEntryId === ob.payableLedgerEntryId)).toBe(true)
  })

  it('8. detects advance adjustment payable leg with wrong purchase_id', () => {
    const { f1, po1 } = seedBase()
    const adv = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'ADV-O8',
        idempotencyKey: 'adv-o8-1234567',
        factoryId: f1.id,
        paymentKind: 'advance',
        method: 'cash',
        paymentDate: '2026-08-03',
        amountPaisa: 500_000,
        allocations: []
      }).id
    )
    const adj = postAdvanceAdjustment(db, {
      adjustmentNo: 'ADJ-O8',
      idempotencyKey: 'adj-o8-1234567',
      factoryId: f1.id,
      adjustmentDate: '2026-08-04',
      allocationKind: 'purchase',
      targetPurchaseId: po1.id,
      amountPaisa: 300_000,
      sources: [{ sourceKind: 'advance_payment', sourcePaymentId: adv.id, sourceLedgerEntryId: adv.ledgerEntryId!, amountPaisa: 300_000 }]
    })
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET purchase_id = NULL WHERE id = ?').run(adj.payableLedgerEntryId)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'ADV_ADJ_PAYABLE_LEG_MISMATCH' && i.adjustmentId === adj.id)).toBe(true)
  })

  it('9. detects advance adjustment general-pool leg with unexpected purchase_id', () => {
    const { f1, po1 } = seedBase()
    setOpeningBalance(db, {
      factoryId: f1.id,
      effectiveDate: '2026-07-01',
      openingPayablePaisa: 500_000,
      openingAdvancePaisa: 0,
      notes: 'gen pool'
    })
    const adv = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'ADV-O9',
        idempotencyKey: 'adv-o9-1234567',
        factoryId: f1.id,
        paymentKind: 'advance',
        method: 'cash',
        paymentDate: '2026-08-03',
        amountPaisa: 500_000,
        allocations: []
      }).id
    )
    const adj = postAdvanceAdjustment(db, {
      adjustmentNo: 'ADJ-O9',
      idempotencyKey: 'adj-o9-1234567',
      factoryId: f1.id,
      adjustmentDate: '2026-08-04',
      allocationKind: 'general_payable',
      targetPurchaseId: null,
      amountPaisa: 200_000,
      sources: [{ sourceKind: 'advance_payment', sourcePaymentId: adv.id, sourceLedgerEntryId: adv.ledgerEntryId!, amountPaisa: 200_000 }]
    })
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET purchase_id = ? WHERE id = ?').run(po1.id, adj.payableLedgerEntryId)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'ADV_ADJ_PAYABLE_LEG_MISMATCH' && i.adjustmentId === adj.id)).toBe(true)
  })

  it('10. detects orphan payment ledger source relationship', () => {
    const { f1 } = seedBase()
    db.exec('DROP TRIGGER trg_fle_cross_table_insert')
    const res = db
      .prepare(
        `INSERT INTO factory_ledger_entries (
           entry_no, idempotency_key, factory_id, entry_date, entry_type, bucket, direction,
           amount_paisa, description, source_type, source_id, source_ref, purchase_id,
           reversal_of_entry_id, created_by_id, created_by_name, created_by_role, created_at
         ) VALUES ('FL-ORPH-PAY', 'orph-pay-o10-12', ?, '2026-08-04', 'payment_payable', 'payable', 'debit', 100000, 'orphan pay', 'factory_payment', 99999, 'FP-99999', NULL, NULL, 'owner-local', 'Owner', 'owner', ?)`
      )
      .run(f1.id, new Date().toISOString())
    const orphanId = Number(res.lastInsertRowid)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'ORPHAN_PAYMENT_LEDGER' && i.ledgerEntryId === orphanId)).toBe(true)
  })

  it('11. detects payment bounced but cheque cancelled (and passes valid bounced pair)', () => {
    const { f1 } = seedBase()
    const cp = createPaymentDraft(db, {
      paymentNo: 'CHQ-BNC-1',
      idempotencyKey: 'chq-bnc-1-123456',
      factoryId: f1.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-08-05',
      amountPaisa: 300_000,
      allocations: []
    })
    const issued = issueCheque(db, {
      paymentId: cp.id,
      chequeNo: 'BNC-100',
      bankName: 'HBL',
      issueDate: '2026-08-05',
      dueDate: '2026-08-10'
    })
    transitionCheque(db, {
      chequeId: issued.cheque!.id,
      toStatus: 'bounced',
      eventDate: '2026-08-10',
      reason: 'NSF'
    })
    // Valid bounced pair passes
    expect(reconcileFactoryLedger(db, f1.id).ok).toBe(true)

    // Corrupt cheque status to cancelled while payment stays bounced
    db.exec('DROP TRIGGER trg_fc_guard_update')
    db.prepare("UPDATE factory_cheques SET status = 'cancelled' WHERE id = ?").run(issued.cheque!.id)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(
      recon.issues.some(
        (i) =>
          i.code === 'CHEQUE_PAYMENT_STATUS_MISMATCH' &&
          i.paymentId === cp.id &&
          i.chequeId === issued.cheque!.id
      )
    ).toBe(true)
  })

  it('12. detects payment cancelled but cheque bounced (and passes valid cancelled pair)', () => {
    const { f1 } = seedBase()
    const cp = createPaymentDraft(db, {
      paymentNo: 'CHQ-CNC-1',
      idempotencyKey: 'chq-cnc-1-123456',
      factoryId: f1.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-08-05',
      amountPaisa: 300_000,
      allocations: []
    })
    const issued = issueCheque(db, {
      paymentId: cp.id,
      chequeNo: 'CNC-100',
      bankName: 'MCB',
      issueDate: '2026-08-05',
      dueDate: '2026-08-10'
    })
    transitionCheque(db, {
      chequeId: issued.cheque!.id,
      toStatus: 'cancelled',
      eventDate: '2026-08-10',
      reason: 'Recalled'
    })
    // Valid cancelled pair passes
    expect(reconcileFactoryLedger(db, f1.id).ok).toBe(true)

    // Corrupt cheque status to bounced while payment stays cancelled
    db.exec('DROP TRIGGER trg_fc_guard_update')
    db.prepare("UPDATE factory_cheques SET status = 'bounced' WHERE id = ?").run(issued.cheque!.id)
    const recon = reconcileFactoryLedger(db, f1.id)
    expect(recon.ok).toBe(false)
    expect(
      recon.issues.some(
        (i) =>
          i.code === 'CHEQUE_PAYMENT_STATUS_MISMATCH' &&
          i.paymentId === cp.id &&
          i.chequeId === issued.cheque!.id
      )
    ).toBe(true)
  })
})
