import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  createEmployee,
  generatePayrollDraft,
  getPayrollPolicy,
  recordAttendance,
  savePayrollPolicy
} from '../src/main/database/staffPayrollRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { buildCustomerStatementHtml, buildSalesInvoiceHtml } from '../src/main/services/customerPdfService'
import { buildStatementHtml as buildFactoryStatementHtml } from '../src/main/services/factoryLedgerPdf'
import { buildSamplePreviewHtml, loadBrandLogoDataUri } from '../src/main/services/printService'
import { DEFAULT_SALESMAN_PERMISSIONS } from '../src/shared/auth'
import { buildErpDocumentHtml, DEFAULT_PRINT_SETTINGS } from '../src/shared/print'
import { DEFAULT_PAYROLL_POLICY, PayrollPolicySchema } from '../src/shared/staffPayroll'
import type { SalesInvoiceRecord } from '../src/shared/salesInvoices'
import type { CustomerStatementResult } from '../src/shared/customers'
import type { FactoryStatementResult } from '../src/shared/factoryLedger'

const OWNER = { userId: 'owner-p302', userName: 'Owner P302', userRole: 'owner' as const }
const SALESMAN = {
  userId: 'sales-p302',
  userName: 'Salesman P302',
  userRole: 'salesman' as const,
  permissions: new Set<string>(DEFAULT_SALESMAN_PERMISSIONS)
}

describe('Phase 30.2 — Remaining Functional Completion', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p302-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p302', OWNER.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('loads offline PNG brand logo as base64 data URI and ignores invalid custom logo files', () => {
    const { dir } = setup()
    // Falls back to bundled repo af-logo.png
    const bundled = loadBrandLogoDataUri(dir)
    expect(bundled).not.toBeNull()
    expect(bundled!.startsWith('data:image/png;base64,')).toBe(true)

    // Invalid (non-PNG) brand-logo.png in dataDir is safely skipped and falls back
    writeFileSync(join(dir, 'brand-logo.png'), 'not-a-valid-png-file')
    const fallback = loadBrandLogoDataUri(dir)
    expect(fallback).toBe(bundled)

    // Valid custom PNG header in dataDir takes precedence
    const tinyPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01])
    writeFileSync(join(dir, 'brand-logo.png'), tinyPng)
    const custom = loadBrandLogoDataUri(dir)
    expect(custom).toBe(`data:image/png;base64,${tinyPng.toString('base64')}`)
  })

  it('embeds offline logo in preview, generic ERP doc, sales invoice, customer statement, and factory statement HTML when showLogo is ON', () => {
    const fakeLogo = 'data:image/png;base64,iVBORw0KGgo='
    const withLogo = { ...DEFAULT_PRINT_SETTINGS, showLogo: true }
    const withoutLogo = { ...DEFAULT_PRINT_SETTINGS, showLogo: false }

    expect(buildSamplePreviewHtml(withLogo, fakeLogo)).toContain(fakeLogo)
    expect(buildSamplePreviewHtml(withoutLogo, fakeLogo)).not.toContain(fakeLogo)

    const docHtml = buildErpDocumentHtml(
      {
        title: 'Salary Payment Receipt',
        docRef: 'SPAY-000001',
        docDate: '2026-12-20',
        statusLabel: 'POSTED',
        subtitle: 'Employee: EMP-0001 — <script>alert(1)</script>',
        metaLines: ['Account: Cash Box — Main'],
        headers: ['Description', 'Amount'],
        numericCols: [1],
        rows: [['Monthly salary — تنخواہ', 'PKR 30,000']],
        totals: [{ label: 'Total Paid', value: 'PKR 30,000', emphasize: true }],
        paperSizeOverride: 'Thermal80mm',
        footerNote: 'شکریہ!'
      },
      withLogo,
      fakeLogo
    )
    expect(docHtml).toContain(fakeLogo)
    expect(docHtml).toContain('80mm auto')
    expect(docHtml).toContain('thead { display: table-header-group; }')
    expect(docHtml).toContain('POSTED')
    expect(docHtml).toContain('تنخواہ')
    expect(docHtml).toContain('شکریہ!')
    expect(docHtml).not.toContain('<script>alert(1)</script>')
    expect(docHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')

    const inv = {
      id: 1,
      draftNo: 'DRF-000001',
      invoiceNo: 'SINV-000001',
      status: 'approved',
      invoiceDate: '2026-12-20',
      customerId: 1,
      customerCode: 'CUS-0001',
      customerName: 'Test Customer',
      locationId: 1,
      locationCode: 'SHOP',
      subtotalGrossPaisa: 100000,
      lineDiscountTotalPaisa: 0,
      invoiceDiscountPaisa: 0,
      netTotalPaisa: 100000,
      lines: [
        {
          lineNo: 1,
          articleCode: 'AF-01',
          designName: 'Heel',
          colorName: 'Black',
          packingType: '6-pair',
          packetCount: 1,
          totalPairs: 6,
          unitRatePaisa: 16667,
          lineDiscountPaisa: 0,
          lineNetPaisa: 100000
        }
      ]
    } as unknown as SalesInvoiceRecord
    expect(buildSalesInvoiceHtml(inv, withLogo, fakeLogo)).toContain(fakeLogo)
    expect(buildSalesInvoiceHtml(inv, withoutLogo, fakeLogo)).not.toContain(fakeLogo)

    const custStmt = {
      customer: { customerCode: 'CUS-0001', name: 'Test Customer' },
      closingBalancePaisa: 50000,
      rows: []
    } as unknown as CustomerStatementResult
    expect(buildCustomerStatementHtml(custStmt, withLogo, fakeLogo)).toContain(fakeLogo)
    expect(buildCustomerStatementHtml(custStmt, withoutLogo, fakeLogo)).not.toContain(fakeLogo)

    const factStmt = {
      factory: { id: 1, code: 'FAC-001', name: 'Test Factory', contactPerson: 'Ali', phone: '0300' },
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      generatedAt: new Date().toISOString(),
      openingPayablePaisa: 0,
      openingAdvancePaisa: 0,
      closingPayablePaisa: 0,
      closingAdvancePaisa: 0,
      closingNetPositionPaisa: 0,
      periodPayableCreditPaisa: 0,
      periodPayableDebitPaisa: 0,
      periodAdvanceDebitPaisa: 0,
      periodAdvanceCreditPaisa: 0,
      pendingChequesPayablePaisa: 0,
      pendingChequesAdvancePaisa: 0,
      rows: []
    } as unknown as FactoryStatementResult
    expect(buildFactoryStatementHtml(factStmt, withLogo, fakeLogo)).toContain(fakeLogo)
    expect(buildFactoryStatementHtml(factStmt, withoutLogo, fakeLogo)).not.toContain(fakeLogo)
  })

  it('persists weekly & overtime payroll policy with Owner-only RBAC, Zod validation, and audit logging', () => {
    const { db, dir } = setup()
    expect(getPayrollPolicy(dir)).toEqual(DEFAULT_PAYROLL_POLICY)

    const saved = savePayrollPolicy(dir, db, {
      weeklyOffDay: 5,
      weeklyOffPaid: true,
      incompleteWeekPolicy: 'full_week',
      standardWorkHoursPerDay: 8,
      overtimeMultiplier: 1.5
    })
    expect(saved.weeklyOffDay).toBe(5)
    expect(saved.weeklyOffPaid).toBe(true)
    expect(saved.standardWorkHoursPerDay).toBe(8)
    expect(saved.overtimeMultiplier).toBe(1.5)

    const reloaded = getPayrollPolicy(dir)
    expect(reloaded.weeklyOffDay).toBe(5)
    expect(reloaded.incompleteWeekPolicy).toBe('full_week')
    expect(reloaded.overtimeMultiplier).toBe(1.5)

    const audits = db
      .prepare(`SELECT event_type FROM auth_audit_logs WHERE target_type = 'payroll_policy'`)
      .all() as Array<{ event_type: string }>
    expect(audits.map((a) => a.event_type)).toContain('staff.policy.updated')

    expect(() => PayrollPolicySchema.parse({ weeklyOffDay: 9 })).toThrow()
    expect(() => PayrollPolicySchema.parse({ standardWorkHoursPerDay: 0 })).toThrow()
    expect(() => PayrollPolicySchema.parse({ overtimeMultiplier: 10 })).toThrow()

    setSessionUserForTesting(SALESMAN, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    expect(() => getPayrollPolicy(dir)).toThrow(/Owner/i)
    expect(() =>
      savePayrollPolicy(dir, db, {
        weeklyOffDay: 0,
        weeklyOffPaid: false,
        incompleteWeekPolicy: 'daily_prorated',
        standardWorkHoursPerDay: null,
        overtimeMultiplier: null
      })
    ).toThrow(/Owner/i)
  })

  it('auto-calculates integer-paisa overtime in payroll draft when policy is configured and keeps manual 0 when unconfigured', () => {
    const { db, dir } = setup()
    // Monthly salary 24,000 PKR => daily rate = 24,000 / 30 = 800 PKR (80,000 paisa)
    // With 8 hrs/day => hourly rate = 100 PKR (10,000 paisa)
    // 120 OT min (2 hrs) @ 1.5x => 300 PKR (30,000 paisa)
    const emp = createEmployee(db, {
      fullName: 'Usman Tariq',
      cnic: '',
      phone: '0300-1112223',
      address: '',
      designation: 'Salesman',
      department: 'shop',
      joiningDate: '2026-11-01',
      payType: 'monthly',
      baseSalaryPkr: 24000,
      notes: ''
    })
    recordAttendance(db, {
      employeeId: emp.id,
      attendanceDate: '2026-12-05',
      status: 'present',
      lateMinutes: 0,
      overtimeMinutes: 120,
      notes: ''
    })

    // Unconfigured policy => overtimePaisa remains 0 for manual entry
    const unconfiguredRun = generatePayrollDraft(
      db,
      { periodYear: 2026, periodMonth: 12, notes: 'Unconfigured OT' },
      getPayrollPolicy(dir)
    )
    expect(unconfiguredRun.lines[0].overtimeMinutes).toBe(120)
    expect(unconfiguredRun.lines[0].overtimePaisa).toBe(0)

    // Configure policy and generate a draft for a distinct period (2026-11)
    // because SQLite enforces one active draft/approved payroll run per month
    recordAttendance(db, {
      employeeId: emp.id,
      attendanceDate: '2026-11-05',
      status: 'present',
      lateMinutes: 0,
      overtimeMinutes: 120,
      notes: ''
    })
    const policy = savePayrollPolicy(dir, db, {
      weeklyOffDay: 0,
      weeklyOffPaid: false,
      incompleteWeekPolicy: 'daily_prorated',
      standardWorkHoursPerDay: 8,
      overtimeMultiplier: 1.5
    })
    const configuredRun = generatePayrollDraft(
      db,
      { periodYear: 2026, periodMonth: 11, notes: 'Configured OT' },
      policy
    )
    expect(configuredRun.lines[0].overtimePaisa).toBe(30000)
    expect(configuredRun.lines[0].netPayablePaisa).toBe(2400000 + 30000)
  })
})
