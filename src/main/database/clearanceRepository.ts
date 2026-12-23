import type Database from 'better-sqlite3'
import {
  computeFactoryRecoveryPaisa,
  CreateClearanceDraftInputSchema,
  pairsPerClearancePacket,
  ReverseClearanceInputSchema,
  type ClearancePackingType,
  type ClearanceRecord,
  type ClearanceReportSummary,
  type CreateClearanceDraftInput,
  type ReverseClearanceInput
} from '../../shared/clearance'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'
import { buildStrictSizeDistribution } from '../../shared/production'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'

function nextSeq(db: Database.Database, table: string, prefix: string): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${table}`)
    .get() as { max_id: number }
  return `${prefix}-${String(row.max_id + 1).padStart(6, '0')}`
}

function getStockBalanceForSize(
  db: Database.Database,
  designId: number,
  colorId: number,
  locationId: number,
  size: number
): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(delta_pairs), 0) AS bal
       FROM stock_transaction_lines
       WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
    )
    .get(designId, colorId, locationId, size) as { bal: number }
  return row.bal
}

function getClearanceRecord(db: Database.Database, id: number): ClearanceRecord {
  const r = db
    .prepare(
      `SELECT c.*, f.name AS factory_name, d.article_code AS design_code, d.name AS design_name,
              col.color_name, loc.name AS location_name
       FROM clearance_records c
       JOIN factories f ON f.id = c.factory_id
       JOIN product_designs d ON d.id = c.design_id
       JOIN product_colors col ON col.id = c.color_id
       JOIN stock_locations loc ON loc.id = c.location_id
       WHERE c.id = ?`
    )
    .get(id) as
    | {
        id: number
        clearance_no: string
        factory_id: number
        factory_name: string
        design_id: number
        design_code: string
        design_name: string
        color_id: number
        color_name: string
        location_id: number
        location_name: string
        packing_type: ClearancePackingType
        packet_count: number
        total_pairs: number
        original_cost_per_pair_paisa: number
        clearance_price_per_pair_paisa: number
        total_purchase_cost_paisa: number
        total_clearance_sale_paisa: number
        factory_recovery_paisa: number
        clearance_date: string
        reference_no: string
        reason: string
        notes: string
        status: ClearanceRecord['status']
        stock_tx_id: number | null
        reversal_stock_tx_id: number | null
        factory_deduction_id: number | null
        factory_ledger_entry_id: number | null
        reversal_ledger_entry_id: number | null
        reversal_reason: string | null
        created_by_name: string
        approved_by_name: string | null
        approved_at: string | null
      }
    | undefined
  if (!r) throw new Error('Clearance record not found.')

  return {
    id: r.id,
    clearanceNo: r.clearance_no,
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    designId: r.design_id,
    designCode: r.design_code,
    designName: r.design_name,
    colorId: r.color_id,
    colorName: r.color_name,
    locationId: r.location_id,
    locationName: r.location_name,
    packingType: r.packing_type,
    packetCount: r.packet_count,
    totalPairs: r.total_pairs,
    originalCostPerPairPaisa: r.original_cost_per_pair_paisa,
    clearancePricePerPairPaisa: r.clearance_price_per_pair_paisa,
    totalPurchaseCostPaisa: r.total_purchase_cost_paisa,
    totalClearanceSalePaisa: r.total_clearance_sale_paisa,
    factoryRecoveryPaisa: r.factory_recovery_paisa,
    clearanceDate: r.clearance_date,
    referenceNo: r.reference_no,
    reason: r.reason,
    notes: r.notes,
    status: r.status,
    stockTxId: r.stock_tx_id,
    reversalStockTxId: r.reversal_stock_tx_id,
    factoryDeductionId: r.factory_deduction_id,
    factoryLedgerEntryId: r.factory_ledger_entry_id,
    reversalLedgerEntryId: r.reversal_ledger_entry_id,
    reversalReason: r.reversal_reason,
    createdByName: r.created_by_name,
    approvedByName: r.approved_by_name,
    approvedAt: r.approved_at
  }
}

export function listClearanceRecords(db: Database.Database): ClearanceRecord[] {
  requirePermission('clearance.view', 'List Clearance Records')
  const ids = db
    .prepare(`SELECT id FROM clearance_records ORDER BY clearance_date DESC, id DESC LIMIT 200`)
    .all() as Array<{ id: number }>
  return ids.map((r) => getClearanceRecord(db, r.id))
}

export function createClearanceDraft(
  db: Database.Database,
  rawInput: CreateClearanceDraftInput
): ClearanceRecord {
  const user = requireOwnerRole('Create Clearance Sale Draft')
  const input = CreateClearanceDraftInputSchema.parse(rawInput)
  const totalPairs = input.packetCount * pairsPerClearancePacket(input.packingType)
  const origCostPaisa = realPkrToPaisaStrict(input.originalCostPerPairPkr)
  const salePricePaisa = realPkrToPaisaStrict(input.clearancePricePerPairPkr)
  const totalPurchaseCost = origCostPaisa * totalPairs
  const totalSale = salePricePaisa * totalPairs
  const factoryRecovery = computeFactoryRecoveryPaisa(totalPurchaseCost, totalSale)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const color = db
      .prepare(`SELECT id FROM product_colors WHERE id = ? AND design_id = ?`)
      .get(input.colorId, input.designId)
    if (!color) throw new Error('Color does not belong to selected design.')

    const clearanceNo = nextSeq(db, 'clearance_records', 'CLR')
    const res = db
      .prepare(
        `INSERT INTO clearance_records
         (clearance_no, factory_id, design_id, color_id, location_id, packing_type, packet_count,
          total_pairs, original_cost_per_pair_paisa, clearance_price_per_pair_paisa,
          total_purchase_cost_paisa, total_clearance_sale_paisa, factory_recovery_paisa,
          clearance_date, reference_no, reason, notes, status, created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
      )
      .run(
        clearanceNo,
        input.factoryId,
        input.designId,
        input.colorId,
        input.locationId,
        input.packingType,
        input.packetCount,
        totalPairs,
        origCostPaisa,
        salePricePaisa,
        totalPurchaseCost,
        totalSale,
        factoryRecovery,
        input.clearanceDate,
        input.referenceNo,
        input.reason,
        input.notes,
        user.userId,
        user.userName,
        now
      )
    const id = Number(res.lastInsertRowid)
    appendAuditEvent(db, {
      eventType: 'clearance.draft_created',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'clearance_record',
      targetId: String(id),
      outcome: 'success',
      details: {
        summary: `Created clearance draft ${clearanceNo} (${input.packetCount} × ${input.packingType}, recovery PKR ${(factoryRecovery / 100).toFixed(2)}).`
      }
    })
    return id
  })

  const id = tx.immediate()
  return getClearanceRecord(db, id)
}

export function approveClearanceRecord(
  db: Database.Database,
  clearanceId: number
): ClearanceRecord {
  const user = requireOwnerRole('Approve Clearance Sale & Post Recovery')
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const c = db
      .prepare(`SELECT * FROM clearance_records WHERE id = ?`)
      .get(clearanceId) as {
      id: number
      clearance_no: string
      factory_id: number
      design_id: number
      color_id: number
      location_id: number
      packing_type: ClearancePackingType
      packet_count: number
      total_pairs: number
      factory_recovery_paisa: number
      clearance_date: string
      status: string
    } | undefined
    if (!c) throw new Error('Clearance record not found.')
    if (c.status !== 'draft') {
      throw new Error(`Only draft clearance records can be approved (current: ${c.status}).`)
    }

    const sizeDist = buildStrictSizeDistribution(c.packing_type, c.packet_count)
    for (const s of sizeDist) {
      const avail = getStockBalanceForSize(db, c.design_id, c.color_id, c.location_id, s.size)
      if (avail < s.pairs) {
        throw new Error(
          `Insufficient stock in size ${s.size}. Available: ${avail}, Required: ${s.pairs}.`
        )
      }
    }

    const stRes = db
      .prepare(
        `INSERT INTO stock_transactions
         (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
          reason, notes, user_id, user_name, user_role, created_at)
         VALUES (?, 'adjustment_decrease', ?, ?, NULL, 'Clearance Sale', ?, ?, ?, ?, ?)`
      )
      .run(
        `CLR-OUT-${c.clearance_no}`,
        c.clearance_date,
        c.location_id,
        `Approved clearance ${c.clearance_no}`,
        user.userId,
        user.userName,
        user.userRole,
        now
      )
    const stockTxId = Number(stRes.lastInsertRowid)

    const insLine = db.prepare(
      `INSERT INTO stock_transaction_lines
       (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const decBal = db.prepare(
      `UPDATE stock_balances SET quantity_pairs = quantity_pairs - ?, updated_at = ?
       WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
    )
    for (const s of sizeDist) {
      insLine.run(
        stockTxId,
        c.design_id,
        c.color_id,
        c.location_id,
        s.size,
        -s.pairs,
        c.packing_type,
        c.packet_count,
        now
      )
      decBal.run(s.pairs, now, c.design_id, c.color_id, c.location_id, s.size)
    }

    let dedId: number | null = null
    let ledgerEntryId: number | null = null
    if (c.factory_recovery_paisa > 0) {
      const dedNo = nextSeq(db, 'factory_deductions', 'FDED')
      const entryNo = nextSeq(db, 'factory_ledger_entries', 'FLE')
      const idemKey = `clearance_recovery:${c.id}`

      const dedRes = db
        .prepare(
          `INSERT INTO factory_deductions
           (deduction_no, idempotency_key, factory_id, deduction_date, allocation_kind,
            target_purchase_id, amount_paisa, reason, supporting_ref_type, supporting_ref_id,
            supporting_ref_no, notes, status, ledger_entry_id, entered_by_name, approved_by_name,
            approved_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'general_payable', NULL, ?, ?, 'clearance_record', ?, ?, '', 'draft', NULL, ?, ?, ?, ?, ?)`
        )
        .run(
          dedNo,
          idemKey,
          c.factory_id,
          c.clearance_date,
          c.factory_recovery_paisa,
          `Clearance factory recovery ${c.clearance_no}`,
          c.id,
          c.clearance_no,
          user.userName,
          user.userName,
          now,
          now,
          now
        )
      dedId = Number(dedRes.lastInsertRowid)

      const ledRes = db
        .prepare(
          `INSERT INTO factory_ledger_entries
           (entry_no, idempotency_key, factory_id, entry_date, entry_type, bucket, direction,
            amount_paisa, description, source_type, source_id, source_ref, purchase_id,
            reversal_of_entry_id, created_by_id, created_by_name, created_by_role, created_at)
           VALUES (?, ?, ?, ?, 'deduction', 'payable', 'debit', ?, ?, 'factory_deduction', ?, ?, NULL, NULL, ?, ?, ?, ?)`
        )
        .run(
          entryNo,
          idemKey,
          c.factory_id,
          c.clearance_date,
          c.factory_recovery_paisa,
          `Clearance recovery ${c.clearance_no}`,
          dedId,
          dedNo,
          user.userId,
          user.userName,
          user.userRole,
          now
        )
      ledgerEntryId = Number(ledRes.lastInsertRowid)

      db.prepare(
        `UPDATE factory_deductions SET status = 'posted', ledger_entry_id = ? WHERE id = ?`
      ).run(ledgerEntryId, dedId)
    }

    db.prepare(
      `UPDATE clearance_records
       SET status = 'approved', stock_tx_id = ?, factory_deduction_id = ?, factory_ledger_entry_id = ?,
           approved_by_id = ?, approved_by_name = ?, approved_at = ?
       WHERE id = ?`
    ).run(stockTxId, dedId, ledgerEntryId, user.userId, user.userName, now, c.id)

    appendAuditEvent(db, {
      eventType: 'clearance.approved',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'clearance_record',
      targetId: String(c.id),
      outcome: 'success',
      details: {
        summary: `Approved clearance ${c.clearance_no} (${c.total_pairs} pairs, recovery PKR ${(c.factory_recovery_paisa / 100).toFixed(2)}).`
      }
    })
  })

  tx.immediate()
  return getClearanceRecord(db, clearanceId)
}

export function reverseClearanceRecord(
  db: Database.Database,
  rawInput: ReverseClearanceInput
): ClearanceRecord {
  const user = requireOwnerRole('Reverse Clearance Record')
  const input = ReverseClearanceInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const c = db
      .prepare(`SELECT * FROM clearance_records WHERE id = ?`)
      .get(input.clearanceId) as {
      id: number
      clearance_no: string
      factory_id: number
      design_id: number
      color_id: number
      location_id: number
      packing_type: ClearancePackingType
      packet_count: number
      factory_recovery_paisa: number
      factory_deduction_id: number | null
      factory_ledger_entry_id: number | null
      status: string
    } | undefined
    if (!c) throw new Error('Clearance record not found.')
    if (c.status !== 'approved') throw new Error('Only approved clearance records can be reversed.')

    const sizeDist = buildStrictSizeDistribution(c.packing_type, c.packet_count)
    const stRes = db
      .prepare(
        `INSERT INTO stock_transactions
         (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
          reason, notes, user_id, user_name, user_role, created_at)
         VALUES (?, 'adjustment_increase', ?, NULL, ?, 'Clearance Reversal', ?, ?, ?, ?, ?)`
      )
      .run(
        `CLR-REV-${c.clearance_no}`,
        now.slice(0, 10),
        c.location_id,
        `Reversal of ${c.clearance_no}: ${input.reason}`,
        user.userId,
        user.userName,
        user.userRole,
        now
      )
    const revStockTxId = Number(stRes.lastInsertRowid)
    const insLine = db.prepare(
      `INSERT INTO stock_transaction_lines
       (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const upsertBal = db.prepare(
      `INSERT INTO stock_balances (design_id, color_id, location_id, size, quantity_pairs, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(design_id, color_id, location_id, size)
       DO UPDATE SET quantity_pairs = quantity_pairs + excluded.quantity_pairs, updated_at = excluded.updated_at`
    )
    for (const s of sizeDist) {
      insLine.run(
        revStockTxId,
        c.design_id,
        c.color_id,
        c.location_id,
        s.size,
        s.pairs,
        c.packing_type,
        c.packet_count,
        now
      )
      upsertBal.run(c.design_id, c.color_id, c.location_id, s.size, s.pairs, now)
    }

    let revLedgerId: number | null = null
    if (c.factory_ledger_entry_id && c.factory_deduction_id) {
      const revEntryNo = nextSeq(db, 'factory_ledger_entries', 'FLE')
      const rRes = db
        .prepare(
          `INSERT INTO factory_ledger_entries
           (entry_no, idempotency_key, factory_id, entry_date, entry_type, bucket, direction,
            amount_paisa, description, source_type, source_id, source_ref, purchase_id,
            reversal_of_entry_id, created_by_id, created_by_name, created_by_role, created_at)
           VALUES (?, ?, ?, ?, 'reversal', 'payable', 'credit', ?, ?, 'ledger_reversal', ?, ?, NULL, ?, ?, ?, ?, ?)`
        )
        .run(
          revEntryNo,
          `clearance_rev:${c.id}`,
          c.factory_id,
          now.slice(0, 10),
          c.factory_recovery_paisa,
          `Reversal of clearance ${c.clearance_no}: ${input.reason}`,
          c.factory_ledger_entry_id,
          c.clearance_no,
          c.factory_ledger_entry_id,
          user.userId,
          user.userName,
          user.userRole,
          now
        )
      revLedgerId = Number(rRes.lastInsertRowid)

      db.prepare(
        `UPDATE factory_deductions
         SET status = 'reversed', reversal_ledger_entry_id = ?, reversed_by_name = ?, reversed_at = ?, reversal_reason = ?
         WHERE id = ?`
      ).run(revLedgerId, user.userName, now, input.reason, c.factory_deduction_id)
    }

    db.prepare(
      `UPDATE clearance_records
       SET status = 'reversed', reversal_stock_tx_id = ?, reversal_ledger_entry_id = ?, reversal_reason = ?
       WHERE id = ?`
    ).run(revStockTxId, revLedgerId, input.reason, c.id)

    appendAuditEvent(db, {
      eventType: 'clearance.reversed',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'clearance_record',
      targetId: String(c.id),
      outcome: 'success',
      details: { summary: `Reversed clearance ${c.clearance_no}: ${input.reason}` }
    })
  })

  tx.immediate()
  return getClearanceRecord(db, input.clearanceId)
}

export function getClearanceReportSummary(db: Database.Database): ClearanceReportSummary {
  requirePermission('clearance.view', 'Get Clearance Report Summary')
  const approved = listClearanceRecords(db).filter((r) => r.status === 'approved')
  return {
    totalRecords: approved.length,
    totalPairs: approved.reduce((s, r) => s + r.totalPairs, 0),
    totalPurchaseCostPaisa: approved.reduce((s, r) => s + r.totalPurchaseCostPaisa, 0),
    totalRealizedSalePaisa: approved.reduce((s, r) => s + r.totalClearanceSalePaisa, 0),
    totalFactoryRecoveryPaisa: approved.reduce((s, r) => s + r.factoryRecoveryPaisa, 0)
  }
}
