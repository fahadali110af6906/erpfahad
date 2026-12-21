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
  approveAndPostDeduction,
  approveAndPostPayment,
  createDeductionDraft,
  createPaymentDraft,
  issueCheque,
  postAdvanceAdjustment,
  reconcileFactoryLedger,
  reverseAdvanceAdjustment,
  reverseDeduction,
  reverseInwardBatch,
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
      articleCode: 'AF-COR-01',
      name: 'Corruption Test Heel',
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
    code: 'FAC-COR',
    name: 'Corruption Factory',
    contactPerson: 'Omar',
    phone: '0300-3334445',
    address: 'Lahore',
    notes: '',
    status: 'active'
  })
  const loc = db.prepare("SELECT id FROM stock_locations WHERE code = 'WAREHOUSE'").get() as {
    id: number
  }
  const po = createPurchaseDraft(db, {
    purchaseNo: 'PO-COR-BASE',
    factoryId: factory.id,
    purchaseDate: '2026-07-01',
    expectedDeliveryDate: '',
    reference: '',
    notes: '',
    lines: [{ designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 2, perPairRate: 1000 }]
  })
  confirmPurchase(db, po.id)
  const batch = receiveInwardBatch(db, {
    batchNo: 'GRN-COR-BASE',
    idempotencyKey: 'grn-cor-base-1234',
    purchaseId: po.id,
    receivingDate: '2026-07-02',
    locationId: loc.id,
    notes: '',
    lines: [{ purchaseLineId: po.lines[0].id, packetCount: 2 }]
  })
  return { design, colorId: design.colors[0].id, factory, locationId: loc.id, po, batch }
}

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'af-erp-p8-cor-'))
  db = initDatabase(tmpDir)
  setSessionUserForTesting(OWNER)
})

afterEach(() => {
  setSessionUserForTesting(OWNER)
  closeDatabase()
  rmSync(tmpDir, { recursive: true, force: true })
})

describe('Phase 08 — 10 Targeted Reconciliation Corruption Detection Tests', () => {
  it('1. detects original inward stock transaction mismatch', () => {
    const { factory, batch } = seedBase()
    db.prepare(
      'UPDATE stock_transaction_lines SET delta_pairs = 99 WHERE transaction_id = ? AND size = 36'
    ).run(batch.stockTransactionId)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'INWARD_ORIG_STOCK_LINES_MISMATCH' && i.inwardBatchId === batch.id)).toBe(true)
  })

  it('2. detects inward stock reversal mismatch', () => {
    const { factory, batch } = seedBase()
    const rev = reverseInwardBatch(db, {
      inwardBatchId: batch.id,
      reversalNo: 'INW-REV-C2',
      idempotencyKey: 'inw-rev-c2-1234',
      reason: 'Corruption test'
    })
    db.prepare(
      'UPDATE stock_transaction_lines SET delta_pairs = -99 WHERE transaction_id = ? AND size = 36'
    ).run(rev.stockTxId)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'INWARD_REVERSAL_STOCK_MISMATCH' && i.inwardBatchId === batch.id)).toBe(true)
  })

  it('3. detects opening balance wrong amount in ledger entry', () => {
    const { factory } = seedBase()
    const ob = setOpeningBalance(db, {
      factoryId: factory.id,
      effectiveDate: '2026-06-01',
      openingPayablePaisa: 500_000,
      openingAdvancePaisa: 0,
      notes: 'test'
    })
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET amount_paisa = 777777 WHERE id = ?').run(ob.payableLedgerEntryId!)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'OPENING_PAYABLE_LEDGER_MISMATCH' && i.openingBalanceId === ob.id)).toBe(true)
  })

  it('4. detects advance adjustment incorrect payable ledger leg', () => {
    const { factory, po } = seedBase()
    const adv = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'ADV-C4',
        idempotencyKey: 'adv-c4-1234567',
        factoryId: factory.id,
        paymentKind: 'advance',
        method: 'cash',
        paymentDate: '2026-07-03',
        amountPaisa: 500_000,
        allocations: []
      }).id
    )
    const adj = postAdvanceAdjustment(db, {
      adjustmentNo: 'ADJ-C4',
      idempotencyKey: 'adj-c4-1234567',
      factoryId: factory.id,
      adjustmentDate: '2026-07-04',
      allocationKind: 'purchase',
      targetPurchaseId: po.id,
      amountPaisa: 300_000,
      sources: [{ sourceKind: 'advance_payment', sourcePaymentId: adv.id, sourceLedgerEntryId: adv.ledgerEntryId!, amountPaisa: 300_000 }]
    })
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET amount_paisa = 250000 WHERE id = ?').run(adj.payableLedgerEntryId)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'ADV_ADJ_PAYABLE_LEG_MISMATCH' && i.adjustmentId === adj.id)).toBe(true)
  })

  it('5. detects advance adjustment incomplete reversal', () => {
    const { factory, po } = seedBase()
    const adv = approveAndPostPayment(
      db,
      createPaymentDraft(db, {
        paymentNo: 'ADV-C5',
        idempotencyKey: 'adv-c5-1234567',
        factoryId: factory.id,
        paymentKind: 'advance',
        method: 'cash',
        paymentDate: '2026-07-03',
        amountPaisa: 500_000,
        allocations: []
      }).id
    )
    const adj = postAdvanceAdjustment(db, {
      adjustmentNo: 'ADJ-C5',
      idempotencyKey: 'adj-c5-1234567',
      factoryId: factory.id,
      adjustmentDate: '2026-07-04',
      allocationKind: 'purchase',
      targetPurchaseId: po.id,
      amountPaisa: 300_000,
      sources: [{ sourceKind: 'advance_payment', sourcePaymentId: adv.id, sourceLedgerEntryId: adv.ledgerEntryId!, amountPaisa: 300_000 }]
    })
    reverseAdvanceAdjustment(db, { adjustmentId: adj.id, reason: 'Undo' })
    db.exec('DROP TRIGGER trg_fal_no_delete')
    db.prepare("DELETE FROM factory_advance_allocations WHERE adjustment_id = ? AND entry_kind = 'reversal'").run(adj.id)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'ADV_ADJ_REVERSAL_INCOMPLETE' && i.adjustmentId === adj.id)).toBe(true)
  })

  it('6. detects cleared cheque with inconsistent event history', () => {
    const { factory } = seedBase()
    const chqPay = createPaymentDraft(db, {
      paymentNo: 'CHQ-C6',
      idempotencyKey: 'chq-c6-1234567',
      factoryId: factory.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-07-03',
      amountPaisa: 400_000,
      allocations: []
    })
    const issued = issueCheque(db, {
      paymentId: chqPay.id,
      chequeNo: 'C6-100',
      bankName: 'HBL',
      issueDate: '2026-07-03',
      dueDate: '2026-07-10'
    })
    transitionCheque(db, {
      chequeId: issued.cheque!.id,
      toStatus: 'cleared',
      eventDate: '2026-07-10',
      reason: 'Cleared'
    })
    db.exec('DROP TRIGGER trg_fce_no_delete')
    db.prepare("DELETE FROM factory_cheque_events WHERE cheque_id = ? AND to_status = 'cleared'").run(issued.cheque!.id)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'CHEQUE_TERMINAL_EVENT_MISMATCH' && i.chequeId === issued.cheque!.id)).toBe(true)
  })

  it('7. detects bounced cheque with an invalid posted ledger entry', () => {
    const { factory } = seedBase()
    const chqPay = createPaymentDraft(db, {
      paymentNo: 'CHQ-C7',
      idempotencyKey: 'chq-c7-1234567',
      factoryId: factory.id,
      paymentKind: 'advance',
      method: 'cheque',
      paymentDate: '2026-07-03',
      amountPaisa: 400_000,
      allocations: []
    })
    const issued = issueCheque(db, {
      paymentId: chqPay.id,
      chequeNo: 'C7-100',
      bankName: 'MCB',
      issueDate: '2026-07-03',
      dueDate: '2026-07-10'
    })
    transitionCheque(db, {
      chequeId: issued.cheque!.id,
      toStatus: 'bounced',
      eventDate: '2026-07-10',
      reason: 'Bounced'
    })
    const anyLe = db.prepare('SELECT id FROM factory_ledger_entries LIMIT 1').get() as { id: number }
    db.exec('DROP TRIGGER trg_fp_lock_terminal')
    db.pragma('ignore_check_constraints = ON')
    db.prepare('UPDATE factory_payments SET ledger_entry_id = ? WHERE id = ?').run(anyLe.id, chqPay.id)
    db.pragma('ignore_check_constraints = OFF')
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'BOUNCED_OR_CANCELLED_CHEQUE_HAS_LEDGER' && i.chequeId === issued.cheque!.id)).toBe(true)
  })

  it('8. detects reversed deduction with mismatched reversal ledger entry', () => {
    const { factory, po } = seedBase()
    const ded = approveAndPostDeduction(
      db,
      createDeductionDraft(db, {
        deductionNo: 'DED-C8',
        idempotencyKey: 'ded-c8-1234567',
        factoryId: factory.id,
        deductionDate: '2026-07-03',
        allocationKind: 'purchase',
        targetPurchaseId: po.id,
        amountPaisa: 100_000,
        reason: 'Defect'
      }).id
    )
    const revDed = reverseDeduction(db, { deductionId: ded.id, reason: 'Undo' })
    db.exec('DROP TRIGGER trg_fle_no_update')
    db.prepare('UPDATE factory_ledger_entries SET amount_paisa = 999 WHERE id = ?').run(revDed.reversalLedgerEntryId!)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'DEDUCTION_REVERSAL_LEDGER_MISSING_OR_MISMATCH' && i.deductionId === ded.id)).toBe(true)
  })

  it('9. detects duplicate ledger reversal for same original entry', () => {
    const { factory, po } = seedBase()
    const ded = approveAndPostDeduction(
      db,
      createDeductionDraft(db, {
        deductionNo: 'DED-C9',
        idempotencyKey: 'ded-c9-1234567',
        factoryId: factory.id,
        deductionDate: '2026-07-03',
        allocationKind: 'purchase',
        targetPurchaseId: po.id,
        amountPaisa: 100_000,
        reason: 'Defect'
      }).id
    )
    reverseDeduction(db, { deductionId: ded.id, reason: 'First reversal' })
    db.exec('DROP INDEX uq_fle_single_reversal')
    db.exec('DROP TRIGGER trg_fle_cross_table_insert')
    db.prepare(
      `INSERT INTO factory_ledger_entries (
         entry_no, idempotency_key, factory_id, entry_date, entry_type, bucket, direction,
         amount_paisa, description, source_type, source_id, source_ref, purchase_id,
         reversal_of_entry_id, created_by_id, created_by_name, created_by_role, created_at
       ) VALUES ('FL-DUP-REV', 'dup-rev-c9-1234', ?, '2026-07-04', 'reversal', 'payable', 'credit', 100000, 'dup', 'ledger_reversal', ?, 'DED-C9', ?, ?, 'owner-local', 'Owner', 'owner', ?)`
    ).run(factory.id, ded.ledgerEntryId!, po.id, ded.ledgerEntryId!, new Date().toISOString())
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'DUPLICATE_LEDGER_REVERSAL')).toBe(true)
  })

  it('10. detects orphan ledger source relationship', () => {
    const { factory } = seedBase()
    db.exec('DROP TRIGGER trg_fle_cross_table_insert')
    const res = db
      .prepare(
        `INSERT INTO factory_ledger_entries (
           entry_no, idempotency_key, factory_id, entry_date, entry_type, bucket, direction,
           amount_paisa, description, source_type, source_id, source_ref, purchase_id,
           reversal_of_entry_id, created_by_id, created_by_name, created_by_role, created_at
         ) VALUES ('FL-ORPH-1', 'orph-c10-12345', ?, '2026-07-04', 'opening_payable', 'payable', 'credit', 100000, 'orphan', 'opening_balance', 99999, 'OB-99999', NULL, NULL, 'owner-local', 'Owner', 'owner', ?)`
      )
      .run(factory.id, new Date().toISOString())
    const orphanId = Number(res.lastInsertRowid)
    const recon = reconcileFactoryLedger(db, factory.id)
    expect(recon.ok).toBe(false)
    expect(recon.issues.some((i) => i.code === 'ORPHAN_OPENING_LEDGER' && i.ledgerEntryId === orphanId)).toBe(true)
  })
})
