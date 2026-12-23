import type Database from 'better-sqlite3'
import { createHash } from 'crypto'
import {
  StageHistoricalImportInputSchema,
  type CustomerLedgerEntryType,
  type StageHistoricalImportInput,
  type StagedImportPreviewRow,
  type StageImportResult
} from '../../shared/customers'
import { pkrInputToPaisaAllowZero, realPkrToPaisaStrict } from '../../shared/factoryLedger'
import { requireOwnerRole } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'
import { insertCustomerLedgerEntry } from './customerLedgerRepository'

function nextBatchNo(db: Database.Database): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM customer_import_batches`)
    .get() as { max_id: number }
  return `IMP-${String(row.max_id + 1).padStart(5, '0')}`
}

/**
 * Stages and validates a historical customer account import (Model B boundary rules).
 * Supports 'opening_balance', 'historical_detail', and 'combined'.
 */
export function stageHistoricalCustomerImport(
  db: Database.Database,
  rawInput: StageHistoricalImportInput
): StageImportResult {
  const actor = requireOwnerRole('Stage Historical Customer Import')
  const input = StageHistoricalImportInputSchema.parse(rawInput)

  const cust = db
    .prepare(`SELECT id, customer_code FROM customers WHERE id = ?`)
    .get(input.customerId) as { id: number; customer_code: string } | undefined
  if (!cust) throw new Error(`Customer #${input.customerId} not found.`)

  // Model B exact date boundary normalization & checks
  let openEffDate: string | null = null
  let histStartDate: string | null = null
  const cutoffDate = input.cutoffDate

  if (input.importMode === 'opening_balance') {
    openEffDate = input.openingBalanceEffectiveDate || cutoffDate
    if (openEffDate !== cutoffDate) {
      throw new Error('In opening_balance mode, opening_balance_effective_date must equal cutoff_date.')
    }
  } else if (input.importMode === 'historical_detail') {
    histStartDate = input.historicalStartDate || ''
    if (!histStartDate || histStartDate >= cutoffDate) {
      throw new Error('historical_start_date must be strictly earlier than cutoff_date.')
    }
  } else {
    // combined
    histStartDate = input.historicalStartDate || ''
    openEffDate = input.openingBalanceEffectiveDate || histStartDate
    if (!histStartDate || openEffDate !== histStartDate || histStartDate >= cutoffDate) {
      throw new Error(
        'In combined mode, opening_balance_effective_date must equal historical_start_date and be strictly earlier than cutoff_date.'
      )
    }
  }

  const expectedClosingPaisa =
    input.expectedClosingPkr === 0
      ? 0
      : input.expectedClosingPkr > 0
        ? realPkrToPaisaStrict(input.expectedClosingPkr, 'expected closing balance')
        : -realPkrToPaisaStrict(Math.abs(input.expectedClosingPkr), 'expected closing balance')

  const stagedRows: StagedImportPreviewRow[] = []
  const seenKeys = new Set<string>()
  const existsKeyStmt = db.prepare(
    `SELECT 1 FROM customer_ledger_entries WHERE idempotency_key = ?`
  )
  let rowNo = 0

  // 1. Optional opening balance row (Model B priority 0)
  if (input.importMode === 'opening_balance' || input.importMode === 'combined') {
    const openAmtPaisa = pkrInputToPaisaAllowZero(input.openingAmountPkr ?? 0, 'opening balance')
    if (openAmtPaisa > 0) {
      rowNo += 1
      const key = `hist_open:${input.customerId}:${openEffDate}:${input.openingDirection}:${openAmtPaisa}`
      const isDup = Boolean(existsKeyStmt.get(key)) || seenKeys.has(key)
      seenKeys.add(key)

      const existingOpen = db
        .prepare(`SELECT id FROM customer_opening_balances WHERE customer_id = ?`)
        .get(input.customerId) as { id: number } | undefined

      stagedRows.push({
        rowNumber: rowNo,
        entryDate: openEffDate!,
        externalRef: `OPEN-${cust.customer_code}`,
        entryType: 'opening_balance',
        description: `Opening Balance Snapshot (${input.openingDirection.toUpperCase()})`,
        direction: input.openingDirection,
        amountPaisa: openAmtPaisa,
        idempotencyKey: key,
        validationStatus: isDup ? 'duplicate' : existingOpen ? 'error' : 'valid',
        validationMessage: isDup
          ? 'Already imported (duplicate idempotency_key — safely skipped).'
          : existingOpen
            ? 'Customer already has a posted opening balance.'
            : `Model B start-boundary snapshot before ${openEffDate} detail.`
      })
    }
  }

  // 2. Detailed historical rows (Model B priority 1: inclusive start, exclusive cutoff)
  if (input.importMode === 'historical_detail' || input.importMode === 'combined') {
    for (const r of input.rows) {
      rowNo += 1
      const amtPaisa = realPkrToPaisaStrict(r.amountPkr, `row ${rowNo} amount`)
      const normRef = r.externalRef.trim().toLowerCase()
      const key = `hist_detail:${input.customerId}:${normRef}:${r.entryDate}:${r.direction}:${amtPaisa}`
      const isDup = Boolean(existsKeyStmt.get(key)) || seenKeys.has(key)
      seenKeys.add(key)

      let status: 'valid' | 'duplicate' | 'error' = 'valid'
      let msg = 'Valid historical row.'
      if (r.entryDate < histStartDate!) {
        status = 'error'
        msg = `Date ${r.entryDate} is before historical_start_date (${histStartDate}).`
      } else if (r.entryDate >= cutoffDate) {
        status = 'error'
        msg = `Date ${r.entryDate} is on or after cutoff_date (${cutoffDate}); belongs to live ERP.`
      } else if (isDup) {
        status = 'duplicate'
        msg = 'Duplicate idempotency_key — safely skipped on re-import.'
      }

      stagedRows.push({
        rowNumber: rowNo,
        entryDate: r.entryDate,
        externalRef: r.externalRef,
        entryType: r.entryType,
        description: r.description || r.entryType,
        direction: r.direction,
        amountPaisa: amtPaisa,
        idempotencyKey: key,
        validationStatus: status,
        validationMessage: msg
      })
    }
  }

  let computedClosingPaisa = 0
  let totalDr = 0
  let totalCr = 0
  let validCount = 0
  let duplicateCount = 0
  let errorCount = 0
  for (const sr of stagedRows) {
    if (sr.validationStatus === 'error') {
      errorCount += 1
      continue
    }
    if (sr.validationStatus === 'duplicate') duplicateCount += 1
    else validCount += 1
    if (sr.direction === 'debit') {
      totalDr += sr.amountPaisa
      computedClosingPaisa += sr.amountPaisa
    } else {
      totalCr += sr.amountPaisa
      computedClosingPaisa -= sr.amountPaisa
    }
  }
  const variancePaisa = expectedClosingPaisa - computedClosingPaisa
  const reconciliationPassed = errorCount === 0 && variancePaisa === 0

  const sourceSha256 = createHash('sha256')
    .update(JSON.stringify(input))
    .digest('hex')

  let batchId = 0
  const batchNo = nextBatchNo(db)
  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    const bRes = db
      .prepare(
        `INSERT INTO customer_import_batches (
           batch_no, import_mode, opening_balance_effective_date, historical_start_date,
           cutoff_date, source_filename, source_sha256, status, total_rows, valid_rows,
           duplicate_rows, error_rows, total_debit_paisa, total_credit_paisa,
           expected_closing_paisa, reconciliation_passed, reconciliation_notes,
           created_by_id, created_by_name, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'validated', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        batchNo,
        input.importMode,
        openEffDate,
        histStartDate,
        cutoffDate,
        input.sourceFilename,
        sourceSha256,
        stagedRows.length,
        validCount,
        duplicateCount,
        errorCount,
        totalDr,
        totalCr,
        expectedClosingPaisa,
        reconciliationPassed ? 1 : 0,
        reconciliationPassed ? 'Balanced (variance = 0)' : `Variance: ${variancePaisa} paisa`,
        actor.userId,
        actor.userName,
        now
      )
    batchId = Number(bRes.lastInsertRowid)

    const insRow = db.prepare(
      `INSERT INTO customer_import_rows (
         batch_id, row_number, customer_id, entry_date, external_ref, entry_type,
         description, direction, amount_paisa, idempotency_key, validation_status, validation_message
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const sr of stagedRows) {
      insRow.run(
        batchId,
        sr.rowNumber,
        input.customerId,
        sr.entryDate,
        sr.externalRef,
        sr.entryType,
        sr.description,
        sr.direction,
        sr.amountPaisa,
        sr.idempotencyKey,
        sr.validationStatus,
        sr.validationMessage
      )
    }

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer_import.staged',
      targetType: 'customer_import_batch',
      targetId: String(batchId),
      outcome: 'success',
      details: { batchNo, importMode: input.importMode, validCount, duplicateCount, errorCount, variancePaisa }
    })
  })
  tx.immediate()

  return {
    batchId,
    batchNo,
    importMode: input.importMode,
    openingBalanceEffectiveDate: openEffDate,
    historicalStartDate: histStartDate,
    cutoffDate,
    computedClosingPaisa,
    expectedClosingPaisa,
    variancePaisa,
    validCount,
    duplicateCount,
    errorCount,
    reconciliationPassed,
    rows: stagedRows
  }
}

/**
 * Atomically commits a validated & reconciled historical import batch (idempotently skipping duplicates).
 */
export function commitHistoricalCustomerImport(
  db: Database.Database,
  batchId: number
): { postedCount: number; skippedDuplicates: number } {
  const actor = requireOwnerRole('Commit Historical Customer Import')
  let postedCount = 0
  let skippedDuplicates = 0

  const tx = db.transaction(() => {
    const batch = db
      .prepare(`SELECT * FROM customer_import_batches WHERE id = ?`)
      .get(batchId) as Record<string, unknown> | undefined
    if (!batch) throw new Error(`Import batch #${batchId} not found.`)
    if (batch.status !== 'validated') {
      throw new Error(`Import batch cannot be committed (status: ${String(batch.status)}).`)
    }
    if (Number(batch.reconciliation_passed) !== 1) {
      throw new Error('Cannot commit import batch: validation errors or non-zero reconciliation variance.')
    }

    const rows = db
      .prepare(
        `SELECT * FROM customer_import_rows WHERE batch_id = ? ORDER BY row_number ASC`
      )
      .all(batchId) as Array<Record<string, unknown>>

    const now = new Date().toISOString()
    for (const r of rows) {
      if (r.validation_status === 'duplicate') {
        skippedDuplicates += 1
        continue
      }
      if (r.validation_status !== 'valid') {
        throw new Error(`Unexpected non-valid row #${String(r.row_number)} in batch.`)
      }

      const key = String(r.idempotency_key)
      const exists = db
        .prepare(`SELECT 1 FROM customer_ledger_entries WHERE idempotency_key = ?`)
        .get(key)
      if (exists) {
        skippedDuplicates += 1
        continue
      }

      const isOpening = r.entry_type === 'opening_balance'
      const ledgerEntryId = insertCustomerLedgerEntry(db, {
        idempotencyKey: key,
        customerId: Number(r.customer_id),
        entryDate: String(r.entry_date),
        entryType: r.entry_type as CustomerLedgerEntryType,
        direction: r.direction as 'debit' | 'credit',
        amountPaisa: Number(r.amount_paisa),
        description: String(r.description),
        sourceType: isOpening ? 'customer_opening_balance' : 'historical_import',
        sourceId: batchId,
        sourceRef: String(r.external_ref),
        originKind: isOpening ? 'opening' : 'historical',
        importBatchId: batchId,
        user: actor,
        createdAt: now
      })

      if (isOpening) {
        db.prepare(
          `INSERT INTO customer_opening_balances (
             customer_id, as_of_date, direction, amount_paisa, notes, source_mode,
             import_batch_id, ledger_entry_id, status, created_by_id, created_by_name, created_at
           ) VALUES (?, ?, ?, ?, ?, 'historical_import', ?, ?, 'posted', ?, ?, ?)`
        ).run(
          Number(r.customer_id),
          String(r.entry_date),
          String(r.direction),
          Number(r.amount_paisa),
          String(r.description),
          batchId,
          ledgerEntryId,
          actor.userId,
          actor.userName,
          now
        )
      }

      db.prepare(
        `UPDATE customer_import_rows
         SET validation_status = 'posted', posted_ledger_entry_id = ?
         WHERE id = ?`
      ).run(ledgerEntryId, Number(r.id))
      postedCount += 1
    }

    db.prepare(
      `UPDATE customer_import_batches
       SET status = 'approved_posted', approved_by_id = ?, approved_by_name = ?, approved_at = ?
       WHERE id = ?`
    ).run(actor.userId, actor.userName, now, batchId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer_import.committed',
      targetType: 'customer_import_batch',
      targetId: String(batchId),
      outcome: 'success',
      details: { batchNo: batch.batch_no, postedCount, skippedDuplicates }
    })
  })
  tx.immediate()

  return { postedCount, skippedDuplicates }
}
