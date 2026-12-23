import type Database from 'better-sqlite3'
import {
  AccountStatementFilterSchema,
  CreateBankReconciliationInputSchema,
  CreateExpenseCategoryInputSchema,
  CreateFinancialAccountInputSchema,
  CreateTransferInputSchema,
  CreateVoucherInputSchema,
  DailyCashClosingInputSchema,
  LinkExternalPaymentInputSchema,
  PostAccountOpeningBalanceInputSchema,
  ReverseFinancialItemInputSchema,
  UpdateFinancialAccountInputSchema,
  type AccountStatementFilter,
  type AccountStatementResult,
  type BankReconciliationRecord,
  type CashBankReconciliationReport,
  type CreateBankReconciliationInput,
  type CreateExpenseCategoryInput,
  type CreateFinancialAccountInput,
  type CreateTransferInput,
  type CreateVoucherInput,
  type DailyCashClosingInput,
  type DailyCashClosingRecord,
  type ExpenseCategoryRecord,
  type ExternalLinkCandidateRow,
  type FinancialAccountRecord,
  type FinancialEntryDirection,
  type FinancialEntryType,
  type FinancialLedgerEntryRecord,
  type FinancialTransferRecord,
  type FinancialVoucherRecord,
  type FinancialVoucherType,
  type LinkExternalPaymentInput,
  type PostAccountOpeningBalanceInput,
  type ReverseFinancialItemInput,
  type UnifiedChequeSummaryRow,
  type UpdateFinancialAccountInput
} from '../../shared/cashBank'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'

function toPaisa(val: string | number): number {
  const num = typeof val === 'string' ? Number(val.trim()) : val
  if (!Number.isFinite(num)) throw new Error('Invalid monetary amount.')
  return realPkrToPaisaStrict(num)
}
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'

function getAccountBalancePaisa(db: Database.Database, accountId: number, upToDate?: string): number {
  const row = upToDate
    ? (db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) AS bal
           FROM financial_ledger_entries
           WHERE account_id = ? AND entry_date <= ?`
        )
        .get(accountId, upToDate) as { bal: number })
    : (db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) AS bal
           FROM financial_ledger_entries
           WHERE account_id = ?`
        )
        .get(accountId) as { bal: number })
  return row.bal
}

function getAccountBalanceBeforeDate(db: Database.Database, accountId: number, beforeDate: string): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) AS bal
       FROM financial_ledger_entries
       WHERE account_id = ? AND entry_date < ?`
    )
    .get(accountId, beforeDate) as { bal: number }
  return row.bal
}

function nextSeqCode(db: Database.Database, table: string, prefix: string, voucherType?: string): string {
  if (voucherType) {
    const row = db
      .prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE voucher_type = ?`)
      .get(voucherType) as { cnt: number }
    return `${prefix}-${String(row.cnt + 1).padStart(6, '0')}`
  }
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${table}`)
    .get() as { max_id: number }
  return `${prefix}-${String(row.max_id + 1).padStart(6, '0')}`
}

function voucherPrefix(t: FinancialVoucherType): string {
  switch (t) {
    case 'receipt_voucher':
      return 'RV'
    case 'payment_voucher':
      return 'PV'
    case 'bank_deposit':
      return 'BD'
    case 'bank_withdrawal':
      return 'BW'
    case 'expense':
      return 'EXP'
  }
}

function voucherDirection(t: FinancialVoucherType): FinancialEntryDirection {
  return t === 'receipt_voucher' || t === 'bank_deposit' ? 'in' : 'out'
}

function ensureSufficientBalance(
  db: Database.Database,
  account: { id: number; code: string; allow_negative: number },
  outAmountPaisa: number
): void {
  if (account.allow_negative === 1) return
  const bal = getAccountBalancePaisa(db, account.id)
  if (bal - outAmountPaisa < 0) {
    throw new Error(
      `Insufficient balance in account ${account.code}. Available: PKR ${(bal / 100).toFixed(2)}, Required: PKR ${(outAmountPaisa / 100).toFixed(2)}.`
    )
  }
}

function insertLedgerEntry(
  db: Database.Database,
  params: {
    accountId: number
    entryDate: string
    direction: FinancialEntryDirection
    amountPaisa: number
    entryType: FinancialEntryType
    sourceType: string
    sourceId: number
    referenceNo?: string
    description?: string
    reversalOfEntryId?: number | null
    actorId: string
    actorName: string
    createdAt: string
  }
): number {
  const res = db
    .prepare(
      `INSERT INTO financial_ledger_entries
       (account_id, entry_date, direction, amount_paisa, entry_type, source_type, source_id,
        reference_no, description, reversal_of_entry_id, created_by_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.accountId,
      params.entryDate,
      params.direction,
      params.amountPaisa,
      params.entryType,
      params.sourceType,
      params.sourceId,
      params.referenceNo ?? '',
      params.description ?? '',
      params.reversalOfEntryId ?? null,
      params.actorId,
      params.actorName,
      params.createdAt
    )
  return Number(res.lastInsertRowid)
}

function mapAccountRow(
  db: Database.Database,
  r: {
    id: number
    code: string
    account_type: string
    account_name: string
    bank_name: string
    account_number: string
    iban: string
    branch: string
    allow_negative: number
    is_active: number
    is_default: number
    created_at: string
    updated_at: string
  }
): FinancialAccountRecord {
  return {
    id: r.id,
    code: r.code,
    accountType: r.account_type as FinancialAccountRecord['accountType'],
    accountName: r.account_name,
    bankName: r.bank_name,
    accountNumber: r.account_number,
    iban: r.iban,
    branch: r.branch,
    allowNegative: r.allow_negative === 1,
    isActive: r.is_active === 1,
    isDefault: r.is_default === 1,
    balancePaisa: getAccountBalancePaisa(db, r.id),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

export function listFinancialAccounts(db: Database.Database): FinancialAccountRecord[] {
  requirePermission('cash_bank.view', 'List Financial Accounts')
  const rows = db
    .prepare(
      `SELECT * FROM financial_accounts
       ORDER BY is_default DESC, account_type ASC, code ASC`
    )
    .all() as Array<Parameters<typeof mapAccountRow>[1]>
  return rows.map((r) => mapAccountRow(db, r))
}

export function createFinancialAccount(
  db: Database.Database,
  rawInput: CreateFinancialAccountInput
): FinancialAccountRecord {
  const user = requireOwnerRole('Create Financial Account')
  const input = CreateFinancialAccountInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    if (input.isDefault) {
      db.prepare(`UPDATE financial_accounts SET is_default = 0 WHERE account_type = ?`).run(
        input.accountType
      )
    }
    const res = db
      .prepare(
        `INSERT INTO financial_accounts
         (code, account_type, account_name, bank_name, account_number, iban, branch, allow_negative, is_active, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .run(
        input.code,
        input.accountType,
        input.accountName,
        input.bankName,
        input.accountNumber,
        input.iban,
        input.branch,
        input.allowNegative ? 1 : 0,
        input.isDefault ? 1 : 0,
        now,
        now
      )
    const id = Number(res.lastInsertRowid)
    appendAuditEvent(db, {
      eventType: 'cash_bank.account.created',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'financial_account',
      targetId: String(id),
      outcome: 'success',
      details: { summary: `Created ${input.accountType} account ${input.code} (${input.accountName}).` }
    })
    return id
  })
  const id = tx.immediate()
  const row = db
    .prepare(`SELECT * FROM financial_accounts WHERE id = ?`)
    .get(id) as Parameters<typeof mapAccountRow>[1]
  return mapAccountRow(db, row)
}

export function updateFinancialAccount(
  db: Database.Database,
  rawInput: UpdateFinancialAccountInput
): FinancialAccountRecord {
  const user = requireOwnerRole('Update Financial Account')
  const input = UpdateFinancialAccountInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM financial_accounts WHERE id = ?`)
      .get(input.id) as Parameters<typeof mapAccountRow>[1] | undefined
    if (!existing) throw new Error('Financial account not found.')

    if (input.isDefault) {
      db.prepare(`UPDATE financial_accounts SET is_default = 0 WHERE account_type = ?`).run(
        existing.account_type
      )
    }
    db.prepare(
      `UPDATE financial_accounts
       SET account_name = ?, bank_name = ?, account_number = ?, iban = ?, branch = ?,
           allow_negative = ?, is_active = ?, is_default = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.accountName,
      input.bankName,
      input.accountNumber,
      input.iban,
      input.branch,
      input.allowNegative ? 1 : 0,
      input.isActive ? 1 : 0,
      input.isDefault ? 1 : 0,
      now,
      input.id
    )
    appendAuditEvent(db, {
      eventType: 'cash_bank.account.updated',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'financial_account',
      targetId: String(input.id),
      outcome: 'success',
      details: { summary: `Updated financial account ${existing.code}.` }
    })
  })
  tx.immediate()
  const row = db
    .prepare(`SELECT * FROM financial_accounts WHERE id = ?`)
    .get(input.id) as Parameters<typeof mapAccountRow>[1]
  return mapAccountRow(db, row)
}

export function postAccountOpeningBalance(
  db: Database.Database,
  rawInput: PostAccountOpeningBalanceInput
): FinancialAccountRecord {
  const user = requireOwnerRole('Post Financial Account Opening Balance')
  const input = PostAccountOpeningBalanceInputSchema.parse(rawInput)
  const amountPaisa = toPaisa(input.amountPkr)
  if (amountPaisa < 0) throw new Error('Opening balance cannot be negative.')
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const account = db
      .prepare(`SELECT * FROM financial_accounts WHERE id = ?`)
      .get(input.accountId) as Parameters<typeof mapAccountRow>[1] | undefined
    if (!account) throw new Error('Financial account not found.')

    const active = db
      .prepare(
        `SELECT id FROM financial_opening_balances WHERE account_id = ? AND status = 'posted'`
      )
      .get(input.accountId)
    if (active) {
      throw new Error(`Account ${account.code} already has an active opening balance. Reverse it first.`)
    }

    const res = db
      .prepare(
        `INSERT INTO financial_opening_balances
         (account_id, as_of_date, amount_paisa, notes, status, created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, 'posted', ?, ?, ?)`
      )
      .run(input.accountId, input.asOfDate, amountPaisa, input.notes, user.userId, user.userName, now)
    const openingId = Number(res.lastInsertRowid)

    let ledgerEntryId: number | null = null
    if (amountPaisa > 0) {
      ledgerEntryId = insertLedgerEntry(db, {
        accountId: input.accountId,
        entryDate: input.asOfDate,
        direction: 'in',
        amountPaisa,
        entryType: 'opening_balance',
        sourceType: 'opening_balance',
        sourceId: openingId,
        referenceNo: `OPEN-${account.code}`,
        description: input.notes || `Opening balance as of ${input.asOfDate}`,
        actorId: user.userId,
        actorName: user.userName,
        createdAt: now
      })
      db.prepare(`UPDATE financial_opening_balances SET ledger_entry_id = ? WHERE id = ?`).run(
        ledgerEntryId,
        openingId
      )
    }

    appendAuditEvent(db, {
      eventType: 'cash_bank.opening.posted',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'financial_opening_balance',
      targetId: String(openingId),
      outcome: 'success',
      details: { summary: `Posted opening balance PKR ${(amountPaisa / 100).toFixed(2)} for ${account.code}.` }
    })
  })
  tx.immediate()

  const row = db
    .prepare(`SELECT * FROM financial_accounts WHERE id = ?`)
    .get(input.accountId) as Parameters<typeof mapAccountRow>[1]
  return mapAccountRow(db, row)
}

export function listExpenseCategories(db: Database.Database): ExpenseCategoryRecord[] {
  requirePermission('cash_bank.view', 'List Expense Categories')
  const rows = db
    .prepare(`SELECT id, code, name, is_active, created_at FROM expense_categories ORDER BY name ASC`)
    .all() as Array<{ id: number; code: string; name: string; is_active: number; created_at: string }>
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    isActive: r.is_active === 1,
    createdAt: r.created_at
  }))
}

export function createExpenseCategory(
  db: Database.Database,
  rawInput: CreateExpenseCategoryInput
): ExpenseCategoryRecord {
  const user = requireOwnerRole('Create Expense Category')
  const input = CreateExpenseCategoryInputSchema.parse(rawInput)
  const now = new Date().toISOString()
  const res = db
    .prepare(`INSERT INTO expense_categories (code, name, is_active, created_at) VALUES (?, ?, 1, ?)`)
    .run(input.code, input.name, now)
  const id = Number(res.lastInsertRowid)
  appendAuditEvent(db, {
    eventType: 'cash_bank.expense_category.created',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'expense_category',
    targetId: String(id),
    outcome: 'success',
    details: { summary: `Created expense category ${input.code} (${input.name}).` }
  })
  return { id, code: input.code, name: input.name, isActive: true, createdAt: now }
}

function getVoucherByIdInternal(db: Database.Database, id: number): FinancialVoucherRecord {
  const r = db
    .prepare(
      `SELECT v.*, a.code AS account_code, a.account_name, ec.name AS expense_category_name
       FROM financial_vouchers v
       JOIN financial_accounts a ON a.id = v.account_id
       LEFT JOIN expense_categories ec ON ec.id = v.expense_category_id
       WHERE v.id = ?`
    )
    .get(id) as
    | {
        id: number
        voucher_no: string
        voucher_type: FinancialVoucherType
        voucher_date: string
        account_id: number
        account_code: string
        account_name: string
        counterparty_name: string
        expense_category_id: number | null
        expense_category_name: string | null
        reference_no: string
        amount_paisa: number
        description: string
        status: FinancialVoucherRecord['status']
        ledger_entry_id: number | null
        reversal_ledger_entry_id: number | null
        reversal_reason: string | null
        created_by_name: string
        created_at: string
        approved_by_name: string | null
        approved_at: string | null
      }
    | undefined
  if (!r) throw new Error('Voucher not found.')
  return {
    id: r.id,
    voucherNo: r.voucher_no,
    voucherType: r.voucher_type,
    voucherDate: r.voucher_date,
    accountId: r.account_id,
    accountCode: r.account_code,
    accountName: r.account_name,
    counterpartyName: r.counterparty_name,
    expenseCategoryId: r.expense_category_id,
    expenseCategoryName: r.expense_category_name,
    referenceNo: r.reference_no,
    amountPaisa: r.amount_paisa,
    description: r.description,
    status: r.status,
    ledgerEntryId: r.ledger_entry_id,
    reversalLedgerEntryId: r.reversal_ledger_entry_id,
    reversalReason: r.reversal_reason,
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    approvedByName: r.approved_by_name,
    approvedAt: r.approved_at
  }
}

export function listFinancialVouchers(
  db: Database.Database,
  accountId?: number
): FinancialVoucherRecord[] {
  requirePermission('cash_bank.view', 'List Financial Vouchers')
  const rows = accountId
    ? (db
        .prepare(
          `SELECT id FROM financial_vouchers WHERE account_id = ? ORDER BY voucher_date DESC, id DESC`
        )
        .all(accountId) as Array<{ id: number }>)
    : (db
        .prepare(`SELECT id FROM financial_vouchers ORDER BY voucher_date DESC, id DESC LIMIT 300`)
        .all() as Array<{ id: number }>)
  return rows.map((r) => getVoucherByIdInternal(db, r.id))
}

export function createFinancialVoucher(
  db: Database.Database,
  rawInput: CreateVoucherInput
): FinancialVoucherRecord {
  const user = requirePermission('cash_bank.voucher.draft', 'Create Financial Voucher')
  const input = CreateVoucherInputSchema.parse(rawInput)
  const amountPaisa = toPaisa(input.amountPkr)
  if (amountPaisa <= 0) throw new Error('Voucher amount must be greater than zero.')
  if (input.voucherType === 'expense' && !input.expenseCategoryId) {
    throw new Error('Expense category is required for expense vouchers.')
  }
  if (input.autoPost && user.userRole !== 'owner') {
    throw new Error('Only Owner can immediately post vouchers. Salesman must save as draft.')
  }
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const account = db
      .prepare(`SELECT * FROM financial_accounts WHERE id = ?`)
      .get(input.accountId) as { id: number; code: string; is_active: number; allow_negative: number } | undefined
    if (!account) throw new Error('Financial account not found.')
    if (account.is_active !== 1) throw new Error(`Financial account ${account.code} is inactive.`)

    const vNo = nextSeqCode(db, 'financial_vouchers', voucherPrefix(input.voucherType), input.voucherType)
    const res = db
      .prepare(
        `INSERT INTO financial_vouchers
         (voucher_no, voucher_type, voucher_date, account_id, counterparty_name, expense_category_id,
          reference_no, amount_paisa, description, status, created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
      )
      .run(
        vNo,
        input.voucherType,
        input.voucherDate,
        input.accountId,
        input.counterpartyName,
        input.voucherType === 'expense' ? (input.expenseCategoryId ?? null) : null,
        input.referenceNo,
        amountPaisa,
        input.description,
        user.userId,
        user.userName,
        now
      )
    const voucherId = Number(res.lastInsertRowid)

    appendAuditEvent(db, {
      eventType: 'cash_bank.voucher.created',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'financial_voucher',
      targetId: String(voucherId),
      outcome: 'success',
      details: { summary: `Created draft ${input.voucherType} ${vNo} for PKR ${(amountPaisa / 100).toFixed(2)}.` }
    })

    if (input.autoPost) {
      postVoucherInternal(db, voucherId, user, now)
    }

    return voucherId
  })

  const id = tx.immediate()
  return getVoucherByIdInternal(db, id)
}

function postVoucherInternal(
  db: Database.Database,
  voucherId: number,
  user: { userId: string; userName: string; userRole: 'owner' | 'salesman' },
  now: string
): void {
  const v = db
    .prepare(`SELECT * FROM financial_vouchers WHERE id = ?`)
    .get(voucherId) as {
    id: number
    voucher_no: string
    voucher_type: FinancialVoucherType
    voucher_date: string
    account_id: number
    reference_no: string
    amount_paisa: number
    description: string
    status: string
  } | undefined
  if (!v) throw new Error('Voucher not found.')
  if (v.status !== 'draft') throw new Error(`Only draft vouchers can be posted (current: ${v.status}).`)

  const account = db
    .prepare(`SELECT id, code, is_active, allow_negative FROM financial_accounts WHERE id = ?`)
    .get(v.account_id) as { id: number; code: string; is_active: number; allow_negative: number } | undefined
  if (!account || account.is_active !== 1) throw new Error('Target financial account is inactive.')

  const direction = voucherDirection(v.voucher_type)
  if (direction === 'out') {
    ensureSufficientBalance(db, account, v.amount_paisa)
  }

  const ledgerId = insertLedgerEntry(db, {
    accountId: v.account_id,
    entryDate: v.voucher_date,
    direction,
    amountPaisa: v.amount_paisa,
    entryType: v.voucher_type,
    sourceType: v.voucher_type === 'expense' ? 'expense' : 'voucher',
    sourceId: v.id,
    referenceNo: v.reference_no || v.voucher_no,
    description: v.description || `${v.voucher_type} ${v.voucher_no}`,
    actorId: user.userId,
    actorName: user.userName,
    createdAt: now
  })

  db.prepare(
    `UPDATE financial_vouchers
     SET status = 'posted', ledger_entry_id = ?, approved_by_id = ?, approved_by_name = ?, approved_at = ?
     WHERE id = ?`
  ).run(ledgerId, user.userId, user.userName, now, v.id)

  appendAuditEvent(db, {
    eventType: 'cash_bank.voucher.posted',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'financial_voucher',
    targetId: String(v.id),
    outcome: 'success',
    details: { summary: `Posted ${v.voucher_type} ${v.voucher_no} (${direction.toUpperCase()} PKR ${(v.amount_paisa / 100).toFixed(2)}) on ${account.code}.` }
  })
}

export function approveFinancialVoucher(
  db: Database.Database,
  voucherId: number
): FinancialVoucherRecord {
  const user = requireOwnerRole('Approve & Post Financial Voucher')
  const now = new Date().toISOString()
  const tx = db.transaction(() => {
    postVoucherInternal(db, voucherId, user, now)
  })
  tx.immediate()
  return getVoucherByIdInternal(db, voucherId)
}

export function reverseFinancialVoucher(
  db: Database.Database,
  rawInput: ReverseFinancialItemInput
): FinancialVoucherRecord {
  const user = requireOwnerRole('Reverse Financial Voucher')
  const input = ReverseFinancialItemInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const v = db
      .prepare(`SELECT * FROM financial_vouchers WHERE id = ?`)
      .get(input.id) as {
      id: number
      voucher_no: string
      voucher_type: FinancialVoucherType
      voucher_date: string
      account_id: number
      amount_paisa: number
      status: string
      ledger_entry_id: number | null
    } | undefined
    if (!v) throw new Error('Voucher not found.')
    if (v.status !== 'posted' || !v.ledger_entry_id) {
      throw new Error(`Only posted vouchers can be reversed (current: ${v.status}).`)
    }

    const origDir = voucherDirection(v.voucher_type)
    const revDir: FinancialEntryDirection = origDir === 'in' ? 'out' : 'in'
    if (revDir === 'out') {
      const account = db
        .prepare(`SELECT id, code, allow_negative FROM financial_accounts WHERE id = ?`)
        .get(v.account_id) as { id: number; code: string; allow_negative: number }
      ensureSufficientBalance(db, account, v.amount_paisa)
    }

    const revEntryId = insertLedgerEntry(db, {
      accountId: v.account_id,
      entryDate: now.slice(0, 10),
      direction: revDir,
      amountPaisa: v.amount_paisa,
      entryType: 'reversal',
      sourceType: 'reversal',
      sourceId: v.id,
      referenceNo: `REV-${v.voucher_no}`,
      description: `Reversal of ${v.voucher_no}: ${input.reason}`,
      reversalOfEntryId: v.ledger_entry_id,
      actorId: user.userId,
      actorName: user.userName,
      createdAt: now
    })

    db.prepare(
      `UPDATE financial_vouchers
       SET status = 'reversed', reversal_ledger_entry_id = ?, reversal_reason = ?,
           reversed_by_id = ?, reversed_by_name = ?, reversed_at = ?
       WHERE id = ?`
    ).run(revEntryId, input.reason, user.userId, user.userName, now, v.id)

    appendAuditEvent(db, {
      eventType: 'cash_bank.voucher.reversed',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'financial_voucher',
      targetId: String(v.id),
      outcome: 'success',
      details: { summary: `Reversed voucher ${v.voucher_no}: ${input.reason}` }
    })
  })
  tx.immediate()
  return getVoucherByIdInternal(db, input.id)
}

export function listFinancialTransfers(db: Database.Database): FinancialTransferRecord[] {
  requirePermission('cash_bank.view', 'List Account Transfers')
  const rows = db
    .prepare(
      `SELECT t.*,
              fa.code AS from_code, fa.account_name AS from_name,
              ta.code AS to_code, ta.account_name AS to_name
       FROM financial_transfers t
       JOIN financial_accounts fa ON fa.id = t.from_account_id
       JOIN financial_accounts ta ON ta.id = t.to_account_id
       ORDER BY t.transfer_date DESC, t.id DESC LIMIT 200`
    )
    .all() as Array<{
    id: number
    transfer_no: string
    transfer_date: string
    from_account_id: number
    from_code: string
    from_name: string
    to_account_id: number
    to_code: string
    to_name: string
    amount_paisa: number
    reference_no: string
    notes: string
    status: 'posted' | 'reversed'
    out_ledger_entry_id: number
    in_ledger_entry_id: number
    reversal_reason: string | null
    created_by_name: string
    created_at: string
  }>
  return rows.map((r) => ({
    id: r.id,
    transferNo: r.transfer_no,
    transferDate: r.transfer_date,
    fromAccountId: r.from_account_id,
    fromAccountCode: r.from_code,
    fromAccountName: r.from_name,
    toAccountId: r.to_account_id,
    toAccountCode: r.to_code,
    toAccountName: r.to_name,
    amountPaisa: r.amount_paisa,
    referenceNo: r.reference_no,
    notes: r.notes,
    status: r.status,
    outLedgerEntryId: r.out_ledger_entry_id,
    inLedgerEntryId: r.in_ledger_entry_id,
    reversalReason: r.reversal_reason,
    createdByName: r.created_by_name,
    createdAt: r.created_at
  }))
}

export function createFinancialTransfer(
  db: Database.Database,
  rawInput: CreateTransferInput
): FinancialTransferRecord {
  const user = requireOwnerRole('Create Account Transfer')
  const input = CreateTransferInputSchema.parse(rawInput)
  if (input.fromAccountId === input.toAccountId) {
    throw new Error('Source and destination accounts must be different.')
  }
  const amountPaisa = toPaisa(input.amountPkr)
  if (amountPaisa <= 0) throw new Error('Transfer amount must be greater than zero.')
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const fromAcct = db
      .prepare(`SELECT id, code, is_active, allow_negative FROM financial_accounts WHERE id = ?`)
      .get(input.fromAccountId) as
      | { id: number; code: string; is_active: number; allow_negative: number }
      | undefined
    const toAcct = db
      .prepare(`SELECT id, code, is_active FROM financial_accounts WHERE id = ?`)
      .get(input.toAccountId) as { id: number; code: string; is_active: number } | undefined
    if (!fromAcct || !toAcct) throw new Error('Account not found.')
    if (fromAcct.is_active !== 1 || toAcct.is_active !== 1) {
      throw new Error('Both transfer accounts must be active.')
    }

    ensureSufficientBalance(db, fromAcct, amountPaisa)

    const tNo = nextSeqCode(db, 'financial_transfers', 'TRF')
    const outId = insertLedgerEntry(db, {
      accountId: fromAcct.id,
      entryDate: input.transferDate,
      direction: 'out',
      amountPaisa,
      entryType: 'transfer_out',
      sourceType: 'transfer',
      sourceId: 0,
      referenceNo: input.referenceNo || tNo,
      description: `Transfer ${tNo} to ${toAcct.code}${input.notes ? ` — ${input.notes}` : ''}`,
      actorId: user.userId,
      actorName: user.userName,
      createdAt: now
    })
    const inId = insertLedgerEntry(db, {
      accountId: toAcct.id,
      entryDate: input.transferDate,
      direction: 'in',
      amountPaisa,
      entryType: 'transfer_in',
      sourceType: 'transfer',
      sourceId: 0,
      referenceNo: input.referenceNo || tNo,
      description: `Transfer ${tNo} from ${fromAcct.code}${input.notes ? ` — ${input.notes}` : ''}`,
      actorId: user.userId,
      actorName: user.userName,
      createdAt: now
    })

    const res = db
      .prepare(
        `INSERT INTO financial_transfers
         (transfer_no, transfer_date, from_account_id, to_account_id, amount_paisa, reference_no, notes,
          status, out_ledger_entry_id, in_ledger_entry_id, created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?)`
      )
      .run(
        tNo,
        input.transferDate,
        fromAcct.id,
        toAcct.id,
        amountPaisa,
        input.referenceNo,
        input.notes,
        outId,
        inId,
        user.userId,
        user.userName,
        now
      )
    const id = Number(res.lastInsertRowid)
    appendAuditEvent(db, {
      eventType: 'cash_bank.transfer.posted',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'financial_transfer',
      targetId: String(id),
      outcome: 'success',
      details: { summary: `Transferred PKR ${(amountPaisa / 100).toFixed(2)} from ${fromAcct.code} to ${toAcct.code} (${tNo}).` }
    })
    return id
  })

  const id = tx.immediate()
  return listFinancialTransfers(db).find((t) => t.id === id)!
}

export function reverseFinancialTransfer(
  db: Database.Database,
  rawInput: ReverseFinancialItemInput
): FinancialTransferRecord {
  const user = requireOwnerRole('Reverse Account Transfer')
  const input = ReverseFinancialItemInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const t = db
      .prepare(`SELECT * FROM financial_transfers WHERE id = ?`)
      .get(input.id) as {
      id: number
      transfer_no: string
      from_account_id: number
      to_account_id: number
      amount_paisa: number
      status: string
      out_ledger_entry_id: number
      in_ledger_entry_id: number
    } | undefined
    if (!t) throw new Error('Transfer not found.')
    if (t.status !== 'posted') throw new Error('Transfer is already reversed.')

    const toAcct = db
      .prepare(`SELECT id, code, allow_negative FROM financial_accounts WHERE id = ?`)
      .get(t.to_account_id) as { id: number; code: string; allow_negative: number }
    ensureSufficientBalance(db, toAcct, t.amount_paisa)

    const revInId = insertLedgerEntry(db, {
      accountId: t.to_account_id,
      entryDate: now.slice(0, 10),
      direction: 'out',
      amountPaisa: t.amount_paisa,
      entryType: 'reversal',
      sourceType: 'reversal',
      sourceId: t.id,
      referenceNo: `REV-${t.transfer_no}`,
      description: `Reversal of transfer ${t.transfer_no}: ${input.reason}`,
      reversalOfEntryId: t.in_ledger_entry_id,
      actorId: user.userId,
      actorName: user.userName,
      createdAt: now
    })
    const revOutId = insertLedgerEntry(db, {
      accountId: t.from_account_id,
      entryDate: now.slice(0, 10),
      direction: 'in',
      amountPaisa: t.amount_paisa,
      entryType: 'reversal',
      sourceType: 'reversal',
      sourceId: t.id,
      referenceNo: `REV-${t.transfer_no}`,
      description: `Reversal of transfer ${t.transfer_no}: ${input.reason}`,
      reversalOfEntryId: t.out_ledger_entry_id,
      actorId: user.userId,
      actorName: user.userName,
      createdAt: now
    })

    db.prepare(
      `UPDATE financial_transfers
       SET status = 'reversed', reversal_out_entry_id = ?, reversal_in_entry_id = ?,
           reversal_reason = ?, reversed_by_id = ?, reversed_by_name = ?, reversed_at = ?
       WHERE id = ?`
    ).run(revOutId, revInId, input.reason, user.userId, user.userName, now, t.id)

    appendAuditEvent(db, {
      eventType: 'cash_bank.transfer.reversed',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'financial_transfer',
      targetId: String(t.id),
      outcome: 'success',
      details: { summary: `Reversed transfer ${t.transfer_no}: ${input.reason}` }
    })
  })
  tx.immediate()
  return listFinancialTransfers(db).find((t) => t.id === input.id)!
}

export function listExternalLinkCandidates(db: Database.Database): ExternalLinkCandidateRow[] {
  requirePermission('cash_bank.view', 'List Linkable Receipts & Factory Payments')
  const rcpts = db
    .prepare(
      `SELECT r.id, r.receipt_no, r.receipt_date, c.name AS business_name, r.payment_method, r.amount_paisa,
              l.status AS link_status, a.account_name AS linked_account_name
       FROM customer_receipts r
       JOIN customers c ON c.id = r.customer_id
       LEFT JOIN financial_external_links l ON l.link_type = 'customer_receipt' AND l.external_id = r.id
       LEFT JOIN financial_accounts a ON a.id = l.account_id
       WHERE r.status = 'posted'
       ORDER BY r.receipt_date DESC, r.id DESC LIMIT 100`
    )
    .all() as Array<{
    id: number
    receipt_no: string
    receipt_date: string
    business_name: string
    payment_method: string
    amount_paisa: number
    link_status: string | null
    linked_account_name: string | null
  }>

  const fpays = db
    .prepare(
      `SELECT p.id, p.payment_no, p.payment_date, f.name AS factory_name, p.payment_method, p.amount_paisa,
              l.status AS link_status, a.account_name AS linked_account_name
       FROM factory_payments p
       JOIN factories f ON f.id = p.factory_id
       LEFT JOIN financial_external_links l ON l.link_type = 'factory_payment' AND l.external_id = p.id
       LEFT JOIN financial_accounts a ON a.id = l.account_id
       WHERE p.status = 'posted'
       ORDER BY p.payment_date DESC, p.id DESC LIMIT 100`
    )
    .all() as Array<{
    id: number
    payment_no: string
    payment_date: string
    factory_name: string
    payment_method: string
    amount_paisa: number
    link_status: string | null
    linked_account_name: string | null
  }>

  return [
    ...rcpts.map((r) => ({
      linkType: 'customer_receipt' as const,
      externalId: r.id,
      referenceNo: r.receipt_no,
      date: r.receipt_date,
      partyName: r.business_name,
      method: r.payment_method,
      amountPaisa: r.amount_paisa,
      isLinked: r.link_status === 'posted',
      linkedAccountName: r.linked_account_name,
      linkedStatus: r.link_status
    })),
    ...fpays.map((p) => ({
      linkType: 'factory_payment' as const,
      externalId: p.id,
      referenceNo: p.payment_no,
      date: p.payment_date,
      partyName: p.factory_name,
      method: p.payment_method,
      amountPaisa: p.amount_paisa,
      isLinked: p.link_status === 'posted',
      linkedAccountName: p.linked_account_name,
      linkedStatus: p.link_status
    }))
  ]
}

export function linkExternalPaymentToAccount(
  db: Database.Database,
  rawInput: LinkExternalPaymentInput
): { ledgerEntryId: number; amountPaisa: number } {
  const user = requireOwnerRole('Link Receipt/Payment to Financial Account')
  const input = LinkExternalPaymentInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const account = db
      .prepare(`SELECT id, code, is_active, allow_negative FROM financial_accounts WHERE id = ?`)
      .get(input.accountId) as
      | { id: number; code: string; is_active: number; allow_negative: number }
      | undefined
    if (!account || account.is_active !== 1) throw new Error('Target financial account is invalid or inactive.')

    const dup = db
      .prepare(`SELECT id FROM financial_external_links WHERE link_type = ? AND external_id = ?`)
      .get(input.linkType, input.externalId)
    if (dup) {
      throw new Error(`This ${input.linkType} (#${input.externalId}) has already been posted to a financial account.`)
    }

    let amountPaisa = 0
    let entryDate = input.linkedDate ?? now.slice(0, 10)
    let refNo = ''
    let description = ''
    let direction: FinancialEntryDirection = 'in'
    let entryType: FinancialEntryType = 'customer_receipt_in'

    if (input.linkType === 'customer_receipt') {
      const r = db
        .prepare(`SELECT id, receipt_no, receipt_date, amount_paisa, status FROM customer_receipts WHERE id = ?`)
        .get(input.externalId) as
        | { id: number; receipt_no: string; receipt_date: string; amount_paisa: number; status: string }
        | undefined
      if (!r) throw new Error('Customer receipt not found.')
      if (r.status !== 'posted') {
        throw new Error(`Only posted customer receipts can be linked (current: ${r.status}).`)
      }
      amountPaisa = r.amount_paisa
      entryDate = input.linkedDate ?? r.receipt_date
      refNo = r.receipt_no
      description = `Customer receipt ${r.receipt_no}`
      direction = 'in'
      entryType = 'customer_receipt_in'
    } else {
      const p = db
        .prepare(`SELECT id, payment_no, payment_date, amount_paisa, status FROM factory_payments WHERE id = ?`)
        .get(input.externalId) as
        | { id: number; payment_no: string; payment_date: string; amount_paisa: number; status: string }
        | undefined
      if (!p) throw new Error('Factory payment not found.')
      if (p.status !== 'posted') {
        throw new Error(`Only posted factory payments can be linked (current: ${p.status}).`)
      }
      amountPaisa = p.amount_paisa
      entryDate = input.linkedDate ?? p.payment_date
      refNo = p.payment_no
      description = `Factory payment ${p.payment_no}`
      direction = 'out'
      entryType = 'factory_payment_out'
      ensureSufficientBalance(db, account, amountPaisa)
    }

    const ledgerEntryId = insertLedgerEntry(db, {
      accountId: account.id,
      entryDate,
      direction,
      amountPaisa,
      entryType,
      sourceType: input.linkType,
      sourceId: input.externalId,
      referenceNo: refNo,
      description,
      actorId: user.userId,
      actorName: user.userName,
      createdAt: now
    })

    db.prepare(
      `INSERT INTO financial_external_links
       (link_type, external_id, account_id, linked_date, amount_paisa, status, ledger_entry_id,
        created_by_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?)`
    ).run(input.linkType, input.externalId, account.id, entryDate, amountPaisa, ledgerEntryId, user.userId, user.userName, now)

    appendAuditEvent(db, {
      eventType: 'cash_bank.external.linked',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: input.linkType,
      targetId: String(input.externalId),
      outcome: 'success',
      details: { summary: `Linked ${refNo} (PKR ${(amountPaisa / 100).toFixed(2)}) to ${account.code}.` }
    })

    return { ledgerEntryId, amountPaisa }
  })

  return tx.immediate()
}

export function getAccountStatement(
  db: Database.Database,
  rawFilter: AccountStatementFilter
): AccountStatementResult {
  requirePermission('cash_bank.view', 'View Account Statement')
  const filter = AccountStatementFilterSchema.parse(rawFilter)
  const acctRow = db
    .prepare(`SELECT * FROM financial_accounts WHERE id = ?`)
    .get(filter.accountId) as Parameters<typeof mapAccountRow>[1] | undefined
  if (!acctRow) throw new Error('Financial account not found.')
  const account = mapAccountRow(db, acctRow)

  const openingBalancePaisa = filter.dateFrom
    ? getAccountBalanceBeforeDate(db, filter.accountId, filter.dateFrom)
    : 0

  const clauses: string[] = ['e.account_id = ?']
  const params: Array<string | number> = [filter.accountId]
  if (filter.dateFrom) {
    clauses.push('e.entry_date >= ?')
    params.push(filter.dateFrom)
  }
  if (filter.dateTo) {
    clauses.push('e.entry_date <= ?')
    params.push(filter.dateTo)
  }

  const rows = db
    .prepare(
      `SELECT e.*, a.code AS account_code, a.account_name,
              CASE WHEN bri.id IS NOT NULL THEN 1 ELSE 0 END AS is_reconciled
       FROM financial_ledger_entries e
       JOIN financial_accounts a ON a.id = e.account_id
       LEFT JOIN bank_reconciliation_items bri ON bri.ledger_entry_id = e.id
       WHERE ${clauses.join(' AND ')}
       ORDER BY e.entry_date ASC, e.id ASC`
    )
    .all(...params) as Array<{
    id: number
    account_id: number
    account_code: string
    account_name: string
    entry_date: string
    direction: FinancialEntryDirection
    amount_paisa: number
    entry_type: FinancialEntryType
    source_type: string
    source_id: number
    reference_no: string
    description: string
    reversal_of_entry_id: number | null
    is_reconciled: number
    created_by_name: string
    created_at: string
  }>

  let running = openingBalancePaisa
  let totalIn = 0
  let totalOut = 0
  const entries: FinancialLedgerEntryRecord[] = rows.map((r) => {
    if (r.direction === 'in') {
      running += r.amount_paisa
      totalIn += r.amount_paisa
    } else {
      running -= r.amount_paisa
      totalOut += r.amount_paisa
    }
    return {
      id: r.id,
      accountId: r.account_id,
      accountCode: r.account_code,
      accountName: r.account_name,
      entryDate: r.entry_date,
      direction: r.direction,
      amountPaisa: r.amount_paisa,
      entryType: r.entry_type,
      sourceType: r.source_type,
      sourceId: r.source_id,
      referenceNo: r.reference_no,
      description: r.description,
      reversalOfEntryId: r.reversal_of_entry_id,
      runningBalancePaisa: running,
      isReconciled: r.is_reconciled === 1,
      createdByName: r.created_by_name,
      createdAt: r.created_at
    }
  })

  return {
    account,
    dateFrom: filter.dateFrom ?? null,
    dateTo: filter.dateTo ?? null,
    openingBalancePaisa,
    totalInPaisa: totalIn,
    totalOutPaisa: totalOut,
    closingBalancePaisa: running,
    entries
  }
}

export function listUnifiedCheques(db: Database.Database): UnifiedChequeSummaryRow[] {
  requirePermission('cash_bank.view', 'List Unified Cheques')
  const received = db
    .prepare(
      `SELECT ch.id AS cheque_id, r.id AS source_id, r.receipt_no AS source_no,
              c.name AS party_name, ch.cheque_no, ch.bank_name, ch.cheque_date,
              ch.amount_paisa, ch.status,
              CASE WHEN l.status = 'posted' THEN 1 ELSE 0 END AS is_linked,
              a.account_name AS linked_account_name
       FROM customer_cheques ch
       JOIN customer_receipts r ON r.id = ch.receipt_id
       JOIN customers c ON c.id = ch.customer_id
       LEFT JOIN financial_external_links l ON l.link_type = 'customer_receipt' AND l.external_id = r.id
       LEFT JOIN financial_accounts a ON a.id = l.account_id
       ORDER BY ch.cheque_date DESC, ch.id DESC LIMIT 150`
    )
    .all() as Array<{
    cheque_id: number
    source_id: number
    source_no: string
    party_name: string
    cheque_no: string
    bank_name: string
    cheque_date: string
    amount_paisa: number
    status: string
    is_linked: number
    linked_account_name: string | null
  }>

  const issued = db
    .prepare(
      `SELECT ch.id AS cheque_id, p.id AS source_id, p.payment_no AS source_no,
              f.name AS party_name, ch.cheque_no, ch.bank_name, ch.due_date AS cheque_date,
              ch.amount_paisa, ch.status,
              CASE WHEN l.status = 'posted' THEN 1 ELSE 0 END AS is_linked,
              a.account_name AS linked_account_name
       FROM factory_cheques ch
       JOIN factory_payments p ON p.id = ch.payment_id
       JOIN factories f ON f.id = ch.factory_id
       LEFT JOIN financial_external_links l ON l.link_type = 'factory_payment' AND l.external_id = p.id
       LEFT JOIN financial_accounts a ON a.id = l.account_id
       ORDER BY ch.due_date DESC, ch.id DESC LIMIT 150`
    )
    .all() as Array<{
    cheque_id: number
    source_id: number
    source_no: string
    party_name: string
    cheque_no: string
    bank_name: string
    cheque_date: string
    amount_paisa: number
    status: string
    is_linked: number
    linked_account_name: string | null
  }>

  return [
    ...received.map((r) => ({
      direction: 'received' as const,
      chequeId: r.cheque_id,
      sourceId: r.source_id,
      sourceNo: r.source_no,
      partyName: r.party_name,
      chequeNo: r.cheque_no,
      bankName: r.bank_name,
      chequeDate: r.cheque_date,
      amountPaisa: r.amount_paisa,
      status: r.status,
      isLinkedToAccount: r.is_linked === 1,
      linkedAccountName: r.linked_account_name
    })),
    ...issued.map((r) => ({
      direction: 'issued' as const,
      chequeId: r.cheque_id,
      sourceId: r.source_id,
      sourceNo: r.source_no,
      partyName: r.party_name,
      chequeNo: r.cheque_no,
      bankName: r.bank_name,
      chequeDate: r.cheque_date,
      amountPaisa: r.amount_paisa,
      status: r.status,
      isLinkedToAccount: r.is_linked === 1,
      linkedAccountName: r.linked_account_name
    }))
  ]
}

export function listDailyCashClosings(db: Database.Database): DailyCashClosingRecord[] {
  requirePermission('cash_bank.view', 'List Daily Cash Closings')
  const rows = db
    .prepare(
      `SELECT d.*, a.code AS account_code, a.account_name
       FROM daily_cash_closings d
       JOIN financial_accounts a ON a.id = d.account_id
       ORDER BY d.closing_date DESC, d.id DESC LIMIT 100`
    )
    .all() as Array<{
    id: number
    account_id: number
    account_code: string
    account_name: string
    closing_date: string
    system_opening_paisa: number
    total_in_paisa: number
    total_out_paisa: number
    expected_closing_paisa: number
    physical_counted_paisa: number
    variance_paisa: number
    notes: string
    closed_by_name: string
    closed_at: string
  }>
  return rows.map((r) => ({
    id: r.id,
    accountId: r.account_id,
    accountCode: r.account_code,
    accountName: r.account_name,
    closingDate: r.closing_date,
    systemOpeningPaisa: r.system_opening_paisa,
    totalInPaisa: r.total_in_paisa,
    totalOutPaisa: r.total_out_paisa,
    expectedClosingPaisa: r.expected_closing_paisa,
    physicalCountedPaisa: r.physical_counted_paisa,
    variancePaisa: r.variance_paisa,
    notes: r.notes,
    closedByName: r.closed_by_name,
    closedAt: r.closed_at
  }))
}

export function performDailyCashClosing(
  db: Database.Database,
  rawInput: DailyCashClosingInput
): DailyCashClosingRecord {
  const user = requireOwnerRole('Perform Daily Cash Closing')
  const input = DailyCashClosingInputSchema.parse(rawInput)
  const physicalPaisa = toPaisa(input.physicalCountedPkr)
  if (physicalPaisa < 0) throw new Error('Physical cash count cannot be negative.')
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const account = db
      .prepare(`SELECT id, code, account_name, account_type FROM financial_accounts WHERE id = ?`)
      .get(input.accountId) as
      | { id: number; code: string; account_name: string; account_type: string }
      | undefined
    if (!account) throw new Error('Cash account not found.')
    if (account.account_type !== 'cash') {
      throw new Error('Daily cash closing applies to cash accounts only.')
    }

    const opening = getAccountBalanceBeforeDate(db, input.accountId, input.closingDate)
    const totals = db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE 0 END), 0) AS total_in,
           COALESCE(SUM(CASE WHEN direction = 'out' THEN amount_paisa ELSE 0 END), 0) AS total_out
         FROM financial_ledger_entries
         WHERE account_id = ? AND entry_date = ?`
      )
      .get(input.accountId, input.closingDate) as { total_in: number; total_out: number }

    const expected = opening + totals.total_in - totals.total_out
    const variance = physicalPaisa - expected

    const res = db
      .prepare(
        `INSERT INTO daily_cash_closings
         (account_id, closing_date, system_opening_paisa, total_in_paisa, total_out_paisa,
          expected_closing_paisa, physical_counted_paisa, variance_paisa, notes,
          closed_by_id, closed_by_name, closed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.accountId,
        input.closingDate,
        opening,
        totals.total_in,
        totals.total_out,
        expected,
        physicalPaisa,
        variance,
        input.notes,
        user.userId,
        user.userName,
        now
      )
    const id = Number(res.lastInsertRowid)

    appendAuditEvent(db, {
      eventType: 'cash_bank.daily_closing.completed',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'daily_cash_closing',
      targetId: String(id),
      outcome: 'success',
      details: { summary: `Closed ${account.code} for ${input.closingDate}. Variance: PKR ${(variance / 100).toFixed(2)}.` }
    })

    return id
  })

  const id = tx.immediate()
  return listDailyCashClosings(db).find((c) => c.id === id)!
}

export function listBankReconciliations(db: Database.Database): BankReconciliationRecord[] {
  requirePermission('cash_bank.view', 'List Bank Reconciliations')
  const rows = db
    .prepare(
      `SELECT r.*, a.code AS account_code, a.account_name
       FROM bank_reconciliations r
       JOIN financial_accounts a ON a.id = r.account_id
       ORDER BY r.statement_date DESC, r.id DESC LIMIT 100`
    )
    .all() as Array<{
    id: number
    account_id: number
    account_code: string
    account_name: string
    statement_date: string
    statement_ref: string
    statement_closing_paisa: number
    book_closing_paisa: number
    difference_paisa: number
    matched_count: number
    unmatched_count: number
    status: 'completed'
    notes: string
    created_by_name: string
    created_at: string
  }>
  return rows.map((r) => ({
    id: r.id,
    accountId: r.account_id,
    accountCode: r.account_code,
    accountName: r.account_name,
    statementDate: r.statement_date,
    statementRef: r.statement_ref,
    statementClosingPaisa: r.statement_closing_paisa,
    bookClosingPaisa: r.book_closing_paisa,
    differencePaisa: r.difference_paisa,
    matchedCount: r.matched_count,
    unmatchedCount: r.unmatched_count,
    status: r.status,
    notes: r.notes,
    createdByName: r.created_by_name,
    createdAt: r.created_at
  }))
}

export function performBankReconciliation(
  db: Database.Database,
  rawInput: CreateBankReconciliationInput
): BankReconciliationRecord {
  const user = requireOwnerRole('Perform Bank Reconciliation')
  const input = CreateBankReconciliationInputSchema.parse(rawInput)
  const statementClosingPaisa = toPaisa(input.statementClosingPkr)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const account = db
      .prepare(`SELECT id, code, account_name FROM financial_accounts WHERE id = ?`)
      .get(input.accountId) as { id: number; code: string; account_name: string } | undefined
    if (!account) throw new Error('Account not found.')

    const bookClosingPaisa = getAccountBalancePaisa(db, input.accountId, input.statementDate)
    const diff = statementClosingPaisa - bookClosingPaisa

    const uniqueMatched = [...new Set(input.matchedEntryIds)]
    for (const eid of uniqueMatched) {
      const entry = db
        .prepare(`SELECT id, account_id FROM financial_ledger_entries WHERE id = ?`)
        .get(eid) as { id: number; account_id: number } | undefined
      if (!entry || entry.account_id !== input.accountId) {
        throw new Error(`Ledger entry #${eid} does not belong to account ${account.code}.`)
      }
    }

    const totalEntriesRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM financial_ledger_entries
         WHERE account_id = ? AND entry_date <= ?`
      )
      .get(input.accountId, input.statementDate) as { cnt: number }

    const res = db
      .prepare(
        `INSERT INTO bank_reconciliations
         (account_id, statement_date, statement_ref, statement_closing_paisa, book_closing_paisa,
          difference_paisa, matched_count, unmatched_count, status, notes, created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 'completed', ?, ?, ?, ?)`
      )
      .run(
        input.accountId,
        input.statementDate,
        input.statementRef,
        statementClosingPaisa,
        bookClosingPaisa,
        diff,
        input.notes,
        user.userId,
        user.userName,
        now
      )
    const recId = Number(res.lastInsertRowid)

    const insertItem = db.prepare(
      `INSERT INTO bank_reconciliation_items (reconciliation_id, ledger_entry_id, matched_at)
       VALUES (?, ?, ?)`
    )
    for (const eid of uniqueMatched) {
      insertItem.run(recId, eid, now)
    }

    const matchedTotalRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM bank_reconciliation_items bri
         JOIN financial_ledger_entries e ON e.id = bri.ledger_entry_id
         WHERE e.account_id = ? AND e.entry_date <= ?`
      )
      .get(input.accountId, input.statementDate) as { cnt: number }

    const unmatchedCount = Math.max(0, totalEntriesRow.cnt - matchedTotalRow.cnt)
    db.prepare(
      `UPDATE bank_reconciliations SET matched_count = ?, unmatched_count = ? WHERE id = ?`
    ).run(uniqueMatched.length, unmatchedCount, recId)

    appendAuditEvent(db, {
      eventType: 'cash_bank.reconciliation.completed',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'bank_reconciliation',
      targetId: String(recId),
      outcome: 'success',
      details: { summary: `Reconciled ${account.code} ref ${input.statementRef}. Difference: PKR ${(diff / 100).toFixed(2)}.` }
    })

    return recId
  })

  const id = tx.immediate()
  return listBankReconciliations(db).find((r) => r.id === id)!
}

export function reconcileCashBank(db: Database.Database): CashBankReconciliationReport {
  requireOwnerRole('Reconcile Cash & Bank Ledger')
  const issues: string[] = []
  const accounts = listFinancialAccounts(db)

  let totalCash = 0
  let totalBank = 0
  let totalWallet = 0

  for (const a of accounts) {
    if (a.accountType === 'cash') totalCash += a.balancePaisa
    else if (a.accountType === 'bank') totalBank += a.balancePaisa
    else totalWallet += a.balancePaisa

    if (!a.allowNegative && a.balancePaisa < 0) {
      issues.push(`Account ${a.code} has prohibited negative balance: PKR ${(a.balancePaisa / 100).toFixed(2)}.`)
    }
  }

  // Verify every transfer has balanced out & in ledger entries
  const badTransfers = db
    .prepare(
      `SELECT t.id, t.transfer_no, t.amount_paisa,
              eo.amount_paisa AS out_amt, eo.direction AS out_dir,
              ei.amount_paisa AS in_amt, ei.direction AS in_dir
       FROM financial_transfers t
       JOIN financial_ledger_entries eo ON eo.id = t.out_ledger_entry_id
       JOIN financial_ledger_entries ei ON ei.id = t.in_ledger_entry_id
       WHERE eo.amount_paisa != t.amount_paisa OR ei.amount_paisa != t.amount_paisa
          OR eo.direction != 'out' OR ei.direction != 'in'`
    )
    .all() as Array<{ transfer_no: string }>
  for (const bt of badTransfers) {
    issues.push(`Transfer ${bt.transfer_no} has unbalanced ledger entries.`)
  }

  // Verify external link uniqueness & amount match
  const badLinks = db
    .prepare(
      `SELECT l.id, l.link_type, l.external_id, l.amount_paisa, e.amount_paisa AS entry_amt
       FROM financial_external_links l
       JOIN financial_ledger_entries e ON e.id = l.ledger_entry_id
       WHERE l.amount_paisa != e.amount_paisa`
    )
    .all() as Array<{ id: number; link_type: string; external_id: number }>
  for (const bl of badLinks) {
    issues.push(`External link #${bl.id} (${bl.link_type} #${bl.external_id}) amount mismatch.`)
  }

  return {
    ok: issues.length === 0,
    issues,
    totalAccounts: accounts.length,
    totalCashPaisa: totalCash,
    totalBankPaisa: totalBank,
    totalWalletPaisa: totalWallet,
    grandTotalPaisa: totalCash + totalBank + totalWallet
  }
}
