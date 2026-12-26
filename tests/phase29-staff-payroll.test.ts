import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { listFinancialAccounts, postAccountOpeningBalance } from '../src/main/database/cashBankRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  adjustPayrollDraftLine,
  approvePayrollRun,
  changeEmployeeSalary,
  createEmployee,
  generatePayrollDraft,
  getEmployeeBalances,
  getEmployeeStatement,
  getMonthlyAttendanceSummary,
  getStaffPayrollSettings,
  listAttendanceByDate,
  listEmployeePayments,
  listEmployees,
  listEmployeeSalaryHistory,
  listPayrollRuns,
  recordAttendance,
  recordEmployeePayment,
  reverseEmployeePayment,
  reversePayrollRun,
  setEmployeeStatus,
  updateAttendance,
  updateStaffPayrollSettings
} from '../src/main/database/staffPayrollRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { DEFAULT_SALESMAN_PERMISSIONS } from '../src/shared/auth'
import { buildUtf8Csv } from '../src/shared/reports'

const OWNER = { userId: 'owner-p29', userName: 'Owner P29', userRole: 'owner' as const }
const SALESMAN = {
  userId: 'sales-p29',
  userName: 'Salesman P29',
  userRole: 'salesman' as const,
  permissions: new Set<string>(DEFAULT_SALESMAN_PERMISSIONS)
}

describe('Phase 29.1 — Staff & Payroll Foundation', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p29-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()

    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p29', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p29', SALESMAN.userName, now, now, now)

    const cashMain = listFinancialAccounts(db).find((a) => a.code === 'CASH-MAIN')!
    postAccountOpeningBalance(db, {
      accountId: cashMain.id,
      asOfDate: '2026-01-01',
      amountPkr: '500000',
      notes: 'Opening cash for payroll tests'
    })

    return { db, cashMain, dir }
  }

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('applies Migration v16 cleanly with integrity, immutability triggers, and default unconfigured half-day setting', () => {
    const { db } = setup()
    const mig = db
      .prepare(`SELECT MAX(version) AS max_v, COUNT(*) AS cnt FROM schema_migrations`)
      .get() as { max_v: number; cnt: number }
    expect(mig.max_v).toBe(16)
    expect(mig.cnt).toBe(16)
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])

    const settings = getStaffPayrollSettings(db)
    expect(settings.monthlySalaryDivisor).toBe(30)
    expect(settings.halfDayDeductionPct).toBeNull()
  })

  it('manages employees with immutable EMP-0001 code, optional unique login link, archival, and immutable salary history', () => {
    const { db } = setup()
    const e1 = createEmployee(db, {
      fullName: 'Usman Tariq',
      cnic: '35202-1111111-1',
      phone: '03001112222',
      address: 'Lahore',
      designation: 'Salesman',
      department: 'shop',
      joiningDate: '2026-01-01',
      payType: 'monthly',
      baseSalaryPkr: 30000,
      linkedUserId: SALESMAN.userId,
      notes: ''
    })
    expect(e1.employeeCode).toBe('EMP-0001')
    expect(e1.baseSalaryPaisa).toBe(3000000)
    expect(e1.linkedUserId).toBe(SALESMAN.userId)

    // Employee code immutable
    expect(() =>
      db.prepare(`UPDATE employees SET employee_code = 'EMP-9999' WHERE id = ?`).run(e1.id)
    ).toThrow(/immutable/i)

    // Duplicate linked_user_id rejected
    expect(() =>
      createEmployee(db, {
        fullName: 'Duplicate Link',
        cnic: '',
        phone: '',
        address: '',
        designation: 'Helper',
        department: 'shop',
        joiningDate: '2026-01-05',
        payType: 'monthly',
        baseSalaryPkr: 20000,
        linkedUserId: SALESMAN.userId,
        notes: ''
      })
    ).toThrow(/UNIQUE/i)

    // Salary change adds immutable history; duplicate effective date rejected
    changeEmployeeSalary(db, {
      employeeId: e1.id,
      effectiveDate: '2026-03-01',
      payType: 'monthly',
      baseSalaryPkr: 36000,
      reason: 'Annual increment'
    })
    expect(() =>
      changeEmployeeSalary(db, {
        employeeId: e1.id,
        effectiveDate: '2026-03-01',
        payType: 'monthly',
        baseSalaryPkr: 40000,
        reason: 'Overlap test'
      })
    ).toThrow(/UNIQUE/i)

    const hist = listEmployeeSalaryHistory(db, e1.id)
    expect(hist).toHaveLength(2)
    expect(() => db.prepare(`DELETE FROM employee_salary_history`).run()).toThrow(/immutable/i)

    // Archival/termination retains history
    const term = setEmployeeStatus(db, { id: e1.id, status: 'terminated', leavingDate: '2026-06-30', reason: 'Resigned' })
    expect(term.status).toBe('terminated')
    expect(term.leavingDate).toBe('2026-06-30')
    expect(listEmployeeSalaryHistory(db, e1.id)).toHaveLength(2)
  })

  it('enforces fixed 30-day divisor, blocks approval on unconfigured half-day rate, and applies configured rate exactly', () => {
    const { db } = setup()
    const emp = createEmployee(db, {
      fullName: 'Imran Khan',
      cnic: '',
      phone: '',
      address: '',
      designation: 'Helper',
      department: 'warehouse',
      joiningDate: '2026-01-01',
      payType: 'monthly',
      baseSalaryPkr: 30000, // 1,000 PKR/day with fixed 30-day divisor
      notes: ''
    })

    // Feb 2026 (28 calendar days — must still use 30-day divisor!)
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-02-02', status: 'absent', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-02-03', status: 'half_day', lateMinutes: 0, overtimeMinutes: 0, notes: '' })

    // Duplicate date rejected
    expect(() =>
      recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-02-02', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    ).toThrow(/UNIQUE/i)

    const summary = getMonthlyAttendanceSummary(db, 2026, 2)
    expect(summary[0].absentDays).toBe(1)
    expect(summary[0].halfDays).toBe(1)

    const draft = generatePayrollDraft(db, { periodYear: 2026, periodMonth: 2, notes: 'Feb payroll' })
    expect(draft.status).toBe('draft')
    expect(draft.lines[0].earnedSalaryPaisa).toBe(2900000) // 30,000 - (1 * 1,000)

    // ZERO financial postings while draft
    expect(getEmployeeBalances(db, emp.id).salaryPayableBalancePaisa).toBe(0)

    // Duplicate active period blocked
    expect(() => generatePayrollDraft(db, { periodYear: 2026, periodMonth: 2, notes: 'Dup' })).toThrow(/UNIQUE/i)

    // Half-day approval BLOCKED while rate is unconfigured (NULL)
    expect(() => approvePayrollRun(db, draft.id)).toThrow(/half-day deduction rate/i)

    // Configure half-day rate = 50% -> deduction = 500 PKR (50,000 paisa)
    updateStaffPayrollSettings(db, { halfDayDeductionPct: 50 })
    const approved = approvePayrollRun(db, draft.id)
    expect(approved.status).toBe('approved')
    expect(approved.lines[0].halfDayDeductionPaisa).toBe(50000)
    expect(approved.lines[0].netPayablePaisa).toBe(2850000)
    expect(getEmployeeBalances(db, emp.id).salaryPayableBalancePaisa).toBe(2850000)

    // Attendance inside approved payroll month is locked
    expect(() =>
      recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-02-10', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    ).toThrow(/locked by approved payroll/i)

    // Repeated approval rejected
    expect(() => approvePayrollRun(db, draft.id)).toThrow(/cannot be approved/i)
  })

  it('handles two-bucket advance accounting, partial salary payment, safe reversal block, and replacement run', () => {
    const { db, cashMain } = setup()
    const emp = createEmployee(db, {
      fullName: 'Kamran Ali',
      cnic: '',
      phone: '',
      address: '',
      designation: 'Driver',
      department: 'delivery',
      joiningDate: '2026-01-01',
      payType: 'monthly',
      baseSalaryPkr: 30000,
      notes: ''
    })

    // 1. Advance disbursement = 5,000 PKR (increases advance_receivable, decreases CASH-MAIN)
    const advPay = recordEmployeePayment(db, {
      employeeId: emp.id,
      paymentKind: 'advance',
      paymentDate: '2026-03-05',
      amountPkr: 5000,
      financialAccountId: cashMain.id,
      referenceNo: 'ADV-1',
      notes: ''
    })
    expect(getEmployeeBalances(db, emp.id)).toEqual({
      salaryPayableBalancePaisa: 0,
      advanceReceivableBalancePaisa: 500000
    })
    expect(advPay.paymentKind).toBe('advance')

    // 2. Draft payroll for March 2026 with advance recovery = 3,000 PKR + bonus 1,000 PKR
    const draft = generatePayrollDraft(db, { periodYear: 2026, periodMonth: 3, notes: '' })
    expect(() =>
      adjustPayrollDraftLine(db, {
        payrollRunId: draft.id,
        lineId: draft.lines[0].id,
        advanceRecoveryPkr: 9000 // exceeds 5,000 advance!
      })
    ).toThrow(/exceeds employee outstanding advance/i)

    adjustPayrollDraftLine(db, {
      payrollRunId: draft.id,
      lineId: draft.lines[0].id,
      bonusPkr: 1000,
      advanceRecoveryPkr: 3000
    })

    const approved = approvePayrollRun(db, draft.id)
    expect(approved.lines[0].netPayablePaisa).toBe(2800000) // 30,000 + 1,000 - 3,000
    expect(getEmployeeBalances(db, emp.id)).toEqual({
      salaryPayableBalancePaisa: 2800000, // 31,000 accrued - 3,000 recovery
      advanceReceivableBalancePaisa: 200000 // 5,000 - 3,000 recovery
    })

    // 3. Partial salary payment = 10,000 PKR
    const salPay = recordEmployeePayment(db, {
      employeeId: emp.id,
      payrollRunId: approved.id,
      paymentKind: 'salary',
      paymentDate: '2026-04-02',
      amountPkr: 10000,
      financialAccountId: cashMain.id,
      referenceNo: 'SAL-1',
      notes: 'Partial'
    })
    expect(getEmployeeBalances(db, emp.id).salaryPayableBalancePaisa).toBe(1800000)

    // 4. Payroll reversal BLOCKED while posted salary payment exists
    expect(() => reversePayrollRun(db, { payrollRunId: approved.id, reason: 'Correction needed' })).toThrow(
      /posted salary payment/i
    )

    // 5. Reverse salary payment first -> then reverse payroll run -> then create replacement run
    reverseEmployeePayment(db, { paymentId: salPay.id, reason: 'Incorrect payout' })
    expect(getEmployeeBalances(db, emp.id).salaryPayableBalancePaisa).toBe(2800000)

    const reversed = reversePayrollRun(db, { payrollRunId: approved.id, reason: 'Bonus adjustment error' })
    expect(reversed.status).toBe('reversed')
    expect(getEmployeeBalances(db, emp.id)).toEqual({
      salaryPayableBalancePaisa: 0,
      advanceReceivableBalancePaisa: 500000 // original advance fully restored!
    })

    // Replacement run referencing reversed run succeeds
    const replacement = generatePayrollDraft(db, {
      periodYear: 2026,
      periodMonth: 3,
      replacesRunId: reversed.id,
      notes: 'Replacement March payroll'
    })
    expect(replacement.replacesRunId).toBe(reversed.id)
    expect(replacement.status).toBe('draft')

    // Reconcile CASH-MAIN balance: 500,000 - 5,000 (adv) - 10,000 (sal) + 10,000 (rev) = 495,000
    const cashBal = (
      db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) AS b
           FROM financial_ledger_entries WHERE account_id = ?`
        )
        .get(cashMain.id) as { b: number }
    ).b
    expect(cashBal).toBe(49500000)

    // Immutable ledger triggers block UPDATE / DELETE
    expect(() => db.prepare(`DELETE FROM employee_ledger_entries`).run()).toThrow(/immutable/i)
    expect(getEmployeeStatement(db, emp.id).entries.length).toBeGreaterThanOrEqual(7)
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })

  it('strictly blocks Salesman from ALL staff, salary, attendance, payroll, payment, and statement operations', () => {
    const { db, cashMain } = setup()
    const emp = createEmployee(db, {
      fullName: 'Restricted Emp',
      cnic: '',
      phone: '',
      address: '',
      designation: 'Helper',
      department: 'shop',
      joiningDate: '2026-01-01',
      payType: 'monthly',
      baseSalaryPkr: 25000,
      notes: ''
    })

    setSessionUserForTesting(SALESMAN, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    expect(() => getStaffPayrollSettings(db)).toThrow(/Owner/i)
    expect(() => updateStaffPayrollSettings(db, { halfDayDeductionPct: 50 })).toThrow(/Owner/i)
    expect(() => listEmployees(db)).toThrow(/Owner/i)
    expect(() => listEmployeeSalaryHistory(db, emp.id)).toThrow(/Owner/i)
    expect(() =>
      recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-04-01', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    ).toThrow(/Owner/i)
    expect(() => listAttendanceByDate(db, '2026-04-01')).toThrow(/Owner/i)
    expect(() => getMonthlyAttendanceSummary(db, 2026, 4)).toThrow(/Owner/i)
    expect(() => listPayrollRuns(db)).toThrow(/Owner/i)
    expect(() => generatePayrollDraft(db, { periodYear: 2026, periodMonth: 4, notes: '' })).toThrow(/Owner/i)
    expect(() => listEmployeePayments(db)).toThrow(/Owner/i)
    expect(() => getEmployeeStatement(db, emp.id)).toThrow(/Owner/i)
    expect(() =>
      recordEmployeePayment(db, {
        employeeId: emp.id,
        paymentKind: 'advance',
        paymentDate: '2026-04-01',
        amountPkr: 1000,
        financialAccountId: cashMain.id,
        referenceNo: '',
        notes: ''
      })
    ).toThrow(/Owner/i)
  })

  it('prorates mid-month salary change with fixed 30-day divisor, audits attendance correction, and enforces payment idempotency & duplicate ref', () => {
    const { db, cashMain } = setup()
    const emp = createEmployee(db, {
      fullName: 'Salman Raza',
      cnic: '',
      phone: '',
      address: '',
      designation: 'Salesman',
      department: 'shop',
      joiningDate: '2026-01-01',
      payType: 'monthly',
      baseSalaryPkr: 30000,
      notes: ''
    })

    // Mid-month change effective 16th: days 1-15 @ 30k + days 16-30 @ 36k = 33,000 PKR (3,300,000 paisa)
    changeEmployeeSalary(db, {
      employeeId: emp.id,
      effectiveDate: '2026-04-16',
      payType: 'monthly',
      baseSalaryPkr: 36000,
      reason: 'Mid-month promotion'
    })
    const draft = generatePayrollDraft(db, { periodYear: 2026, periodMonth: 4, notes: 'Mid-month test' })
    expect(draft.lines[0].earnedSalaryPaisa).toBe(3300000)

    // Attendance correction with reason & audit event (in unlocked May 2026)
    const att = recordAttendance(db, {
      employeeId: emp.id,
      attendanceDate: '2026-05-02',
      status: 'absent',
      lateMinutes: 0,
      overtimeMinutes: 0,
      notes: 'Marked wrong'
    })
    const corrected = updateAttendance(db, {
      id: att.id,
      status: 'present',
      lateMinutes: 15,
      overtimeMinutes: 30,
      notes: 'Verified present',
      reason: 'CCTV verified arrival'
    })
    expect(corrected.status).toBe('present')
    expect(corrected.lateMinutes).toBe(15)
    expect(corrected.overtimeMinutes).toBe(30)
    const attAudit = db
      .prepare(`SELECT event_type, outcome FROM auth_audit_logs WHERE target_id = ? AND event_type = 'attendance.corrected'`)
      .all(String(att.id)) as Array<{ event_type: string; outcome: string }>
    expect(attAudit).toHaveLength(1)
    expect(attAudit[0].outcome).toBe('success')

    // Payment idempotency & duplicate normalized reference protection
    const p1 = recordEmployeePayment(db, {
      employeeId: emp.id,
      paymentKind: 'advance',
      paymentDate: '2026-05-05',
      amountPkr: 2000,
      financialAccountId: cashMain.id,
      referenceNo: ' adv-ref-01 ',
      notes: '',
      idempotencyKey: 'idem-key-1'
    })
    // Same key + identical details => returns SAME payment without double-posting
    const p1Retry = recordEmployeePayment(db, {
      employeeId: emp.id,
      paymentKind: 'advance',
      paymentDate: '2026-05-05',
      amountPkr: 2000,
      financialAccountId: cashMain.id,
      referenceNo: 'ADV-REF-01',
      notes: '',
      idempotencyKey: 'idem-key-1'
    })
    expect(p1Retry.id).toBe(p1.id)
    expect(getEmployeeBalances(db, emp.id).advanceReceivableBalancePaisa).toBe(200000)

    // Same key + DIFFERENT details => REJECTED
    expect(() =>
      recordEmployeePayment(db, {
        employeeId: emp.id,
        paymentKind: 'advance',
        paymentDate: '2026-05-05',
        amountPkr: 3000,
        financialAccountId: cashMain.id,
        referenceNo: 'ADV-REF-02',
        notes: '',
        idempotencyKey: 'idem-key-1'
      })
    ).toThrow(/Idempotency key/i)

    // Different key + DUPLICATE normalized reference => REJECTED
    expect(() =>
      recordEmployeePayment(db, {
        employeeId: emp.id,
        paymentKind: 'advance',
        paymentDate: '2026-05-06',
        amountPkr: 1000,
        financialAccountId: cashMain.id,
        referenceNo: 'adv-ref-01',
        notes: '',
        idempotencyKey: 'idem-key-2'
      })
    ).toThrow(/Duplicate payment reference/i)

    // Attendance correction locked once payroll is approved
    const aprAtt = recordAttendance(db, {
      employeeId: emp.id,
      attendanceDate: '2026-04-02',
      status: 'present',
      lateMinutes: 0,
      overtimeMinutes: 0,
      notes: ''
    })
    approvePayrollRun(db, draft.id)
    expect(() =>
      updateAttendance(db, {
        id: aprAtt.id,
        status: 'absent',
        lateMinutes: 0,
        overtimeMinutes: 0,
        notes: '',
        reason: 'Should be blocked'
      })
    ).toThrow(/locked by approved payroll/i)
  })

  it('calculates Daily and Weekly payroll from established rules and exports safe UTF-8 CSV (Urdu/English & empty)', () => {
    const { db } = setup()
    const dailyEmp = createEmployee(db, {
      fullName: 'احمد دیہاڑی',
      cnic: '',
      phone: '',
      address: '',
      designation: 'Helper',
      department: 'warehouse',
      joiningDate: '2026-01-01',
      payType: 'daily',
      baseSalaryPkr: 1500, // 1,500 PKR / day
      notes: ''
    })
    const weeklyEmp = createEmployee(db, {
      fullName: 'Bilal Weekly',
      cnic: '',
      phone: '',
      address: '',
      designation: 'Packer',
      department: 'warehouse',
      joiningDate: '2026-01-01',
      payType: 'weekly',
      baseSalaryPkr: 7000, // 1,000 PKR / day (7,000 / 7)
      notes: ''
    })

    // Daily: 3 present + 1 absent = 3 * 1,500 = 4,500 PKR (450,000 paisa)
    for (const d of ['2026-06-01', '2026-06-02', '2026-06-03']) {
      recordAttendance(db, { employeeId: dailyEmp.id, attendanceDate: d, status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    }
    recordAttendance(db, { employeeId: dailyEmp.id, attendanceDate: '2026-06-04', status: 'absent', lateMinutes: 0, overtimeMinutes: 0, notes: '' })

    // Weekly: 5 present + 1 paid_leave = 6 * 1,000 = 6,000 PKR (600,000 paisa)
    for (const d of ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05']) {
      recordAttendance(db, { employeeId: weeklyEmp.id, attendanceDate: d, status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    }
    recordAttendance(db, { employeeId: weeklyEmp.id, attendanceDate: '2026-06-06', status: 'paid_leave', lateMinutes: 0, overtimeMinutes: 0, notes: '' })

    const draft = generatePayrollDraft(db, { periodYear: 2026, periodMonth: 6, notes: 'Daily/Weekly test' })
    const dailyLine = draft.lines.find((l) => l.employeeId === dailyEmp.id)!
    const weeklyLine = draft.lines.find((l) => l.employeeId === weeklyEmp.id)!
    expect(dailyLine.payType).toBe('daily')
    expect(dailyLine.earnedSalaryPaisa).toBe(450000)
    expect(weeklyLine.payType).toBe('weekly')
    expect(weeklyLine.earnedSalaryPaisa).toBe(600000)

    // CSV preserves UTF-8 Urdu & English safely and handles empty rows cleanly
    const csv = buildUtf8Csv(['Code', 'Name', 'Earned'], [[dailyEmp.employeeCode, dailyEmp.fullName, '4500.00']])
    expect(csv.charCodeAt(0)).toBe(0xfeff) // UTF-8 BOM for Excel Urdu support
    expect(csv).toContain('احمد دیہاڑی')
    const emptyCsv = buildUtf8Csv(['Code', 'Name'], [])
    expect(emptyCsv).toContain('Code')
  })
})
