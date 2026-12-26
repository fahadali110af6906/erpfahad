import type Database from 'better-sqlite3'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { pkrInputToPaisaAllowZero, realPkrToPaisaStrict } from '../../shared/factoryLedger'
import {
  AdjustPayrollDraftLineInputSchema,
  ChangeEmployeeSalaryInputSchema,
  CreateEmployeeInputSchema,
  DEFAULT_PAYROLL_POLICY,
  GeneratePayrollDraftInputSchema,
  PayrollPolicySchema,
  RecordAttendanceInputSchema,
  RecordEmployeePaymentInputSchema,
  ReverseEmployeePaymentInputSchema,
  ReversePayrollRunInputSchema,
  SetEmployeeStatusInputSchema,
  UpdateAttendanceInputSchema,
  UpdateEmployeeInputSchema,
  UpdateStaffPayrollSettingsSchema,
  type AdjustPayrollDraftLineInput,
  type ChangeEmployeeSalaryInput,
  type CreateEmployeeInput,
  type EmployeeAttendanceRecord,
  type EmployeeLedgerBucket,
  type EmployeeLedgerEntryRecord,
  type EmployeePaymentRecord,
  type EmployeeRecord,
  type EmployeeSalaryHistoryRecord,
  type EmployeeStatementResult,
  type GeneratePayrollDraftInput,
  type MonthlyAttendanceSummary,
  type PayType,
  type PayrollPolicyDto,
  type PayrollPolicyInput,
  type PayrollRunLineRecord,
  type PayrollRunRecord,
  type RecordAttendanceInput,
  type RecordEmployeePaymentInput,
  type ReverseEmployeePaymentInput,
  type ReversePayrollRunInput,
  type SetEmployeeStatusInput,
  type StaffPayrollSettingsDto,
  type UpdateAttendanceInput,
  type UpdateEmployeeInput,
  type UpdateStaffPayrollSettingsInput
} from '../../shared/staffPayroll'
import { requireOwnerRole } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'

const MONTHLY_DIVISOR = 30

function periodBounds(year: number, month: number): { start: string; end: string } {
  const mm = String(month).padStart(2, '0')
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`
  }
}

function nextEmployeeCode(db: Database.Database): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM employees`)
    .get() as { max_id: number }
  return `EMP-${String(row.max_id + 1).padStart(4, '0')}`
}

function nextPaymentNo(db: Database.Database, kind: 'salary' | 'advance'): string {
  const prefix = kind === 'salary' ? 'SPAY' : 'SADV'
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM employee_payments WHERE payment_kind = ?`)
    .get(kind) as { cnt: number }
  let seq = row.cnt + 1
  while (
    db.prepare(`SELECT 1 FROM employee_payments WHERE payment_no = ?`).get(`${prefix}-${String(seq).padStart(6, '0')}`)
  ) {
    seq += 1
  }
  return `${prefix}-${String(seq).padStart(6, '0')}`
}

function nextRunNo(db: Database.Database, year: number, month: number): string {
  const ym = `${year}${String(month).padStart(2, '0')}`
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM payroll_runs WHERE period_year = ? AND period_month = ?`)
    .get(year, month) as { cnt: number }
  return `PRUN-${ym}-${String(row.cnt + 1).padStart(2, '0')}`
}

export function getEmployeeBalances(
  db: Database.Database,
  employeeId: number
): { salaryPayableBalancePaisa: number; advanceReceivableBalancePaisa: number } {
  const sal = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_paisa ELSE -amount_paisa END), 0) AS bal
       FROM employee_ledger_entries
       WHERE employee_id = ? AND bucket = 'salary_payable'`
    )
    .get(employeeId) as { bal: number }
  const adv = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_paisa ELSE -amount_paisa END), 0) AS bal
       FROM employee_ledger_entries
       WHERE employee_id = ? AND bucket = 'advance_receivable'`
    )
    .get(employeeId) as { bal: number }
  return {
    salaryPayableBalancePaisa: sal.bal,
    advanceReceivableBalancePaisa: adv.bal
  }
}

function getFinancialAccountBalancePaisa(db: Database.Database, accountId: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) AS bal
       FROM financial_ledger_entries WHERE account_id = ?`
    )
    .get(accountId) as { bal: number }
  return row.bal
}

function insertEmployeeLedgerEntry(
  db: Database.Database,
  params: {
    idempotencyKey: string
    employeeId: number
    entryDate: string
    bucket: EmployeeLedgerBucket
    entryType:
      | 'payroll_accrual'
      | 'advance_disbursed'
      | 'advance_recovery'
      | 'bonus'
      | 'deduction'
      | 'salary_payment'
      | 'reversal'
    direction: 'debit' | 'credit'
    amountPaisa: number
    description: string
    sourceType: string
    sourceId: number
    sourceRef: string
    reversalOfEntryId?: number | null
    actorId: string
    actorName: string
    createdAt: string
  }
): number {
  const res = db
    .prepare(
      `INSERT INTO employee_ledger_entries (
         idempotency_key, employee_id, entry_date, bucket, entry_type, direction,
         amount_paisa, description, source_type, source_id, source_ref,
         reversal_of_entry_id, created_by_id, created_by_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.idempotencyKey,
      params.employeeId,
      params.entryDate,
      params.bucket,
      params.entryType,
      params.direction,
      params.amountPaisa,
      params.description,
      params.sourceType,
      params.sourceId,
      params.sourceRef,
      params.reversalOfEntryId ?? null,
      params.actorId,
      params.actorName,
      params.createdAt
    )
  return Number(res.lastInsertRowid)
}

// =========================================================
// Settings (Monthly Divisor Fixed 30; Half-Day Configurable)
// =========================================================

export function getStaffPayrollSettings(db: Database.Database): StaffPayrollSettingsDto {
  requireOwnerRole('View Staff & Payroll Settings')
  const row = db
    .prepare(`SELECT * FROM staff_payroll_settings WHERE id = 1`)
    .get() as Record<string, unknown> | undefined
  return {
    monthlySalaryDivisor: 30,
    halfDayDeductionPct:
      row && row.half_day_deduction_pct !== null && row.half_day_deduction_pct !== undefined
        ? Number(row.half_day_deduction_pct)
        : null,
    updatedByName: row?.updated_by_name ? String(row.updated_by_name) : null,
    updatedAt: row?.updated_at ? String(row.updated_at) : null
  }
}

export function updateStaffPayrollSettings(
  db: Database.Database,
  rawInput: UpdateStaffPayrollSettingsInput
): StaffPayrollSettingsDto {
  const actor = requireOwnerRole('Update Staff & Payroll Settings')
  const input = UpdateStaffPayrollSettingsSchema.parse(rawInput)
  const now = new Date().toISOString()

  db.prepare(
    `UPDATE staff_payroll_settings
     SET half_day_deduction_pct = ?, updated_by_id = ?, updated_by_name = ?, updated_at = ?
     WHERE id = 1`
  ).run(input.halfDayDeductionPct, actor.userId, actor.userName, now)

  appendAuditEvent(db, {
    actorUserId: actor.userId,
    actorUsername: actor.userName,
    actorRole: actor.userRole,
    eventType: 'staff.settings.updated',
    targetType: 'staff_payroll_settings',
    targetId: '1',
    outcome: 'success',
    details: { halfDayDeductionPct: input.halfDayDeductionPct, monthlySalaryDivisor: 30 }
  })

  return getStaffPayrollSettings(db)
}

const PAYROLL_POLICY_FILENAME = 'payroll-policy.json'

function getPayrollPolicyPath(dataDir: string): string {
  return join(dataDir, PAYROLL_POLICY_FILENAME)
}

export function getPayrollPolicy(dataDir: string): PayrollPolicyDto {
  requireOwnerRole('View Payroll Policy')
  const path = getPayrollPolicyPath(dataDir)
  if (!existsSync(path)) return { ...DEFAULT_PAYROLL_POLICY }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>
    const parsed = PayrollPolicySchema.safeParse(raw)
    if (!parsed.success) return { ...DEFAULT_PAYROLL_POLICY }
    return {
      ...parsed.data,
      updatedByName: typeof raw.updatedByName === 'string' ? raw.updatedByName : null,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    }
  } catch {
    return { ...DEFAULT_PAYROLL_POLICY }
  }
}

export function savePayrollPolicy(
  dataDir: string,
  db: Database.Database,
  rawInput: PayrollPolicyInput
): PayrollPolicyDto {
  const actor = requireOwnerRole('Update Payroll Policy')
  const parsed = PayrollPolicySchema.parse(rawInput)
  const now = new Date().toISOString()
  const dto: PayrollPolicyDto = {
    ...parsed,
    updatedByName: actor.userName,
    updatedAt: now
  }
  const target = getPayrollPolicyPath(dataDir)
  const dir = dirname(target)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tmp = `${target}.tmp-${Date.now()}`
  writeFileSync(tmp, JSON.stringify(dto, null, 2), 'utf-8')
  renameSync(tmp, target)

  appendAuditEvent(db, {
    actorUserId: actor.userId,
    actorUsername: actor.userName,
    actorRole: actor.userRole,
    eventType: 'staff.policy.updated',
    targetType: 'payroll_policy',
    targetId: 'global',
    outcome: 'success',
    details: {
      weeklyOffDay: dto.weeklyOffDay,
      weeklyOffPaid: dto.weeklyOffPaid,
      incompleteWeekPolicy: dto.incompleteWeekPolicy,
      standardWorkHoursPerDay: dto.standardWorkHoursPerDay,
      overtimeMultiplier: dto.overtimeMultiplier
    }
  })

  return dto
}

// =========================================================
// Employees & Immutable Salary History
// =========================================================

function mapEmployee(db: Database.Database, r: Record<string, unknown>): EmployeeRecord {
  const id = Number(r.id)
  const bal = getEmployeeBalances(db, id)
  return {
    id,
    employeeCode: String(r.employee_code),
    fullName: String(r.full_name),
    cnic: String(r.cnic ?? ''),
    phone: String(r.phone ?? ''),
    address: String(r.address ?? ''),
    designation: String(r.designation),
    department: r.department as EmployeeRecord['department'],
    joiningDate: String(r.joining_date),
    leavingDate: r.leaving_date ? String(r.leaving_date) : null,
    status: r.status as EmployeeRecord['status'],
    payType: r.pay_type as PayType,
    baseSalaryPaisa: Number(r.base_salary_paisa),
    linkedUserId: r.linked_user_id ? String(r.linked_user_id) : null,
    notes: String(r.notes ?? ''),
    salaryPayableBalancePaisa: bal.salaryPayableBalancePaisa,
    advanceReceivableBalancePaisa: bal.advanceReceivableBalancePaisa,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  }
}

export function listEmployees(db: Database.Database): EmployeeRecord[] {
  requireOwnerRole('List Employees')
  const rows = db
    .prepare(`SELECT * FROM employees ORDER BY status ASC, employee_code ASC`)
    .all() as Array<Record<string, unknown>>
  return rows.map((r) => mapEmployee(db, r))
}

export function createEmployee(
  db: Database.Database,
  rawInput: CreateEmployeeInput
): EmployeeRecord {
  const actor = requireOwnerRole('Create Employee')
  const input = CreateEmployeeInputSchema.parse(rawInput)
  const baseSalaryPaisa = pkrInputToPaisaAllowZero(input.baseSalaryPkr, 'base salary')

  let empId = 0
  const tx = db.transaction(() => {
    if (input.linkedUserId) {
      const user = db.prepare(`SELECT id FROM users WHERE id = ?`).get(input.linkedUserId)
      if (!user) throw new Error('Linked ERP login user does not exist.')
    }
    const code = nextEmployeeCode(db)
    const now = new Date().toISOString()
    const res = db
      .prepare(
        `INSERT INTO employees (
           employee_code, full_name, cnic, phone, address, designation, department,
           joining_date, leaving_date, status, pay_type, base_salary_paisa,
           linked_user_id, notes, created_by_id, created_by_name, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'active', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        input.fullName,
        input.cnic,
        input.phone,
        input.address,
        input.designation,
        input.department,
        input.joiningDate,
        input.payType,
        baseSalaryPaisa,
        input.linkedUserId ?? null,
        input.notes,
        actor.userId,
        actor.userName,
        now,
        now
      )
    empId = Number(res.lastInsertRowid)

    // Record initial immutable salary history entry
    db.prepare(
      `INSERT INTO employee_salary_history (
         employee_id, effective_date, pay_type, base_salary_paisa, reason,
         approved_by_id, approved_by_name, created_at
       ) VALUES (?, ?, ?, ?, 'Initial salary on joining', ?, ?, ?)`
    ).run(empId, input.joiningDate, input.payType, baseSalaryPaisa, actor.userId, actor.userName, now)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'staff.employee.created',
      targetType: 'employee',
      targetId: String(empId),
      outcome: 'success',
      details: { employeeCode: code, designation: input.designation, payType: input.payType }
    })
  })
  tx.immediate()

  const row = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(empId) as Record<string, unknown>
  return mapEmployee(db, row)
}

export function updateEmployee(
  db: Database.Database,
  rawInput: UpdateEmployeeInput
): EmployeeRecord {
  const actor = requireOwnerRole('Update Employee')
  const input = UpdateEmployeeInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const existing = db.prepare(`SELECT id FROM employees WHERE id = ?`).get(input.id)
    if (!existing) throw new Error(`Employee #${input.id} not found.`)
    if (input.linkedUserId) {
      const user = db.prepare(`SELECT id FROM users WHERE id = ?`).get(input.linkedUserId)
      if (!user) throw new Error('Linked ERP login user does not exist.')
    }
    db.prepare(
      `UPDATE employees
       SET full_name = ?, cnic = ?, phone = ?, address = ?, designation = ?,
           department = ?, linked_user_id = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.fullName,
      input.cnic,
      input.phone,
      input.address,
      input.designation,
      input.department,
      input.linkedUserId ?? null,
      input.notes,
      now,
      input.id
    )
    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'staff.employee.updated',
      targetType: 'employee',
      targetId: String(input.id),
      outcome: 'success',
      details: { fullName: input.fullName, designation: input.designation }
    })
  })
  tx.immediate()

  const row = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(input.id) as Record<string, unknown>
  return mapEmployee(db, row)
}

export function setEmployeeStatus(
  db: Database.Database,
  rawInput: SetEmployeeStatusInput
): EmployeeRecord {
  const actor = requireOwnerRole('Change Employee Status')
  const input = SetEmployeeStatusInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const existing = db.prepare(`SELECT id, status FROM employees WHERE id = ?`).get(input.id) as
      | { id: number; status: string }
      | undefined
    if (!existing) throw new Error(`Employee #${input.id} not found.`)
    const leavingDate =
      input.status === 'active' ? null : (input.leavingDate ?? now.slice(0, 10))
    db.prepare(
      `UPDATE employees SET status = ?, leaving_date = ?, updated_at = ? WHERE id = ?`
    ).run(input.status, leavingDate, now, input.id)
    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'staff.employee.status_changed',
      targetType: 'employee',
      targetId: String(input.id),
      outcome: 'success',
      details: { fromStatus: existing.status, toStatus: input.status, reason: input.reason }
    })
  })
  tx.immediate()

  const row = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(input.id) as Record<string, unknown>
  return mapEmployee(db, row)
}

export function changeEmployeeSalary(
  db: Database.Database,
  rawInput: ChangeEmployeeSalaryInput
): EmployeeSalaryHistoryRecord {
  const actor = requireOwnerRole('Change Employee Salary')
  const input = ChangeEmployeeSalaryInputSchema.parse(rawInput)
  const baseSalaryPaisa = pkrInputToPaisaAllowZero(input.baseSalaryPkr, 'base salary')
  const now = new Date().toISOString()

  let histId = 0
  const tx = db.transaction(() => {
    const emp = db.prepare(`SELECT id FROM employees WHERE id = ?`).get(input.employeeId)
    if (!emp) throw new Error(`Employee #${input.employeeId} not found.`)

    const res = db
      .prepare(
        `INSERT INTO employee_salary_history (
           employee_id, effective_date, pay_type, base_salary_paisa, reason,
           approved_by_id, approved_by_name, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.employeeId,
        input.effectiveDate,
        input.payType,
        baseSalaryPaisa,
        input.reason,
        actor.userId,
        actor.userName,
        now
      )
    histId = Number(res.lastInsertRowid)

    // Update current snapshot on employees if this is the latest effective date
    const latest = db
      .prepare(
        `SELECT pay_type, base_salary_paisa FROM employee_salary_history
         WHERE employee_id = ? ORDER BY effective_date DESC, id DESC LIMIT 1`
      )
      .get(input.employeeId) as { pay_type: string; base_salary_paisa: number }
    db.prepare(
      `UPDATE employees SET pay_type = ?, base_salary_paisa = ?, updated_at = ? WHERE id = ?`
    ).run(latest.pay_type, latest.base_salary_paisa, now, input.employeeId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'staff.salary.changed',
      targetType: 'employee',
      targetId: String(input.employeeId),
      outcome: 'success',
      details: { effectiveDate: input.effectiveDate, payType: input.payType, baseSalaryPaisa, reason: input.reason }
    })
  })
  tx.immediate()

  const r = db
    .prepare(`SELECT * FROM employee_salary_history WHERE id = ?`)
    .get(histId) as Record<string, unknown>
  return {
    id: Number(r.id),
    employeeId: Number(r.employee_id),
    effectiveDate: String(r.effective_date),
    payType: r.pay_type as PayType,
    baseSalaryPaisa: Number(r.base_salary_paisa),
    reason: String(r.reason),
    approvedByName: String(r.approved_by_name),
    createdAt: String(r.created_at)
  }
}

export function listEmployeeSalaryHistory(
  db: Database.Database,
  employeeId: number
): EmployeeSalaryHistoryRecord[] {
  requireOwnerRole('View Employee Salary History')
  const rows = db
    .prepare(
      `SELECT * FROM employee_salary_history WHERE employee_id = ? ORDER BY effective_date DESC, id DESC`
    )
    .all(employeeId) as Array<Record<string, unknown>>
  return rows.map((r) => ({
    id: Number(r.id),
    employeeId: Number(r.employee_id),
    effectiveDate: String(r.effective_date),
    payType: r.pay_type as PayType,
    baseSalaryPaisa: Number(r.base_salary_paisa),
    reason: String(r.reason),
    approvedByName: String(r.approved_by_name),
    createdAt: String(r.created_at)
  }))
}

function getEffectiveSalaryForDate(
  db: Database.Database,
  employeeId: number,
  asOfDate: string
): { payType: PayType; baseSalaryPaisa: number } {
  const row = db
    .prepare(
      `SELECT pay_type, base_salary_paisa FROM employee_salary_history
       WHERE employee_id = ? AND effective_date <= ?
       ORDER BY effective_date DESC, id DESC LIMIT 1`
    )
    .get(employeeId, asOfDate) as { pay_type: PayType; base_salary_paisa: number } | undefined
  if (row) return { payType: row.pay_type, baseSalaryPaisa: row.base_salary_paisa }
  const emp = db
    .prepare(`SELECT pay_type, base_salary_paisa FROM employees WHERE id = ?`)
    .get(employeeId) as { pay_type: PayType; base_salary_paisa: number }
  return { payType: emp.pay_type, baseSalaryPaisa: emp.base_salary_paisa }
}

// =========================================================
// Attendance (STRICTLY Owner-Only)
// =========================================================

export function recordAttendance(
  db: Database.Database,
  rawInput: RecordAttendanceInput
): EmployeeAttendanceRecord {
  const actor = requireOwnerRole('Record Employee Attendance')
  const input = RecordAttendanceInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  let attId = 0
  const tx = db.transaction(() => {
    const emp = db.prepare(`SELECT id FROM employees WHERE id = ?`).get(input.employeeId)
    if (!emp) throw new Error(`Employee #${input.employeeId} not found.`)

    // Prevent silently altering attendance inside an already approved payroll period
    const [yr, mo] = input.attendanceDate.split('-').map(Number)
    const approvedRun = db
      .prepare(
        `SELECT r.run_no FROM payroll_runs r
         JOIN payroll_run_lines l ON l.payroll_run_id = r.id
         WHERE r.period_year = ? AND r.period_month = ? AND r.status = 'approved' AND l.employee_id = ?`
      )
      .get(yr, mo, input.employeeId) as { run_no: string } | undefined
    if (approvedRun) {
      throw new Error(
        `Attendance for ${input.attendanceDate} is locked by approved payroll run ${approvedRun.run_no}. Reverse the payroll run first.`
      )
    }

    const res = db
      .prepare(
        `INSERT INTO employee_attendance (
           employee_id, attendance_date, status, late_minutes, overtime_minutes,
           notes, recorded_by_id, recorded_by_name, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.employeeId,
        input.attendanceDate,
        input.status,
        input.lateMinutes,
        input.overtimeMinutes,
        input.notes,
        actor.userId,
        actor.userName,
        now,
        now
      )
    attId = Number(res.lastInsertRowid)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'attendance.recorded',
      targetType: 'employee_attendance',
      targetId: String(attId),
      outcome: 'success',
      details: {
        employeeId: input.employeeId,
        attendanceDate: input.attendanceDate,
        status: input.status
      }
    })
  })
  tx.immediate()

  const r = db.prepare(`SELECT * FROM employee_attendance WHERE id = ?`).get(attId) as Record<string, unknown>
  return {
    id: Number(r.id),
    employeeId: Number(r.employee_id),
    attendanceDate: String(r.attendance_date),
    status: r.status as EmployeeAttendanceRecord['status'],
    lateMinutes: Number(r.late_minutes),
    overtimeMinutes: Number(r.overtime_minutes),
    notes: String(r.notes ?? ''),
    recordedByName: String(r.recorded_by_name),
    updatedAt: String(r.updated_at)
  }
}

export function updateAttendance(
  db: Database.Database,
  rawInput: UpdateAttendanceInput
): EmployeeAttendanceRecord {
  const actor = requireOwnerRole('Correct Employee Attendance')
  const input = UpdateAttendanceInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  let empId = 0
  let attDate = ''
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM employee_attendance WHERE id = ?`)
      .get(input.id) as Record<string, unknown> | undefined
    if (!existing) throw new Error(`Attendance record #${input.id} not found.`)

    empId = Number(existing.employee_id)
    attDate = String(existing.attendance_date)

    const [yr, mo] = attDate.split('-').map(Number)
    const approvedRun = db
      .prepare(
        `SELECT r.run_no FROM payroll_runs r
         JOIN payroll_run_lines l ON l.payroll_run_id = r.id
         WHERE r.period_year = ? AND r.period_month = ? AND r.status = 'approved' AND l.employee_id = ?`
      )
      .get(yr, mo, empId) as { run_no: string } | undefined
    if (approvedRun) {
      throw new Error(
        `Attendance for ${attDate} is locked by approved payroll run ${approvedRun.run_no}. Reverse the payroll run first.`
      )
    }

    db.prepare(
      `UPDATE employee_attendance
       SET status = ?, late_minutes = ?, overtime_minutes = ?, notes = ?,
           recorded_by_id = ?, recorded_by_name = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.status,
      input.lateMinutes,
      input.overtimeMinutes,
      input.notes,
      actor.userId,
      actor.userName,
      now,
      input.id
    )

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'attendance.corrected',
      targetType: 'employee_attendance',
      targetId: String(input.id),
      outcome: 'success',
      details: {
        employeeId: empId,
        attendanceDate: attDate,
        reason: input.reason,
        previous: {
          status: String(existing.status),
          lateMinutes: Number(existing.late_minutes),
          overtimeMinutes: Number(existing.overtime_minutes),
          notes: String(existing.notes ?? '')
        },
        updated: {
          status: input.status,
          lateMinutes: input.lateMinutes,
          overtimeMinutes: input.overtimeMinutes,
          notes: input.notes
        }
      }
    })
  })
  tx.immediate()

  const r = db
    .prepare(`SELECT * FROM employee_attendance WHERE id = ?`)
    .get(input.id) as Record<string, unknown>
  return {
    id: Number(r.id),
    employeeId: Number(r.employee_id),
    attendanceDate: String(r.attendance_date),
    status: r.status as EmployeeAttendanceRecord['status'],
    lateMinutes: Number(r.late_minutes),
    overtimeMinutes: Number(r.overtime_minutes),
    notes: String(r.notes ?? ''),
    recordedByName: String(r.recorded_by_name),
    updatedAt: String(r.updated_at)
  }
}

export function listAttendanceByDate(
  db: Database.Database,
  date: string
): EmployeeAttendanceRecord[] {
  requireOwnerRole('View Employee Attendance')
  const rows = db
    .prepare(`SELECT * FROM employee_attendance WHERE attendance_date = ? ORDER BY employee_id ASC`)
    .all(date) as Array<Record<string, unknown>>
  return rows.map((r) => ({
    id: Number(r.id),
    employeeId: Number(r.employee_id),
    attendanceDate: String(r.attendance_date),
    status: r.status as EmployeeAttendanceRecord['status'],
    lateMinutes: Number(r.late_minutes),
    overtimeMinutes: Number(r.overtime_minutes),
    notes: String(r.notes ?? ''),
    recordedByName: String(r.recorded_by_name),
    updatedAt: String(r.updated_at)
  }))
}

export function getMonthlyAttendanceSummary(
  db: Database.Database,
  year: number,
  month: number
): MonthlyAttendanceSummary[] {
  requireOwnerRole('View Monthly Attendance Summary')
  const { start, end } = periodBounds(year, month)
  const emps = db
    .prepare(`SELECT id, employee_code, full_name FROM employees ORDER BY employee_code ASC`)
    .all() as Array<{ id: number; employee_code: string; full_name: string }>

  const stmt = db.prepare(
    `SELECT
       SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) AS present_days,
       SUM(CASE WHEN status = 'half_day' THEN 1 ELSE 0 END) AS half_days,
       SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) AS absent_days,
       SUM(CASE WHEN status = 'paid_leave' THEN 1 ELSE 0 END) AS paid_leave_days,
       SUM(CASE WHEN status = 'unpaid_leave' THEN 1 ELSE 0 END) AS unpaid_leave_days,
       COALESCE(SUM(late_minutes), 0) AS late_minutes,
       COALESCE(SUM(overtime_minutes), 0) AS overtime_minutes,
       COUNT(*) AS recorded_days
     FROM employee_attendance
     WHERE employee_id = ? AND attendance_date >= ? AND attendance_date <= ?`
  )

  return emps.map((e) => {
    const s = stmt.get(e.id, start, end) as Record<string, number | null>
    return {
      employeeId: e.id,
      employeeCode: e.employee_code,
      fullName: e.full_name,
      periodYear: year,
      periodMonth: month,
      presentDays: Number(s.present_days ?? 0),
      halfDays: Number(s.half_days ?? 0),
      absentDays: Number(s.absent_days ?? 0),
      paidLeaveDays: Number(s.paid_leave_days ?? 0),
      unpaidLeaveDays: Number(s.unpaid_leave_days ?? 0),
      lateMinutes: Number(s.late_minutes ?? 0),
      overtimeMinutes: Number(s.overtime_minutes ?? 0),
      recordedDays: Number(s.recorded_days ?? 0)
    }
  })
}

// =========================================================
// Payroll Runs: Draft → Approve → Reverse → Replacement
// =========================================================

function computeDailyRatePaisa(payType: PayType, baseSalaryPaisa: number): number {
  if (payType === 'monthly') return Math.round(baseSalaryPaisa / MONTHLY_DIVISOR)
  if (payType === 'weekly') return Math.round(baseSalaryPaisa / 7)
  return baseSalaryPaisa
}

function computeMonthlyProratedBasePaisa(
  db: Database.Database,
  employeeId: number,
  periodYear: number,
  periodMonth: number,
  fallbackBasePaisa: number
): number {
  const { start, end } = periodBounds(periodYear, periodMonth)
  const changesInMonth = db
    .prepare(
      `SELECT effective_date, pay_type, base_salary_paisa
       FROM employee_salary_history
       WHERE employee_id = ? AND effective_date > ? AND effective_date <= ?
       ORDER BY effective_date ASC, id ASC`
    )
    .all(employeeId, start, end) as Array<{
    effective_date: string
    pay_type: PayType
    base_salary_paisa: number
  }>

  if (changesInMonth.length === 0) return fallbackBasePaisa

  // Build effective segments across the fixed 30-day payroll month
  // Example: change on 16th => days 1..15 (15 days) at old rate, days 16..30 (15 days) at new rate
  const startSal = getEffectiveSalaryForDate(db, employeeId, start)
  const segments: Array<{ startDay: number; ratePaisa: number }> = [
    { startDay: 1, ratePaisa: startSal.baseSalaryPaisa }
  ]
  for (const c of changesInMonth) {
    if (c.pay_type !== 'monthly') continue
    const day = Number(c.effective_date.slice(8, 10))
    if (day >= 2 && day <= MONTHLY_DIVISOR) {
      segments.push({ startDay: day, ratePaisa: c.base_salary_paisa })
    }
  }
  if (segments.length === 1) return fallbackBasePaisa

  let total = 0
  for (let i = 0; i < segments.length; i++) {
    const segStart = segments[i].startDay
    const segEnd = i + 1 < segments.length ? segments[i + 1].startDay - 1 : MONTHLY_DIVISOR
    const days = Math.max(0, segEnd - segStart + 1)
    total += Math.round((segments[i].ratePaisa * days) / MONTHLY_DIVISOR)
  }
  return total
}

function recalcRunTotals(db: Database.Database, runId: number): void {
  const s = db
    .prepare(
      `SELECT
         COALESCE(SUM(earned_salary_paisa), 0) AS gross,
         COALESCE(SUM(overtime_paisa), 0) AS ot,
         COALESCE(SUM(bonus_paisa), 0) AS bonus,
         COALESCE(SUM(deduction_paisa + half_day_deduction_paisa), 0) AS ded,
         COALESCE(SUM(advance_recovery_paisa), 0) AS adv_rec,
         COALESCE(SUM(net_payable_paisa), 0) AS net
       FROM payroll_run_lines WHERE payroll_run_id = ?`
    )
    .get(runId) as Record<string, number>
  db.prepare(
    `UPDATE payroll_runs
     SET total_gross_paisa = ?, total_overtime_paisa = ?, total_bonus_paisa = ?,
         total_deduction_paisa = ?, total_advance_recovery_paisa = ?, total_net_payable_paisa = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(s.gross, s.ot, s.bonus, s.ded, s.adv_rec, s.net, new Date().toISOString(), runId)
}

function mapPayrollRun(db: Database.Database, runId: number): PayrollRunRecord {
  const r = db
    .prepare(`SELECT * FROM payroll_runs WHERE id = ?`)
    .get(runId) as Record<string, unknown> | undefined
  if (!r) throw new Error(`Payroll run #${runId} not found.`)

  const lineRows = db
    .prepare(
      `SELECT l.*, e.employee_code, e.full_name
       FROM payroll_run_lines l
       JOIN employees e ON e.id = l.employee_id
       WHERE l.payroll_run_id = ?
       ORDER BY e.employee_code ASC`
    )
    .all(runId) as Array<Record<string, unknown>>

  const lines: PayrollRunLineRecord[] = lineRows.map((l) => ({
    id: Number(l.id),
    payrollRunId: Number(l.payroll_run_id),
    employeeId: Number(l.employee_id),
    employeeCode: String(l.employee_code),
    fullName: String(l.full_name),
    presentDays: Number(l.present_days),
    halfDays: Number(l.half_days),
    absentDays: Number(l.absent_days),
    paidLeaveDays: Number(l.paid_leave_days),
    unpaidLeaveDays: Number(l.unpaid_leave_days),
    lateMinutes: Number(l.late_minutes),
    overtimeMinutes: Number(l.overtime_minutes),
    payType: l.pay_type as PayType,
    baseSalaryPaisa: Number(l.base_salary_paisa),
    earnedSalaryPaisa: Number(l.earned_salary_paisa),
    halfDayDeductionPaisa: Number(l.half_day_deduction_paisa),
    overtimePaisa: Number(l.overtime_paisa),
    bonusPaisa: Number(l.bonus_paisa),
    deductionPaisa: Number(l.deduction_paisa),
    advanceRecoveryPaisa: Number(l.advance_recovery_paisa),
    netPayablePaisa: Number(l.net_payable_paisa),
    accrualLedgerEntryId: l.accrual_ledger_entry_id ? Number(l.accrual_ledger_entry_id) : null,
    recoverySalaryLedgerEntryId: l.recovery_salary_ledger_entry_id
      ? Number(l.recovery_salary_ledger_entry_id)
      : null,
    recoveryAdvanceLedgerEntryId: l.recovery_advance_ledger_entry_id
      ? Number(l.recovery_advance_ledger_entry_id)
      : null,
    notes: String(l.notes ?? '')
  }))

  return {
    id: Number(r.id),
    runNo: String(r.run_no),
    periodYear: Number(r.period_year),
    periodMonth: Number(r.period_month),
    periodStart: String(r.period_start),
    periodEnd: String(r.period_end),
    status: r.status as PayrollRunRecord['status'],
    replacesRunId: r.replaces_run_id ? Number(r.replaces_run_id) : null,
    halfDayDeductionPctSnapshot:
      r.half_day_deduction_pct_snapshot !== null && r.half_day_deduction_pct_snapshot !== undefined
        ? Number(r.half_day_deduction_pct_snapshot)
        : null,
    totalGrossPaisa: Number(r.total_gross_paisa),
    totalOvertimePaisa: Number(r.total_overtime_paisa),
    totalBonusPaisa: Number(r.total_bonus_paisa),
    totalDeductionPaisa: Number(r.total_deduction_paisa),
    totalAdvanceRecoveryPaisa: Number(r.total_advance_recovery_paisa),
    totalNetPayablePaisa: Number(r.total_net_payable_paisa),
    approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    reversedByName: r.reversed_by_name ? String(r.reversed_by_name) : null,
    reversedAt: r.reversed_at ? String(r.reversed_at) : null,
    reversalReason: r.reversal_reason ? String(r.reversal_reason) : null,
    notes: String(r.notes ?? ''),
    createdByName: String(r.created_by_name),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    lines
  }
}

export function listPayrollRuns(db: Database.Database): PayrollRunRecord[] {
  requireOwnerRole('List Payroll Runs')
  const ids = db
    .prepare(`SELECT id FROM payroll_runs ORDER BY period_year DESC, period_month DESC, id DESC`)
    .all() as Array<{ id: number }>
  return ids.map((r) => mapPayrollRun(db, r.id))
}

export function generatePayrollDraft(
  db: Database.Database,
  rawInput: GeneratePayrollDraftInput,
  payrollPolicy?: PayrollPolicyDto
): PayrollRunRecord {
  const actor = requireOwnerRole('Generate Payroll Draft')
  const input = GeneratePayrollDraftInputSchema.parse(rawInput)
  const { start, end } = periodBounds(input.periodYear, input.periodMonth)
  const now = new Date().toISOString()

  let runId = 0
  const tx = db.transaction(() => {
    // Check replacement link validity
    if (input.replacesRunId) {
      const prev = db
        .prepare(`SELECT id, status, period_year, period_month FROM payroll_runs WHERE id = ?`)
        .get(input.replacesRunId) as
        | { id: number; status: string; period_year: number; period_month: number }
        | undefined
      if (!prev) throw new Error(`Replaced payroll run #${input.replacesRunId} not found.`)
      if (prev.status !== 'reversed') {
        throw new Error('Replacement payroll run can only reference a fully reversed run.')
      }
      if (prev.period_year !== input.periodYear || prev.period_month !== input.periodMonth) {
        throw new Error('Replacement run must match the reversed run period.')
      }
    }

    const settings = db
      .prepare(`SELECT half_day_deduction_pct FROM staff_payroll_settings WHERE id = 1`)
      .get() as { half_day_deduction_pct: number | null }
    const halfDayPct = settings?.half_day_deduction_pct ?? null

    const runNo = nextRunNo(db, input.periodYear, input.periodMonth)
    const runRes = db
      .prepare(
        `INSERT INTO payroll_runs (
           run_no, period_year, period_month, period_start, period_end, status,
           replaces_run_id, half_day_deduction_pct_snapshot, notes,
           created_by_id, created_by_name, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        runNo,
        input.periodYear,
        input.periodMonth,
        start,
        end,
        input.replacesRunId ?? null,
        halfDayPct,
        input.notes,
        actor.userId,
        actor.userName,
        now,
        now
      )
    runId = Number(runRes.lastInsertRowid)

    const employees = db
      .prepare(
        `SELECT id, joining_date FROM employees
         WHERE status = 'active' AND joining_date <= ?
         ORDER BY employee_code ASC`
      )
      .all(end) as Array<{ id: number; joining_date: string }>

    const attStmt = db.prepare(
      `SELECT
         SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) AS present_days,
         SUM(CASE WHEN status = 'half_day' THEN 1 ELSE 0 END) AS half_days,
         SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) AS absent_days,
         SUM(CASE WHEN status = 'paid_leave' THEN 1 ELSE 0 END) AS paid_leave_days,
         SUM(CASE WHEN status = 'unpaid_leave' THEN 1 ELSE 0 END) AS unpaid_leave_days,
         COALESCE(SUM(late_minutes), 0) AS late_minutes,
         COALESCE(SUM(overtime_minutes), 0) AS overtime_minutes
       FROM employee_attendance
       WHERE employee_id = ? AND attendance_date >= ? AND attendance_date <= ?`
    )
    const attDatesStmt = db.prepare(
      `SELECT attendance_date, status
       FROM employee_attendance
       WHERE employee_id = ? AND attendance_date >= ? AND attendance_date <= ?
       ORDER BY attendance_date ASC`
    )
    const insLine = db.prepare(
      `INSERT INTO payroll_run_lines (
         payroll_run_id, employee_id, present_days, half_days, absent_days,
         paid_leave_days, unpaid_leave_days, late_minutes, overtime_minutes,
         pay_type, base_salary_paisa, earned_salary_paisa, half_day_deduction_paisa,
         overtime_paisa, bonus_paisa, deduction_paisa, advance_recovery_paisa,
         net_payable_paisa, notes
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, '')`
    )

    for (const emp of employees) {
      const sal = getEffectiveSalaryForDate(db, emp.id, end)
      const att = attStmt.get(emp.id, start, end) as Record<string, number | null>
      const presentDays = Number(att.present_days ?? 0)
      const halfDays = Number(att.half_days ?? 0)
      const absentDays = Number(att.absent_days ?? 0)
      const paidLeaveDays = Number(att.paid_leave_days ?? 0)
      const unpaidLeaveDays = Number(att.unpaid_leave_days ?? 0)
      const lateMinutes = Number(att.late_minutes ?? 0)
      const overtimeMinutes = Number(att.overtime_minutes ?? 0)

      const dailyRate = computeDailyRatePaisa(sal.payType, sal.baseSalaryPaisa)
      let earnedSalaryPaisa = 0
      if (sal.payType === 'monthly') {
        const proratedMonthly = computeMonthlyProratedBasePaisa(
          db,
          emp.id,
          input.periodYear,
          input.periodMonth,
          sal.baseSalaryPaisa
        )
        const unpaidDays = absentDays + unpaidLeaveDays
        earnedSalaryPaisa = Math.max(0, proratedMonthly - unpaidDays * dailyRate)
      } else if (sal.payType === 'daily') {
        earnedSalaryPaisa = (presentDays + paidLeaveDays + halfDays) * dailyRate
      } else {
        // weekly: respect configured weeklyOffDay, weeklyOffPaid, and incompleteWeekPolicy
        const effPolicy = payrollPolicy ?? DEFAULT_PAYROLL_POLICY
        const attRows = attDatesStmt.all(emp.id, start, end) as Array<{
          attendance_date: string
          status: string
        }>
        const recordedDates = new Set(attRows.map((r) => r.attendance_date))
        const effStart = emp.joining_date > start ? emp.joining_date : start

        let paidWeeklyOffDays = 0
        if (effPolicy.weeklyOffPaid) {
          const cur = new Date(`${effStart}T00:00:00Z`)
          const endDt = new Date(`${end}T00:00:00Z`)
          while (cur <= endDt) {
            const iso = cur.toISOString().slice(0, 10)
            if (cur.getUTCDay() === effPolicy.weeklyOffDay && !recordedDates.has(iso)) {
              paidWeeklyOffDays += 1
            }
            cur.setUTCDate(cur.getUTCDate() + 1)
          }
        }

        const payableDays = presentDays + paidLeaveDays + halfDays
        if (effPolicy.incompleteWeekPolicy === 'full_week' && payableDays > 0) {
          // Group attendance rows by week starting the day after weeklyOffDay
          const weekBuckets = new Map<string, { payable: number; unpaid: number }>()
          for (const row of attRows) {
            const dt = new Date(`${row.attendance_date}T00:00:00Z`)
            const day = dt.getUTCDay()
            const diffFromWeekStart = (day - ((effPolicy.weeklyOffDay + 1) % 7) + 7) % 7
            const weekStart = new Date(dt)
            weekStart.setUTCDate(dt.getUTCDate() - diffFromWeekStart)
            const key = weekStart.toISOString().slice(0, 10)
            const bucket = weekBuckets.get(key) ?? { payable: 0, unpaid: 0 }
            if (row.status === 'present' || row.status === 'paid_leave' || row.status === 'half_day') {
              bucket.payable += 1
            } else {
              bucket.unpaid += 1
            }
            weekBuckets.set(key, bucket)
          }
          let fullWeeksEarned = 0
          for (const bucket of weekBuckets.values()) {
            if (bucket.payable > 0 && bucket.unpaid === 0) {
              fullWeeksEarned += sal.baseSalaryPaisa
            } else {
              fullWeeksEarned += bucket.payable * dailyRate
            }
          }
          earnedSalaryPaisa = fullWeeksEarned
        } else {
          earnedSalaryPaisa = (payableDays + paidWeeklyOffDays) * dailyRate
        }
      }

      const halfDayDeductionPaisa =
        halfDays > 0 && halfDayPct !== null
          ? Math.round(halfDays * dailyRate * (halfDayPct / 100))
          : 0

      // Auto-calculate integer-paisa overtime only when BOTH policy parameters are configured
      const overtimePaisa =
        overtimeMinutes > 0 &&
        payrollPolicy &&
        payrollPolicy.standardWorkHoursPerDay !== null &&
        payrollPolicy.standardWorkHoursPerDay > 0 &&
        payrollPolicy.overtimeMultiplier !== null &&
        payrollPolicy.overtimeMultiplier > 0
          ? Math.round(
              (overtimeMinutes / 60) *
                (dailyRate / payrollPolicy.standardWorkHoursPerDay) *
                payrollPolicy.overtimeMultiplier
            )
          : 0

      const netPayablePaisa = Math.max(0, earnedSalaryPaisa - halfDayDeductionPaisa + overtimePaisa)
      insLine.run(
        runId,
        emp.id,
        presentDays,
        halfDays,
        absentDays,
        paidLeaveDays,
        unpaidLeaveDays,
        lateMinutes,
        overtimeMinutes,
        sal.payType,
        sal.baseSalaryPaisa,
        earnedSalaryPaisa,
        halfDayDeductionPaisa,
        overtimePaisa,
        netPayablePaisa
      )
    }

    recalcRunTotals(db, runId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'payroll.draft_created',
      targetType: 'payroll_run',
      targetId: String(runId),
      outcome: 'success',
      details: {
        runNo,
        periodYear: input.periodYear,
        periodMonth: input.periodMonth,
        replacesRunId: input.replacesRunId ?? null,
        employeeCount: employees.length
      }
    })
  })
  tx.immediate()

  return mapPayrollRun(db, runId)
}

export function adjustPayrollDraftLine(
  db: Database.Database,
  rawInput: AdjustPayrollDraftLineInput
): PayrollRunRecord {
  requireOwnerRole('Adjust Payroll Draft Line')
  const input = AdjustPayrollDraftLineInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const run = db
      .prepare(`SELECT id, status FROM payroll_runs WHERE id = ?`)
      .get(input.payrollRunId) as { id: number; status: string } | undefined
    if (!run) throw new Error(`Payroll run #${input.payrollRunId} not found.`)
    if (run.status !== 'draft') {
      throw new Error(`Approved or reversed payroll runs cannot be edited (status: ${run.status}).`)
    }

    const line = db
      .prepare(`SELECT * FROM payroll_run_lines WHERE id = ? AND payroll_run_id = ?`)
      .get(input.lineId, input.payrollRunId) as Record<string, unknown> | undefined
    if (!line) throw new Error(`Payroll line #${input.lineId} not found in run #${input.payrollRunId}.`)

    const overtimePaisa =
      input.overtimePkr !== undefined
        ? pkrInputToPaisaAllowZero(input.overtimePkr, 'overtime')
        : Number(line.overtime_paisa)
    const bonusPaisa =
      input.bonusPkr !== undefined
        ? pkrInputToPaisaAllowZero(input.bonusPkr, 'bonus')
        : Number(line.bonus_paisa)
    const deductionPaisa =
      input.deductionPkr !== undefined
        ? pkrInputToPaisaAllowZero(input.deductionPkr, 'deduction')
        : Number(line.deduction_paisa)
    const advanceRecoveryPaisa =
      input.advanceRecoveryPkr !== undefined
        ? pkrInputToPaisaAllowZero(input.advanceRecoveryPkr, 'advance recovery')
        : Number(line.advance_recovery_paisa)

    const employeeId = Number(line.employee_id)
    const { advanceReceivableBalancePaisa } = getEmployeeBalances(db, employeeId)
    if (advanceRecoveryPaisa > advanceReceivableBalancePaisa) {
      throw new Error(
        `Advance recovery (${advanceRecoveryPaisa} paisa) exceeds employee outstanding advance (${advanceReceivableBalancePaisa} paisa).`
      )
    }

    const netPayablePaisa =
      Number(line.earned_salary_paisa) -
      Number(line.half_day_deduction_paisa) +
      overtimePaisa +
      bonusPaisa -
      deductionPaisa -
      advanceRecoveryPaisa
    if (netPayablePaisa < 0) {
      throw new Error('Net payable salary cannot be negative after deductions and advance recovery.')
    }

    db.prepare(
      `UPDATE payroll_run_lines
       SET overtime_paisa = ?, bonus_paisa = ?, deduction_paisa = ?,
           advance_recovery_paisa = ?, net_payable_paisa = ?, notes = ?
       WHERE id = ?`
    ).run(
      overtimePaisa,
      bonusPaisa,
      deductionPaisa,
      advanceRecoveryPaisa,
      netPayablePaisa,
      input.notes ?? String(line.notes ?? ''),
      input.lineId
    )
    recalcRunTotals(db, input.payrollRunId)
  })
  tx.immediate()

  return mapPayrollRun(db, input.payrollRunId)
}

export function approvePayrollRun(
  db: Database.Database,
  payrollRunId: number
): PayrollRunRecord {
  const actor = requireOwnerRole('Approve Payroll Run')
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const run = db
      .prepare(`SELECT * FROM payroll_runs WHERE id = ?`)
      .get(payrollRunId) as Record<string, unknown> | undefined
    if (!run) throw new Error(`Payroll run #${payrollRunId} not found.`)
    if (run.status !== 'draft') {
      throw new Error(`Payroll run cannot be approved (current status: ${String(run.status)}).`)
    }

    const lines = db
      .prepare(`SELECT * FROM payroll_run_lines WHERE payroll_run_id = ?`)
      .all(payrollRunId) as Array<Record<string, unknown>>
    if (lines.length === 0) {
      throw new Error('Cannot approve an empty payroll run.')
    }

    const settings = db
      .prepare(`SELECT half_day_deduction_pct FROM staff_payroll_settings WHERE id = 1`)
      .get() as { half_day_deduction_pct: number | null }
    const halfDayPct = settings?.half_day_deduction_pct ?? null

    // Owner decision: BLOCK approval if any line has half-day attendance while rate is UNCONFIGURED
    const hasHalfDays = lines.some((l) => Number(l.half_days) > 0)
    if (hasHalfDays && halfDayPct === null) {
      throw new Error(
        'Cannot approve payroll: half-day attendance is present, but the Owner has not configured the half-day deduction rate setting.'
      )
    }

    const runNo = String(run.run_no)
    const entryDate = String(run.period_end)

    for (const line of lines) {
      const lineId = Number(line.id)
      const employeeId = Number(line.employee_id)
      const halfDays = Number(line.half_days)
      const dailyRate = computeDailyRatePaisa(line.pay_type as PayType, Number(line.base_salary_paisa))
      const halfDayDeductionPaisa =
        halfDays > 0 && halfDayPct !== null
          ? Math.round(halfDays * dailyRate * (halfDayPct / 100))
          : 0

      const grossBeforeRecovery =
        Number(line.earned_salary_paisa) -
        halfDayDeductionPaisa +
        Number(line.overtime_paisa) +
        Number(line.bonus_paisa) -
        Number(line.deduction_paisa)
      const advanceRecoveryPaisa = Number(line.advance_recovery_paisa)

      if (advanceRecoveryPaisa > 0) {
        const { advanceReceivableBalancePaisa } = getEmployeeBalances(db, employeeId)
        if (advanceRecoveryPaisa > advanceReceivableBalancePaisa) {
          throw new Error(
            `Cannot approve payroll: employee #${employeeId} advance recovery (${advanceRecoveryPaisa}) exceeds outstanding advance (${advanceReceivableBalancePaisa}).`
          )
        }
      }

      const netPayablePaisa = grossBeforeRecovery - advanceRecoveryPaisa
      if (netPayablePaisa < 0) {
        throw new Error(`Cannot approve payroll: negative net payable for employee #${employeeId}.`)
      }

      // Accrue gross earned (after half-day/OT/bonus/deductions) as CREDIT to salary_payable
      let accrualId: number | null = null
      if (grossBeforeRecovery > 0) {
        accrualId = insertEmployeeLedgerEntry(db, {
          idempotencyKey: `payroll_accrual:${payrollRunId}:${employeeId}`,
          employeeId,
          entryDate,
          bucket: 'salary_payable',
          entryType: 'payroll_accrual',
          direction: 'credit',
          amountPaisa: grossBeforeRecovery,
          description: `Payroll Accrual ${runNo}`,
          sourceType: 'payroll_run',
          sourceId: payrollRunId,
          sourceRef: runNo,
          actorId: actor.userId,
          actorName: actor.userName,
          createdAt: now
        })
      }

      // Atomic two-bucket advance recovery: DEBIT salary_payable AND CREDIT advance_receivable
      let recSalId: number | null = null
      let recAdvId: number | null = null
      if (advanceRecoveryPaisa > 0) {
        recSalId = insertEmployeeLedgerEntry(db, {
          idempotencyKey: `payroll_adv_rec_sal:${payrollRunId}:${employeeId}`,
          employeeId,
          entryDate,
          bucket: 'salary_payable',
          entryType: 'advance_recovery',
          direction: 'debit',
          amountPaisa: advanceRecoveryPaisa,
          description: `Advance Recovery via ${runNo}`,
          sourceType: 'payroll_run_line',
          sourceId: lineId,
          sourceRef: runNo,
          actorId: actor.userId,
          actorName: actor.userName,
          createdAt: now
        })
        recAdvId = insertEmployeeLedgerEntry(db, {
          idempotencyKey: `payroll_adv_rec_adv:${payrollRunId}:${employeeId}`,
          employeeId,
          entryDate,
          bucket: 'advance_receivable',
          entryType: 'advance_recovery',
          direction: 'credit',
          amountPaisa: advanceRecoveryPaisa,
          description: `Advance Recovered via ${runNo}`,
          sourceType: 'payroll_run_line',
          sourceId: lineId,
          sourceRef: runNo,
          actorId: actor.userId,
          actorName: actor.userName,
          createdAt: now
        })
      }

      db.prepare(
        `UPDATE payroll_run_lines
         SET half_day_deduction_paisa = ?, net_payable_paisa = ?,
             accrual_ledger_entry_id = ?, recovery_salary_ledger_entry_id = ?,
             recovery_advance_ledger_entry_id = ?
         WHERE id = ?`
      ).run(halfDayDeductionPaisa, netPayablePaisa, accrualId, recSalId, recAdvId, lineId)
    }

    recalcRunTotals(db, payrollRunId)
    db.prepare(
      `UPDATE payroll_runs
       SET status = 'approved', half_day_deduction_pct_snapshot = ?,
           approved_by_id = ?, approved_by_name = ?, approved_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(halfDayPct, actor.userId, actor.userName, now, now, payrollRunId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'payroll.approved',
      targetType: 'payroll_run',
      targetId: String(payrollRunId),
      outcome: 'success',
      details: { runNo, halfDayDeductionPct: halfDayPct }
    })
  })
  tx.immediate()

  return mapPayrollRun(db, payrollRunId)
}

export function reversePayrollRun(
  db: Database.Database,
  rawInput: ReversePayrollRunInput
): PayrollRunRecord {
  const actor = requireOwnerRole('Reverse Payroll Run')
  const input = ReversePayrollRunInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const run = db
      .prepare(`SELECT * FROM payroll_runs WHERE id = ?`)
      .get(input.payrollRunId) as Record<string, unknown> | undefined
    if (!run) throw new Error(`Payroll run #${input.payrollRunId} not found.`)
    if (run.status !== 'approved') {
      throw new Error(`Only approved payroll runs can be reversed (current status: ${String(run.status)}).`)
    }

    // Block unsafe reversal if any active posted salary payments remain linked to this run
    const activePayment = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM employee_payments WHERE payroll_run_id = ? AND status = 'posted'`
      )
      .get(input.payrollRunId) as { cnt: number }
    if (activePayment.cnt > 0) {
      throw new Error(
        `Cannot reverse payroll run: ${activePayment.cnt} posted salary payment(s) are linked to this run. Reverse those payments first.`
      )
    }

    const runNo = String(run.run_no)
    const lines = db
      .prepare(`SELECT * FROM payroll_run_lines WHERE payroll_run_id = ?`)
      .all(input.payrollRunId) as Array<Record<string, unknown>>

    const getEntry = db.prepare(`SELECT * FROM employee_ledger_entries WHERE id = ?`)

    for (const line of lines) {
      const entryIds = [
        line.accrual_ledger_entry_id,
        line.recovery_salary_ledger_entry_id,
        line.recovery_advance_ledger_entry_id
      ].filter((id): id is number => typeof id === 'number')

      for (const origId of entryIds) {
        const orig = getEntry.get(origId) as Record<string, unknown>
        const oppositeDir: 'debit' | 'credit' = orig.direction === 'credit' ? 'debit' : 'credit'
        insertEmployeeLedgerEntry(db, {
          idempotencyKey: `payroll_rev:${input.payrollRunId}:${origId}`,
          employeeId: Number(orig.employee_id),
          entryDate: now.slice(0, 10),
          bucket: orig.bucket as EmployeeLedgerBucket,
          entryType: 'reversal',
          direction: oppositeDir,
          amountPaisa: Number(orig.amount_paisa),
          description: `Reversal of ${runNo}: ${input.reason}`,
          sourceType: 'payroll_run',
          sourceId: input.payrollRunId,
          sourceRef: `REV-${runNo}`,
          reversalOfEntryId: origId,
          actorId: actor.userId,
          actorName: actor.userName,
          createdAt: now
        })
      }
    }

    db.prepare(
      `UPDATE payroll_runs
       SET status = 'reversed', reversed_by_id = ?, reversed_by_name = ?,
           reversed_at = ?, reversal_reason = ?, updated_at = ?
       WHERE id = ?`
    ).run(actor.userId, actor.userName, now, input.reason, now, input.payrollRunId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'payroll.reversed',
      targetType: 'payroll_run',
      targetId: String(input.payrollRunId),
      outcome: 'success',
      details: { runNo, reason: input.reason }
    })
  })
  tx.immediate()

  return mapPayrollRun(db, input.payrollRunId)
}

// =========================================================
// Employee Payments (Salary & Advance) — Reuses financial_ledger_entries
// =========================================================

export function recordEmployeePayment(
  db: Database.Database,
  rawInput: RecordEmployeePaymentInput
): EmployeePaymentRecord {
  const actor = requireOwnerRole('Record Employee Payment')
  const input = RecordEmployeePaymentInputSchema.parse(rawInput)
  const amountPaisa = realPkrToPaisaStrict(input.amountPkr, 'payment amount')
  const normalizedRef = input.referenceNo.trim().toUpperCase()
  const empLedgerKey = input.idempotencyKey
    ? `emp_payment_req:${input.idempotencyKey}`
    : null
  const now = new Date().toISOString()

  let paymentId = 0
  let returnedExisting = false
  const tx = db.transaction(() => {
    // 1. Idempotency check (DB-backed via employee_ledger_entries.idempotency_key UNIQUE)
    if (empLedgerKey) {
      const existingLedger = db
        .prepare(`SELECT source_id FROM employee_ledger_entries WHERE idempotency_key = ?`)
        .get(empLedgerKey) as { source_id: number } | undefined
      if (existingLedger) {
        const existingPay = db
          .prepare(`SELECT * FROM employee_payments WHERE id = ?`)
          .get(existingLedger.source_id) as Record<string, unknown> | undefined
        if (existingPay) {
          const sameDetails =
            Number(existingPay.employee_id) === input.employeeId &&
            String(existingPay.payment_kind) === input.paymentKind &&
            Number(existingPay.amount_paisa) === amountPaisa &&
            Number(existingPay.financial_account_id) === input.financialAccountId &&
            String(existingPay.payment_date) === input.paymentDate
          if (!sameDetails) {
            throw new Error(
              'Idempotency key was already used with different payment details.'
            )
          }
          paymentId = Number(existingPay.id)
          returnedExisting = true
          return
        }
      }
    }

    // 2. Duplicate normalized non-empty reference check among posted payments
    if (normalizedRef.length > 0) {
      const dupRef = db
        .prepare(
          `SELECT payment_no FROM employee_payments
           WHERE UPPER(TRIM(reference_no)) = ? AND status = 'posted' LIMIT 1`
        )
        .get(normalizedRef) as { payment_no: string } | undefined
      if (dupRef) {
        throw new Error(
          `Duplicate payment reference "${normalizedRef}" is already used by posted payment ${dupRef.payment_no}.`
        )
      }
    }

    const emp = db
      .prepare(`SELECT id, employee_code, full_name FROM employees WHERE id = ?`)
      .get(input.employeeId) as { id: number; employee_code: string; full_name: string } | undefined
    if (!emp) throw new Error(`Employee #${input.employeeId} not found.`)

    const acct = db
      .prepare(`SELECT id, code, is_active, allow_negative FROM financial_accounts WHERE id = ?`)
      .get(input.financialAccountId) as
      | { id: number; code: string; is_active: number; allow_negative: number }
      | undefined
    if (!acct || acct.is_active !== 1) {
      throw new Error('Selected financial account is invalid or inactive.')
    }

    if (acct.allow_negative !== 1) {
      const acctBal = getFinancialAccountBalancePaisa(db, acct.id)
      if (acctBal < amountPaisa) {
        throw new Error(
          `Insufficient balance in account ${acct.code}. Available: ${acctBal} paisa, Required: ${amountPaisa} paisa.`
        )
      }
    }

    if (input.paymentKind === 'salary') {
      const { salaryPayableBalancePaisa } = getEmployeeBalances(db, input.employeeId)
      if (amountPaisa > salaryPayableBalancePaisa) {
        throw new Error(
          `Salary payment (${amountPaisa} paisa) exceeds salary payable balance (${salaryPayableBalancePaisa} paisa). Record excess as an advance.`
        )
      }
      if (input.payrollRunId) {
        const run = db
          .prepare(`SELECT id, status FROM payroll_runs WHERE id = ?`)
          .get(input.payrollRunId) as { id: number; status: string } | undefined
        if (!run || run.status !== 'approved') {
          throw new Error('Linked payroll run must exist and be approved.')
        }
      }
    }

    const paymentNo = nextPaymentNo(db, input.paymentKind)
    const payRes = db
      .prepare(
        `INSERT INTO employee_payments (
           payment_no, employee_id, payroll_run_id, payment_kind, payment_date,
           amount_paisa, financial_account_id, status, reference_no, notes,
           created_by_id, created_by_name, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?)`
      )
      .run(
        paymentNo,
        input.employeeId,
        input.payrollRunId ?? null,
        input.paymentKind,
        input.paymentDate,
        amountPaisa,
        acct.id,
        normalizedRef,
        input.notes,
        actor.userId,
        actor.userName,
        now
      )
    paymentId = Number(payRes.lastInsertRowid)

    // Reuse existing financial_ledger_entries ('payment_voucher', direction = 'out')
    const finRes = db
      .prepare(
        `INSERT INTO financial_ledger_entries (
           account_id, entry_date, direction, amount_paisa, entry_type,
           source_type, source_id, reference_no, description,
           reversal_of_entry_id, created_by_id, created_by_name, created_at
         ) VALUES (?, ?, 'out', ?, 'payment_voucher', 'employee_payment', ?, ?, ?, NULL, ?, ?, ?)`
      )
      .run(
        acct.id,
        input.paymentDate,
        amountPaisa,
        paymentId,
        paymentNo,
        `${input.paymentKind === 'salary' ? 'Salary Payment' : 'Employee Advance'} — ${emp.employee_code} (${emp.full_name})`,
        actor.userId,
        actor.userName,
        now
      )
    const finLedgerId = Number(finRes.lastInsertRowid)

    // Explicit two-bucket employee sub-ledger entry
    const empLedgerId = insertEmployeeLedgerEntry(db, {
      idempotencyKey: empLedgerKey ?? `emp_payment:${paymentId}`,
      employeeId: input.employeeId,
      entryDate: input.paymentDate,
      bucket: input.paymentKind === 'salary' ? 'salary_payable' : 'advance_receivable',
      entryType: input.paymentKind === 'salary' ? 'salary_payment' : 'advance_disbursed',
      direction: 'debit',
      amountPaisa,
      description: `${input.paymentKind === 'salary' ? 'Salary Payment' : 'Advance Disbursed'} ${paymentNo}`,
      sourceType: 'employee_payment',
      sourceId: paymentId,
      sourceRef: paymentNo,
      actorId: actor.userId,
      actorName: actor.userName,
      createdAt: now
    })

    db.prepare(
      `UPDATE employee_payments
       SET financial_ledger_entry_id = ?, employee_ledger_entry_id = ?
       WHERE id = ?`
    ).run(finLedgerId, empLedgerId, paymentId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: input.paymentKind === 'salary' ? 'staff.salary_payment.posted' : 'staff.advance.disbursed',
      targetType: 'employee_payment',
      targetId: String(paymentId),
      outcome: 'success',
      details: { paymentNo, employeeId: input.employeeId, amountPaisa, accountId: acct.id }
    })
  })
  tx.immediate()

  void returnedExisting
  return getEmployeePaymentById(db, paymentId)
}

export function reverseEmployeePayment(
  db: Database.Database,
  rawInput: ReverseEmployeePaymentInput
): EmployeePaymentRecord {
  const actor = requireOwnerRole('Reverse Employee Payment')
  const input = ReverseEmployeePaymentInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const p = db
      .prepare(`SELECT * FROM employee_payments WHERE id = ?`)
      .get(input.paymentId) as Record<string, unknown> | undefined
    if (!p) throw new Error(`Employee payment #${input.paymentId} not found.`)
    if (p.status !== 'posted') {
      throw new Error(`Payment cannot be reversed (current status: ${String(p.status)}).`)
    }

    const paymentNo = String(p.payment_no)
    const employeeId = Number(p.employee_id)
    const amountPaisa = Number(p.amount_paisa)
    const acctId = Number(p.financial_account_id)
    const origFinId = Number(p.financial_ledger_entry_id)
    const origEmpId = Number(p.employee_ledger_entry_id)

    // Reverse financial_ledger_entries ('reversal', direction = 'in')
    const revFinRes = db
      .prepare(
        `INSERT INTO financial_ledger_entries (
           account_id, entry_date, direction, amount_paisa, entry_type,
           source_type, source_id, reference_no, description,
           reversal_of_entry_id, created_by_id, created_by_name, created_at
         ) VALUES (?, ?, 'in', ?, 'reversal', 'employee_payment', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        acctId,
        now.slice(0, 10),
        amountPaisa,
        input.paymentId,
        `REV-${paymentNo}`,
        `Reversal of ${paymentNo}: ${input.reason}`,
        origFinId,
        actor.userId,
        actor.userName,
        now
      )
    const revFinId = Number(revFinRes.lastInsertRowid)

    // Reverse employee_ledger_entries (opposite direction = 'credit')
    const origEmp = db
      .prepare(`SELECT bucket FROM employee_ledger_entries WHERE id = ?`)
      .get(origEmpId) as { bucket: EmployeeLedgerBucket }
    const revEmpId = insertEmployeeLedgerEntry(db, {
      idempotencyKey: `emp_payment_rev:${input.paymentId}`,
      employeeId,
      entryDate: now.slice(0, 10),
      bucket: origEmp.bucket,
      entryType: 'reversal',
      direction: 'credit',
      amountPaisa,
      description: `Reversal of ${paymentNo}: ${input.reason}`,
      sourceType: 'employee_payment',
      sourceId: input.paymentId,
      sourceRef: `REV-${paymentNo}`,
      reversalOfEntryId: origEmpId,
      actorId: actor.userId,
      actorName: actor.userName,
      createdAt: now
    })

    db.prepare(
      `UPDATE employee_payments
       SET status = 'reversed', reversal_financial_ledger_entry_id = ?,
           reversal_employee_ledger_entry_id = ?, reversal_reason = ?,
           reversed_by_id = ?, reversed_by_name = ?, reversed_at = ?
       WHERE id = ?`
    ).run(revFinId, revEmpId, input.reason, actor.userId, actor.userName, now, input.paymentId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'staff.payment.reversed',
      targetType: 'employee_payment',
      targetId: String(input.paymentId),
      outcome: 'success',
      details: { paymentNo, reason: input.reason }
    })
  })
  tx.immediate()

  return getEmployeePaymentById(db, input.paymentId)
}

function getEmployeePaymentById(db: Database.Database, id: number): EmployeePaymentRecord {
  const r = db
    .prepare(
      `SELECT p.*, e.employee_code, e.full_name
       FROM employee_payments p
       JOIN employees e ON e.id = p.employee_id
       WHERE p.id = ?`
    )
    .get(id) as Record<string, unknown>
  return {
    id: Number(r.id),
    paymentNo: String(r.payment_no),
    employeeId: Number(r.employee_id),
    employeeCode: String(r.employee_code),
    fullName: String(r.full_name),
    payrollRunId: r.payroll_run_id ? Number(r.payroll_run_id) : null,
    paymentKind: r.payment_kind as EmployeePaymentRecord['paymentKind'],
    paymentDate: String(r.payment_date),
    amountPaisa: Number(r.amount_paisa),
    financialAccountId: Number(r.financial_account_id),
    financialLedgerEntryId: r.financial_ledger_entry_id ? Number(r.financial_ledger_entry_id) : null,
    employeeLedgerEntryId: r.employee_ledger_entry_id ? Number(r.employee_ledger_entry_id) : null,
    status: r.status as 'posted' | 'reversed',
    referenceNo: String(r.reference_no ?? ''),
    notes: String(r.notes ?? ''),
    reversalReason: r.reversal_reason ? String(r.reversal_reason) : null,
    reversedAt: r.reversed_at ? String(r.reversed_at) : null,
    createdByName: String(r.created_by_name),
    createdAt: String(r.created_at)
  }
}

export function listEmployeePayments(
  db: Database.Database,
  employeeId?: number
): EmployeePaymentRecord[] {
  requireOwnerRole('List Employee Payments')
  const ids = employeeId
    ? (db
        .prepare(`SELECT id FROM employee_payments WHERE employee_id = ? ORDER BY id DESC`)
        .all(employeeId) as Array<{ id: number }>)
    : (db.prepare(`SELECT id FROM employee_payments ORDER BY id DESC`).all() as Array<{ id: number }>)
  return ids.map((r) => getEmployeePaymentById(db, r.id))
}

export function getEmployeeStatement(
  db: Database.Database,
  employeeId: number
): EmployeeStatementResult {
  requireOwnerRole('View Employee Statement')
  const empRow = db
    .prepare(`SELECT * FROM employees WHERE id = ?`)
    .get(employeeId) as Record<string, unknown> | undefined
  if (!empRow) throw new Error(`Employee #${employeeId} not found.`)
  const employee = mapEmployee(db, empRow)
  const rows = db
    .prepare(`SELECT * FROM employee_ledger_entries WHERE employee_id = ? ORDER BY entry_date ASC, id ASC`)
    .all(employeeId) as Array<Record<string, unknown>>
  const entries: EmployeeLedgerEntryRecord[] = rows.map((r) => ({
    id: Number(r.id),
    idempotencyKey: String(r.idempotency_key),
    employeeId: Number(r.employee_id),
    entryDate: String(r.entry_date),
    bucket: r.bucket as EmployeeLedgerBucket,
    entryType: String(r.entry_type),
    direction: r.direction as 'debit' | 'credit',
    amountPaisa: Number(r.amount_paisa),
    description: String(r.description ?? ''),
    sourceType: String(r.source_type),
    sourceId: Number(r.source_id),
    sourceRef: String(r.source_ref ?? ''),
    reversalOfEntryId: r.reversal_of_entry_id ? Number(r.reversal_of_entry_id) : null,
    createdByName: String(r.created_by_name),
    createdAt: String(r.created_at)
  }))
  return {
    employee,
    salaryPayableBalancePaisa: employee.salaryPayableBalancePaisa,
    advanceReceivableBalancePaisa: employee.advanceReceivableBalancePaisa,
    entries
  }
}
