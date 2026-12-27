import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  approvePayrollRun,
  createEmployee,
  generatePayrollDraft,
  recordAttendance,
  savePayrollPolicy
} from '../src/main/database/staffPayrollRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { buildErpDocumentHtml, DEFAULT_PRINT_SETTINGS } from '../src/shared/print'

const OWNER = { userId: 'owner-p3021', userName: 'Owner P3021', userRole: 'owner' as const }

describe('Phase 30.2.1 — Payroll Policy Calculations & Operational Document Printing', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p3021-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p3021', OWNER.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('applies weeklyOffDay and weeklyOffPaid without double-counting recorded off-day attendance', () => {
    const { db, dir } = setup()
    // Weekly salary 7,000 PKR => daily rate = 1,000 PKR (100,000 paisa)
    // In 2026-11 (30 days), there are 5 Sundays: Nov 1, 8, 15, 22, 29
    const emp = createEmployee(db, {
      fullName: 'Weekly Worker',
      cnic: '',
      phone: '0300-5551111',
      address: '',
      designation: 'Packer',
      department: 'warehouse',
      joiningDate: '2026-11-01',
      payType: 'weekly',
      baseSalaryPkr: 7000,
      notes: ''
    })
    // Record 2 present days, one of which IS Sunday 2026-11-01
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-11-01', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-11-02', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })

    const unpaidPolicy = savePayrollPolicy(dir, db, {
      weeklyOffDay: 0, // Sunday
      weeklyOffPaid: false,
      incompleteWeekPolicy: 'daily_prorated',
      standardWorkHoursPerDay: null,
      overtimeMultiplier: null
    })
    const runUnpaid = generatePayrollDraft(db, { periodYear: 2026, periodMonth: 11, notes: '' }, unpaidPolicy)
    // Only 2 recorded present days × 1,000 PKR = 200,000 paisa
    expect(runUnpaid.lines[0].earnedSalaryPaisa).toBe(200000)

    const paidPolicy = savePayrollPolicy(dir, db, {
      weeklyOffDay: 0, // Sunday
      weeklyOffPaid: true,
      incompleteWeekPolicy: 'daily_prorated',
      standardWorkHoursPerDay: null,
      overtimeMultiplier: null
    })
    // Use 2026-12 (4 Sundays: Dec 6, 13, 20, 27)
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-12-06', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-12-07', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    const runPaid = generatePayrollDraft(db, { periodYear: 2026, periodMonth: 12, notes: '' }, paidPolicy)
    // 2 present days + 3 unrecorded Sundays (Dec 13, 20, 27) = 5 × 1,000 PKR = 500,000 paisa
    expect(runPaid.lines[0].earnedSalaryPaisa).toBe(500000)
  })

  it('applies incompleteWeekPolicy=full_week when no absent/unpaid leave exists in the week and prorates otherwise', () => {
    const { db, dir } = setup()
    const emp = createEmployee(db, {
      fullName: 'Full Week Worker',
      cnic: '',
      phone: '0300-5552222',
      address: '',
      designation: 'Helper',
      department: 'warehouse',
      joiningDate: '2026-11-01',
      payType: 'weekly',
      baseSalaryPkr: 7000,
      notes: ''
    })
    // Week 1 (Mon Nov 2 - Sun Nov 8): 2 present days, zero absent/unpaid => full week (700,000 paisa)
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-11-02', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-11-03', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    // Week 2 (Mon Nov 9 - Sun Nov 15): 1 present, 1 absent => daily prorated (100,000 paisa)
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-11-09', status: 'present', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-11-10', status: 'absent', lateMinutes: 0, overtimeMinutes: 0, notes: '' })

    const fullWeekPolicy = savePayrollPolicy(dir, db, {
      weeklyOffDay: 0,
      weeklyOffPaid: false,
      incompleteWeekPolicy: 'full_week',
      standardWorkHoursPerDay: null,
      overtimeMultiplier: null
    })
    const run = generatePayrollDraft(db, { periodYear: 2026, periodMonth: 11, notes: '' }, fullWeekPolicy)
    expect(run.lines[0].earnedSalaryPaisa).toBe(700000 + 100000)
  })

  it('still blocks payroll approval when half-day attendance exists and half-day deduction % is unconfigured', () => {
    const { db } = setup()
    const emp = createEmployee(db, {
      fullName: 'Half Day Worker',
      cnic: '',
      phone: '0300-5553333',
      address: '',
      designation: 'Sales',
      department: 'shop',
      joiningDate: '2026-11-01',
      payType: 'monthly',
      baseSalaryPkr: 30000,
      notes: ''
    })
    recordAttendance(db, { employeeId: emp.id, attendanceDate: '2026-11-04', status: 'half_day', lateMinutes: 0, overtimeMinutes: 0, notes: '' })
    const run = generatePayrollDraft(db, { periodYear: 2026, periodMonth: 11, notes: '' })
    expect(() => approvePayrollRun(db, run.id)).toThrow(/half-day/i)
  })

  it('renders HTML cleanly with logo & escaping for all newly integrated ERP document types', () => {
    const fakeLogo = 'data:image/png;base64,iVBORw0KGgo='
    const docTitles = [
      'Factory Purchase Order',
      'Goods Inward Receiving Sheet',
      'Customer Payment Receipt',
      'Factory Payment Voucher',
      'Delivery Challan / Dispatch Note',
      'Customer Claim / Defective Return Note',
      'Defective Shoe Repair Slip',
      'Clearance Sale & Factory Recovery Voucher',
      'Raw Material Stock & Valuation Report',
      'Production Work Orders',
      'Stock by Location & Size Matrix',
      'Executive ERP Summary Report'
    ]
    for (const title of docTitles) {
      const html = buildErpDocumentHtml(
        {
          title,
          docRef: 'DOC-001',
          docDate: '2026-12-26',
          headers: ['Item', 'Amount'],
          numericCols: [1],
          rows: [['<b>Unsafe</b> & Test', 'PKR 1,000']]
        },
        { ...DEFAULT_PRINT_SETTINGS, showLogo: true },
        fakeLogo
      )
      expect(html).toContain(title.replace(/&/g, '&amp;'))
      expect(html).toContain(fakeLogo)
      expect(html).toContain('&lt;b&gt;Unsafe&lt;/b&gt; &amp; Test')
      expect(html).not.toContain('<b>Unsafe</b>')
    }
  })
})
