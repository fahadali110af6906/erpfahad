<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { FinancialAccountRecord } from '../../../../shared/cashBank'
import { formatPaisaAsPkr } from '../../../../shared/factoryLedger'
import { buildUtf8Csv } from '../../../../shared/reports'
import type {
  AttendanceStatus,
  EmployeeDepartment,
  EmployeePaymentRecord,
  EmployeeRecord,
  EmployeeSalaryHistoryRecord,
  EmployeeStatementResult,
  EmployeeStatus,
  MonthlyAttendanceSummary,
  PayrollPolicyDto,
  PayrollRunLineRecord,
  PayrollRunRecord,
  PayType,
  StaffPayrollSettingsDto
} from '../../../../shared/staffPayroll'
import type { GenericPrintDocumentInput } from '../../../../shared/print'
import { useAuthStore } from '../../stores/authStore'

type StaffTab = 'employees' | 'attendance' | 'payroll' | 'payments' | 'statements'

const authStore = useAuthStore()
const activeTab = ref<StaffTab>('employees')
const loading = ref(false)
const busy = ref(false)
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

// Core data
const settings = ref<StaffPayrollSettingsDto | null>(null)
const employees = ref<EmployeeRecord[]>([])
const accounts = ref<FinancialAccountRecord[]>([])
const payrollRuns = ref<PayrollRunRecord[]>([])
const payments = ref<EmployeePaymentRecord[]>([])
const attendanceRows = ref<Array<{ employeeId: number; attendanceDate: string; status: AttendanceStatus; lateMinutes: number; overtimeMinutes: number; notes: string; id: number }>>([])
const monthlySummary = ref<MonthlyAttendanceSummary[]>([])

// Filters
const empSearch = ref('')
const empDeptFilter = ref<'all' | EmployeeDepartment>('all')
const empStatusFilter = ref<'all' | EmployeeStatus>('all')
const attDate = ref(new Date().toISOString().slice(0, 10))
const attYear = ref(new Date().getFullYear())
const attMonth = ref(new Date().getMonth() + 1)
const attEmpFilter = ref(0)
const payAdvEmpFilter = ref(0)
const payAdvFrom = ref('')
const payAdvTo = ref('')

// Settings form
const halfDayPctInput = ref<string>('')
const payrollPolicy = ref<PayrollPolicyDto | null>(null)
const policyForm = ref({
  weeklyOffDay: 0,
  weeklyOffPaid: false,
  incompleteWeekPolicy: 'daily_prorated' as 'daily_prorated' | 'full_week',
  standardWorkHoursPerDay: '' as string,
  overtimeMultiplier: '' as string
})

// Employee modal
const empModalOpen = ref(false)
const editingEmpId = ref<number | null>(null)
const empForm = ref({
  fullName: '',
  cnic: '',
  phone: '',
  address: '',
  designation: '',
  department: 'shop' as EmployeeDepartment,
  joiningDate: new Date().toISOString().slice(0, 10),
  payType: 'monthly' as PayType,
  baseSalaryPkr: 0,
  linkedUserId: '',
  notes: ''
})

// Salary history modal
const salaryTarget = ref<EmployeeRecord | null>(null)
const salaryHistory = ref<EmployeeSalaryHistoryRecord[]>([])
const salaryForm = ref({
  effectiveDate: new Date().toISOString().slice(0, 10),
  payType: 'monthly' as PayType,
  baseSalaryPkr: 0,
  reason: ''
})

// Attendance entry / correction
const attForm = ref({
  employeeId: 0,
  status: 'present' as AttendanceStatus,
  lateMinutes: 0,
  overtimeMinutes: 0,
  notes: ''
})
const correctTarget = ref<{ id: number; employeeId: number; attendanceDate: string; status: AttendanceStatus; lateMinutes: number; overtimeMinutes: number; notes: string } | null>(null)
const correctForm = ref({
  status: 'present' as AttendanceStatus,
  lateMinutes: 0,
  overtimeMinutes: 0,
  notes: '',
  reason: ''
})

// Payroll
const payYear = ref(new Date().getFullYear())
const payMonth = ref(new Date().getMonth() + 1)
const payNotes = ref('')
const activeRun = ref<PayrollRunRecord | null>(null)
const adjustLineTarget = ref<PayrollRunLineRecord | null>(null)
const adjustForm = ref({ overtimePkr: 0, bonusPkr: 0, deductionPkr: 0, advanceRecoveryPkr: 0, notes: '' })
const reverseRunTarget = ref<PayrollRunRecord | null>(null)
const reverseRunReason = ref('')

// Payments
const paymentForm = ref({
  employeeId: 0,
  payrollRunId: 0,
  paymentKind: 'salary' as 'salary' | 'advance',
  paymentDate: new Date().toISOString().slice(0, 10),
  amountPkr: 0,
  financialAccountId: 0,
  referenceNo: '',
  notes: '',
  idempotencyKey: crypto.randomUUID()
})
const reversePayTarget = ref<EmployeePaymentRecord | null>(null)
const reversePayReason = ref('')

// Statements
const stmtEmpId = ref(0)
const statement = ref<EmployeeStatementResult | null>(null)

const filteredEmployees = computed(() => {
  const q = empSearch.value.trim().toLowerCase()
  return employees.value.filter((e) => {
    if (empDeptFilter.value !== 'all' && e.department !== empDeptFilter.value) return false
    if (empStatusFilter.value !== 'all' && e.status !== empStatusFilter.value) return false
    if (!q) return true
    return (
      e.employeeCode.toLowerCase().includes(q) ||
      e.fullName.toLowerCase().includes(q) ||
      e.phone.toLowerCase().includes(q)
    )
  })
})

const attStats = computed(() => {
  const c = { total: employees.value.filter((e) => e.status === 'active').length, present: 0, absent: 0, half: 0, leave: 0, late: 0 }
  for (const r of attendanceRows.value) {
    if (r.status === 'present') c.present += 1
    else if (r.status === 'absent') c.absent += 1
    else if (r.status === 'half_day') c.half += 1
    else c.leave += 1
    if (r.lateMinutes > 0) c.late += 1
  }
  return c
})

function empName(id: number): string {
  const e = employees.value.find((x) => x.id === id)
  return e ? `${e.employeeCode} — ${e.fullName}` : `#${id}`
}

function acctName(id: number): string {
  const a = accounts.value.find((x) => x.id === id)
  return a ? `${a.code} — ${a.accountName}` : `#${id}`
}

const selectedPayEmp = computed(() => employees.value.find((e) => e.id === paymentForm.value.employeeId) ?? null)
const approvedRuns = computed(() => payrollRuns.value.filter((r) => r.status === 'approved'))

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const csv = buildUtf8Csv(headers, rows)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

async function loadAll(): Promise<void> {
  if (!window.afErp || !authStore.isOwner) return
  loading.value = true
  try {
    const [sRes, polRes, eRes, aRes, rRes, pRes, attRes, sumRes] = await Promise.all([
      window.afErp.staffPayroll.getSettings(),
      window.afErp.staffPayroll.getPolicy(),
      window.afErp.staffPayroll.listEmployees(),
      window.afErp.cashBank.listAccounts(),
      window.afErp.staffPayroll.listPayrollRuns(),
      window.afErp.staffPayroll.listPayments(),
      window.afErp.staffPayroll.listAttendanceByDate(attDate.value),
      window.afErp.staffPayroll.getMonthlyAttendanceSummary(attYear.value, attMonth.value)
    ])
    if (sRes?.ok && sRes.data) {
      settings.value = sRes.data
      halfDayPctInput.value = sRes.data.halfDayDeductionPct === null ? '' : String(sRes.data.halfDayDeductionPct)
    }
    if (polRes?.ok && polRes.data) {
      payrollPolicy.value = polRes.data
      policyForm.value = {
        weeklyOffDay: polRes.data.weeklyOffDay,
        weeklyOffPaid: polRes.data.weeklyOffPaid,
        incompleteWeekPolicy: polRes.data.incompleteWeekPolicy,
        standardWorkHoursPerDay:
          polRes.data.standardWorkHoursPerDay === null ? '' : String(polRes.data.standardWorkHoursPerDay),
        overtimeMultiplier:
          polRes.data.overtimeMultiplier === null ? '' : String(polRes.data.overtimeMultiplier)
      }
    }
    if (eRes?.ok && eRes.data) {
      employees.value = eRes.data
      const firstActive = eRes.data.find((x) => x.status === 'active') ?? eRes.data[0]
      if (!attForm.value.employeeId && firstActive) attForm.value.employeeId = firstActive.id
      if (!paymentForm.value.employeeId && firstActive) paymentForm.value.employeeId = firstActive.id
      if (!stmtEmpId.value && firstActive) stmtEmpId.value = firstActive.id
    }
    if (aRes?.ok && aRes.data) {
      accounts.value = aRes.data
      if (!paymentForm.value.financialAccountId && aRes.data[0]) paymentForm.value.financialAccountId = aRes.data[0].id
    }
    if (rRes?.ok && rRes.data) {
      payrollRuns.value = rRes.data
      if (activeRun.value) {
        activeRun.value = rRes.data.find((r) => r.id === activeRun.value?.id) ?? rRes.data[0] ?? null
      } else {
        activeRun.value = rRes.data[0] ?? null
      }
    }
    if (pRes?.ok && pRes.data) payments.value = pRes.data
    if (attRes?.ok && attRes.data) attendanceRows.value = attRes.data
    if (sumRes?.ok && sumRes.data) monthlySummary.value = sumRes.data
  } catch (err) {
    notice.value = { type: 'error', text: err instanceof Error ? err.message : 'Failed to load Staff & Payroll.' }
  } finally {
    loading.value = false
  }
}

async function saveHalfDaySetting(): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const val = halfDayPctInput.value.trim() === '' ? null : Number(halfDayPctInput.value)
    const res = await window.afErp?.staffPayroll.updateSettings({ halfDayDeductionPct: val })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Could not update half-day setting.' }
      return
    }
    settings.value = res.data
    notice.value = {
      type: 'success',
      text: val === null ? 'Half-day deduction reset to Unconfigured.' : `Half-day deduction set to ${val}%.`
    }
  } finally {
    busy.value = false
  }
}

async function savePolicySetting(): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const hrsRaw = policyForm.value.standardWorkHoursPerDay.trim()
    const multRaw = policyForm.value.overtimeMultiplier.trim()
    const res = await window.afErp?.staffPayroll.updatePolicy({
      weeklyOffDay: policyForm.value.weeklyOffDay,
      weeklyOffPaid: policyForm.value.weeklyOffPaid,
      incompleteWeekPolicy: policyForm.value.incompleteWeekPolicy,
      standardWorkHoursPerDay: hrsRaw === '' ? null : Number(hrsRaw),
      overtimeMultiplier: multRaw === '' ? null : Number(multRaw)
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Could not update payroll policy.' }
      return
    }
    payrollPolicy.value = res.data
    notice.value = { type: 'success', text: 'Weekly & overtime payroll policy saved.' }
  } finally {
    busy.value = false
  }
}

async function runDocPdf(doc: GenericPrintDocumentInput): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.print.exportDocumentPdf(doc)
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'PDF export failed.' }
      return
    }
    if (res.data?.saved) {
      notice.value = { type: 'success', text: `PDF saved: ${res.data.filePath}` }
    }
  } finally {
    busy.value = false
  }
}

async function runDocPrint(doc: GenericPrintDocumentInput): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.print.printDocument(doc, false)
    if (!res?.ok && !res?.data?.cancelled) {
      notice.value = { type: 'error', text: res?.error || 'Print failed.' }
    }
  } finally {
    busy.value = false
  }
}

function buildAttendanceReportDoc(): GenericPrintDocumentInput {
  return {
    title: 'Monthly Attendance Summary',
    docRef: `ATT-${attYear.value}-${String(attMonth.value).padStart(2, '0')}`,
    docDate: new Date().toISOString().slice(0, 10),
    subtitle: `Period: ${attYear.value}-${String(attMonth.value).padStart(2, '0')}`,
    headers: ['Employee', 'Present', 'Half-Day', 'Absent', 'Paid Leave', 'Unpaid Leave', 'Late (m)', 'OT (m)'],
    numericCols: [1, 2, 3, 4, 5, 6, 7],
    rows: filteredMonthlySummary.value.map((s) => [
      `${s.employeeCode} — ${s.fullName}`,
      s.presentDays,
      s.halfDays,
      s.absentDays,
      s.paidLeaveDays,
      s.unpaidLeaveDays,
      s.lateMinutes,
      s.overtimeMinutes
    ]),
    orientation: 'landscape',
    filename: `Attendance-Summary-${attYear.value}-${String(attMonth.value).padStart(2, '0')}`
  }
}

function buildPayrollSummaryDoc(): GenericPrintDocumentInput | null {
  if (!activeRun.value) return null
  const r = activeRun.value
  return {
    title: 'Payroll Run Summary',
    docRef: r.runNo,
    docDate: r.approvedAt ? r.approvedAt.slice(0, 10) : r.createdAt.slice(0, 10),
    statusLabel: r.status.toUpperCase(),
    subtitle: `Period: ${r.periodYear}-${String(r.periodMonth).padStart(2, '0')} · Fixed 30-day monthly divisor`,
    headers: ['Employee', 'Pay Type', 'P/H/A', 'Earned', 'Half Ded.', 'OT+Bonus', 'Ded.', 'Adv. Recv.', 'Net Payable'],
    numericCols: [3, 4, 5, 6, 7, 8],
    rows: r.lines.map((l) => [
      `${l.employeeCode} — ${l.fullName}`,
      l.payType,
      `${l.presentDays}/${l.halfDays}/${l.absentDays}`,
      formatPaisaAsPkr(l.earnedSalaryPaisa),
      formatPaisaAsPkr(l.halfDayDeductionPaisa),
      formatPaisaAsPkr(l.overtimePaisa + l.bonusPaisa),
      formatPaisaAsPkr(l.deductionPaisa),
      formatPaisaAsPkr(l.advanceRecoveryPaisa),
      formatPaisaAsPkr(l.netPayablePaisa)
    ]),
    totals: [
      { label: 'Total Gross Earned', value: formatPaisaAsPkr(r.totalGrossPaisa) },
      { label: 'Total Overtime', value: formatPaisaAsPkr(r.totalOvertimePaisa) },
      { label: 'Total Bonus', value: formatPaisaAsPkr(r.totalBonusPaisa) },
      { label: 'Total Deductions', value: formatPaisaAsPkr(r.totalDeductionPaisa) },
      { label: 'Total Advance Recovery', value: formatPaisaAsPkr(r.totalAdvanceRecoveryPaisa) },
      { label: 'Net Payable Total', value: formatPaisaAsPkr(r.totalNetPayablePaisa), emphasize: true }
    ],
    orientation: 'landscape',
    filename: `Payroll-${r.runNo}`
  }
}

function buildPaymentReceiptDoc(p: EmployeePaymentRecord): GenericPrintDocumentInput {
  return {
    title: p.paymentKind === 'salary' ? 'Salary Payment Receipt' : 'Employee Advance Receipt',
    docRef: p.paymentNo,
    docDate: p.paymentDate,
    statusLabel: p.status.toUpperCase(),
    metaLines: [
      `Employee: ${p.employeeCode} — ${p.fullName}`,
      `Account: ${acctName(p.financialAccountId)}`,
      p.referenceNo ? `Reference: ${p.referenceNo}` : '',
      p.notes ? `Notes: ${p.notes}` : ''
    ].filter(Boolean),
    headers: ['Description', 'Payment Type', 'Amount'],
    numericCols: [2],
    rows: [
      [
        p.paymentKind === 'salary' ? 'Salary disbursement' : 'Employee advance disbursement',
        p.paymentKind.toUpperCase(),
        formatPaisaAsPkr(p.amountPaisa)
      ]
    ],
    totals: [{ label: 'Total Paid', value: formatPaisaAsPkr(p.amountPaisa), emphasize: true }],
    footerNote: 'Employee signature: ___________________   Owner signature: ___________________',
    filename: `Receipt-${p.paymentNo}`
  }
}

function buildEmployeeStatementDoc(): GenericPrintDocumentInput | null {
  if (!statement.value) return null
  const s = statement.value
  return {
    title: 'Employee Account Statement',
    docRef: s.employee.employeeCode,
    docDate: new Date().toISOString().slice(0, 10),
    subtitle: `${s.employee.fullName} · ${s.employee.designation} (${s.employee.department})`,
    headers: ['Date', 'Bucket', 'Type', 'Dir', 'Amount', 'Ref', 'Description'],
    numericCols: [4],
    rows: s.entries.map((en) => [
      en.entryDate,
      en.bucket,
      en.entryType,
      en.direction,
      formatPaisaAsPkr(en.amountPaisa),
      en.sourceRef,
      en.description
    ]),
    totals: [
      { label: 'Salary Payable (Owed to Employee)', value: formatPaisaAsPkr(s.salaryPayableBalancePaisa), emphasize: true },
      { label: 'Advance Receivable (Owed by Employee)', value: formatPaisaAsPkr(s.advanceReceivableBalancePaisa) }
    ],
    orientation: 'landscape',
    filename: `Employee-Statement-${s.employee.employeeCode}`
  }
}

function openAddEmployee(): void {
  editingEmpId.value = null
  empForm.value = {
    fullName: '',
    cnic: '',
    phone: '',
    address: '',
    designation: '',
    department: 'shop',
    joiningDate: new Date().toISOString().slice(0, 10),
    payType: 'monthly',
    baseSalaryPkr: 0,
    linkedUserId: '',
    notes: ''
  }
  empModalOpen.value = true
}

function openEditEmployee(e: EmployeeRecord): void {
  editingEmpId.value = e.id
  empForm.value = {
    fullName: e.fullName,
    cnic: e.cnic,
    phone: e.phone,
    address: e.address,
    designation: e.designation,
    department: e.department,
    joiningDate: e.joiningDate,
    payType: e.payType,
    baseSalaryPkr: e.baseSalaryPaisa / 100,
    linkedUserId: e.linkedUserId ?? '',
    notes: e.notes
  }
  empModalOpen.value = true
}

async function submitEmployee(): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = editingEmpId.value
      ? await window.afErp?.staffPayroll.updateEmployee({
          id: editingEmpId.value,
          fullName: empForm.value.fullName,
          cnic: empForm.value.cnic,
          phone: empForm.value.phone,
          address: empForm.value.address,
          designation: empForm.value.designation,
          department: empForm.value.department,
          linkedUserId: empForm.value.linkedUserId.trim() || null,
          notes: empForm.value.notes
        })
      : await window.afErp?.staffPayroll.createEmployee({
          ...empForm.value,
          linkedUserId: empForm.value.linkedUserId.trim() || null
        })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Could not save employee.' }
      return
    }
    empModalOpen.value = false
    notice.value = { type: 'success', text: `Employee ${res.data?.employeeCode} saved.` }
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function archiveEmployee(e: EmployeeRecord): Promise<void> {
  busy.value = true
  try {
    const nextStatus: EmployeeStatus = e.status === 'active' ? 'inactive' : 'active'
    const res = await window.afErp?.staffPayroll.setEmployeeStatus({
      id: e.id,
      status: nextStatus,
      reason: nextStatus === 'inactive' ? 'Archived via UI' : 'Reactivated via UI'
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Status update failed.' }
      return
    }
    notice.value = { type: 'success', text: `${e.employeeCode} status changed to ${nextStatus}.` }
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function openSalaryHistory(e: EmployeeRecord): Promise<void> {
  salaryTarget.value = e
  salaryForm.value = {
    effectiveDate: new Date().toISOString().slice(0, 10),
    payType: e.payType,
    baseSalaryPkr: e.baseSalaryPaisa / 100,
    reason: ''
  }
  const res = await window.afErp?.staffPayroll.getSalaryHistory(e.id)
  if (res?.ok && res.data) salaryHistory.value = res.data
}

async function submitSalaryChange(): Promise<void> {
  if (!salaryTarget.value) return
  busy.value = true
  try {
    const res = await window.afErp?.staffPayroll.changeSalary({
      employeeId: salaryTarget.value.id,
      ...salaryForm.value
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Could not record salary change.' }
      return
    }
    notice.value = { type: 'success', text: 'Immutable salary history entry added.' }
    await openSalaryHistory(salaryTarget.value)
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function refreshAttendance(): Promise<void> {
  const [attRes, sumRes] = await Promise.all([
    window.afErp?.staffPayroll.listAttendanceByDate(attDate.value),
    window.afErp?.staffPayroll.getMonthlyAttendanceSummary(attYear.value, attMonth.value)
  ])
  if (attRes?.ok && attRes.data) attendanceRows.value = attRes.data
  if (sumRes?.ok && sumRes.data) monthlySummary.value = sumRes.data
}

async function submitAttendance(): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.staffPayroll.recordAttendance({
      employeeId: attForm.value.employeeId,
      attendanceDate: attDate.value,
      status: attForm.value.status,
      lateMinutes: attForm.value.lateMinutes,
      overtimeMinutes: attForm.value.overtimeMinutes,
      notes: attForm.value.notes
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Could not record attendance.' }
      return
    }
    attForm.value.notes = ''
    notice.value = { type: 'success', text: `Attendance recorded for ${attDate.value}.` }
    await refreshAttendance()
  } finally {
    busy.value = false
  }
}

function openCorrectAttendance(r: typeof attendanceRows.value[number]): void {
  correctTarget.value = r
  correctForm.value = {
    status: r.status,
    lateMinutes: r.lateMinutes,
    overtimeMinutes: r.overtimeMinutes,
    notes: r.notes,
    reason: ''
  }
}

async function submitCorrectAttendance(): Promise<void> {
  if (!correctTarget.value) return
  busy.value = true
  try {
    const res = await window.afErp?.staffPayroll.updateAttendance({
      id: correctTarget.value.id,
      ...correctForm.value
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Could not correct attendance.' }
      return
    }
    correctTarget.value = null
    notice.value = { type: 'success', text: 'Attendance corrected and audited.' }
    await refreshAttendance()
  } finally {
    busy.value = false
  }
}

async function generateDraft(replacesRunId?: number): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.staffPayroll.generatePayrollDraft({
      periodYear: payYear.value,
      periodMonth: payMonth.value,
      replacesRunId: replacesRunId ?? null,
      notes: payNotes.value
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Could not generate payroll draft.' }
      return
    }
    activeRun.value = res.data
    payNotes.value = ''
    notice.value = { type: 'success', text: `Draft ${res.data.runNo} generated (no financial postings yet).` }
    await loadAll()
  } finally {
    busy.value = false
  }
}

function openAdjustLine(l: PayrollRunLineRecord): void {
  adjustLineTarget.value = l
  adjustForm.value = {
    overtimePkr: l.overtimePaisa / 100,
    bonusPkr: l.bonusPaisa / 100,
    deductionPkr: l.deductionPaisa / 100,
    advanceRecoveryPkr: l.advanceRecoveryPaisa / 100,
    notes: l.notes
  }
}

async function submitAdjustLine(): Promise<void> {
  if (!activeRun.value || !adjustLineTarget.value) return
  busy.value = true
  try {
    const res = await window.afErp?.staffPayroll.adjustPayrollDraftLine({
      payrollRunId: activeRun.value.id,
      lineId: adjustLineTarget.value.id,
      ...adjustForm.value
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Adjustment failed.' }
      return
    }
    activeRun.value = res.data
    adjustLineTarget.value = null
    notice.value = { type: 'success', text: 'Draft payroll line recalculated.' }
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function approveRun(id: number): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.staffPayroll.approvePayrollRun(id)
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Approval failed.' }
      return
    }
    activeRun.value = res.data
    notice.value = { type: 'success', text: `Payroll ${res.data.runNo} approved and posted atomically.` }
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function confirmReverseRun(): Promise<void> {
  if (!reverseRunTarget.value) return
  busy.value = true
  try {
    const res = await window.afErp?.staffPayroll.reversePayrollRun({
      payrollRunId: reverseRunTarget.value.id,
      reason: reverseRunReason.value
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Reversal blocked.' }
      return
    }
    activeRun.value = res.data
    reverseRunTarget.value = null
    reverseRunReason.value = ''
    notice.value = { type: 'success', text: `Payroll ${res.data.runNo} reversed with immutable compensating entries.` }
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function submitPayment(): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.staffPayroll.recordPayment({
      employeeId: paymentForm.value.employeeId,
      payrollRunId: paymentForm.value.paymentKind === 'salary' && paymentForm.value.payrollRunId ? paymentForm.value.payrollRunId : null,
      paymentKind: paymentForm.value.paymentKind,
      paymentDate: paymentForm.value.paymentDate,
      amountPkr: paymentForm.value.amountPkr,
      financialAccountId: paymentForm.value.financialAccountId,
      referenceNo: paymentForm.value.referenceNo,
      notes: paymentForm.value.notes,
      idempotencyKey: paymentForm.value.idempotencyKey
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Payment failed.' }
      return
    }
    notice.value = { type: 'success', text: `Posted ${res.data.paymentNo} (${formatPaisaAsPkr(res.data.amountPaisa)}).` }
    paymentForm.value.amountPkr = 0
    paymentForm.value.referenceNo = ''
    paymentForm.value.notes = ''
    paymentForm.value.idempotencyKey = crypto.randomUUID()
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function confirmReversePayment(): Promise<void> {
  if (!reversePayTarget.value) return
  busy.value = true
  try {
    const res = await window.afErp?.staffPayroll.reversePayment({
      paymentId: reversePayTarget.value.id,
      reason: reversePayReason.value
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Payment reversal failed.' }
      return
    }
    reversePayTarget.value = null
    reversePayReason.value = ''
    notice.value = { type: 'success', text: 'Payment reversed with compensating entries.' }
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function loadStatement(): Promise<void> {
  if (!stmtEmpId.value) return
  const res = await window.afErp?.staffPayroll.getStatement(stmtEmpId.value)
  if (res?.ok && res.data) statement.value = res.data
}

function openEmployeeStatement(e: EmployeeRecord): void {
  stmtEmpId.value = e.id
  activeTab.value = 'statements'
  loadStatement()
}

function exportEmployeesCsv(): void {
  downloadCsv(
    'employees-report.csv',
    ['Code', 'Name', 'Phone', 'Department', 'Designation', 'Joining Date', 'Status', 'Pay Type', 'Base Salary (PKR)', 'Salary Payable (PKR)', 'Advance Receivable (PKR)'],
    employees.value.map((e) => [
      e.employeeCode, e.fullName, e.phone, e.department, e.designation, e.joiningDate, e.status,
      e.payType, (e.baseSalaryPaisa / 100).toFixed(2), (e.salaryPayableBalancePaisa / 100).toFixed(2),
      (e.advanceReceivableBalancePaisa / 100).toFixed(2)
    ])
  )
}

function payTypeRateLabel(payType: PayType, baseSalaryPaisa: number): string {
  const rate = formatPaisaAsPkr(baseSalaryPaisa)
  if (payType === 'monthly') return `${rate}/mo (÷30)`
  if (payType === 'weekly') return `${rate}/wk (÷7)`
  return `${rate}/day`
}

const filteredMonthlySummary = computed(() => {
  if (!attEmpFilter.value) return monthlySummary.value
  return monthlySummary.value.filter((s) => s.employeeId === attEmpFilter.value)
})

const filteredPayments = computed(() =>
  payments.value.filter((p) => {
    if (payAdvEmpFilter.value && p.employeeId !== payAdvEmpFilter.value) return false
    if (payAdvFrom.value && p.paymentDate < payAdvFrom.value) return false
    if (payAdvTo.value && p.paymentDate > payAdvTo.value) return false
    return true
  })
)

function exportAttendanceCsv(): void {
  const rows = filteredMonthlySummary.value.map((s) => {
    const emp = employees.value.find((e) => e.id === s.employeeId)
    return [
      s.employeeCode,
      s.fullName,
      emp?.department ?? '',
      `${s.periodYear}-${String(s.periodMonth).padStart(2, '0')}`,
      s.presentDays,
      s.absentDays,
      s.halfDays,
      s.paidLeaveDays,
      s.unpaidLeaveDays,
      s.lateMinutes,
      s.overtimeMinutes,
      s.recordedDays
    ]
  })
  downloadCsv(
    `attendance-${attYear.value}-${String(attMonth.value).padStart(2, '0')}.csv`,
    [
      'Employee Code',
      'Employee Name',
      'Department',
      'Period',
      'Present Days',
      'Absent Days',
      'Half Days',
      'Paid Leave Days',
      'Unpaid Leave Days',
      'Late Minutes',
      'Overtime Minutes',
      'Total Recorded Days'
    ],
    rows
  )
}

function exportPayrollSummaryCsv(): void {
  if (!activeRun.value) return
  const run = activeRun.value
  const period = `${run.periodYear}-${String(run.periodMonth).padStart(2, '0')}`
  const rows: Array<Array<string | number>> = run.lines.map((l) => {
    const emp = employees.value.find((e) => e.id === l.employeeId)
    return [
      period,
      run.runNo,
      run.status.toUpperCase(),
      l.employeeCode,
      l.fullName,
      emp?.department ?? '',
      l.payType,
      (l.baseSalaryPaisa / 100).toFixed(2),
      (l.earnedSalaryPaisa / 100).toFixed(2),
      (l.bonusPaisa / 100).toFixed(2),
      (l.overtimePaisa / 100).toFixed(2),
      ((l.deductionPaisa + l.halfDayDeductionPaisa) / 100).toFixed(2),
      (l.advanceRecoveryPaisa / 100).toFixed(2),
      ((l.earnedSalaryPaisa + l.bonusPaisa + l.overtimePaisa) / 100).toFixed(2),
      (l.netPayablePaisa / 100).toFixed(2),
      emp ? (emp.salaryPayableBalancePaisa / 100).toFixed(2) : '0.00',
      run.approvedAt ? run.approvedAt.slice(0, 10) : ''
    ]
  })
  rows.push([
    period,
    run.runNo,
    `TOTAL (${run.status.toUpperCase()})`,
    '',
    `${run.lines.length} employees`,
    '',
    '',
    '',
    (run.totalGrossPaisa / 100).toFixed(2),
    (run.totalBonusPaisa / 100).toFixed(2),
    (run.totalOvertimePaisa / 100).toFixed(2),
    (run.totalDeductionPaisa / 100).toFixed(2),
    (run.totalAdvanceRecoveryPaisa / 100).toFixed(2),
    ((run.totalGrossPaisa + run.totalBonusPaisa + run.totalOvertimePaisa) / 100).toFixed(2),
    (run.totalNetPayablePaisa / 100).toFixed(2),
    '',
    run.approvedAt ? run.approvedAt.slice(0, 10) : ''
  ])
  downloadCsv(
    `payroll-${run.runNo}-${run.status}.csv`,
    [
      'Period',
      'Run Number',
      'Status',
      'Employee Code',
      'Employee Name',
      'Department',
      'Pay Type',
      'Rate Snapshot (PKR)',
      'Base Earnings (PKR)',
      'Bonus (PKR)',
      'Overtime (PKR)',
      'Deductions (PKR)',
      'Advance Recovery (PKR)',
      'Gross Salary (PKR)',
      'Net Salary (PKR)',
      'Current Salary Payable Balance (PKR)',
      'Approval Date'
    ],
    rows
  )
}

function exportAdvancePaymentsCsv(): void {
  const rows = filteredPayments.value.map((p) => {
    const emp = employees.value.find((e) => e.id === p.employeeId)
    return [
      p.employeeCode,
      p.fullName,
      p.paymentDate,
      p.paymentNo,
      p.paymentKind,
      p.referenceNo || '',
      acctName(p.financialAccountId),
      p.paymentKind === 'advance' ? (p.amountPaisa / 100).toFixed(2) : '0.00',
      p.paymentKind === 'salary' ? (p.amountPaisa / 100).toFixed(2) : '0.00',
      emp ? (emp.advanceReceivableBalancePaisa / 100).toFixed(2) : '0.00',
      emp ? (emp.salaryPayableBalancePaisa / 100).toFixed(2) : '0.00',
      p.notes || '',
      p.status.toUpperCase()
    ]
  })
  downloadCsv(
    `employee-advances-payments.csv`,
    [
      'Employee Code',
      'Employee Name',
      'Date',
      'Payment No',
      'Type',
      'Reference',
      'Cash/Bank Account',
      'Advance Disbursed (PKR)',
      'Salary Paid (PKR)',
      'Advance Receivable Balance (PKR)',
      'Salary Payable Balance (PKR)',
      'Remarks',
      'Status'
    ],
    rows
  )
}

function exportSalaryHistoryCsv(): void {
  if (!salaryTarget.value) return
  downloadCsv(
    `salary-history-${salaryTarget.value.employeeCode}.csv`,
    ['Employee Code', 'Employee Name', 'Effective Date', 'Pay Type', 'Rate (PKR)', 'Reason', 'Approved By'],
    salaryHistory.value.map((h) => [
      salaryTarget.value!.employeeCode,
      salaryTarget.value!.fullName,
      h.effectiveDate,
      h.payType,
      (h.baseSalaryPaisa / 100).toFixed(2),
      h.reason,
      h.approvedByName
    ])
  )
}

function exportStatementCsv(): void {
  if (!statement.value) return
  downloadCsv(
    `statement-${statement.value.employee.employeeCode}.csv`,
    ['Date', 'Bucket', 'Type', 'Direction', 'Amount (PKR)', 'Ref', 'Description'],
    statement.value.entries.map((x) => [
      x.entryDate, x.bucket, x.entryType, x.direction, (x.amountPaisa / 100).toFixed(2), x.sourceRef, x.description
    ])
  )
}

onMounted(loadAll)
</script>

<template>
  <section v-if="!authStore.isOwner" class="sp-card" style="padding: 24px">
    <h3 style="margin: 0; color: #991b1b">Access Restricted — Owner Only</h3>
    <p class="small muted">Staff &amp; Payroll, attendance, salaries, and advances are strictly restricted to Owner accounts.</p>
  </section>

  <section v-else class="sp-hub">
    <div class="sp-header">
      <div>
        <h2 class="sp-title">Staff &amp; Payroll Management — عملہ اور تنخواہ</h2>
        <p class="sp-sub">Owner-only · Fixed 30-day monthly divisor · Two-bucket accounting (Salary Payable / Advance Receivable) · Reuses Cash &amp; Bank ledger</p>
      </div>
      <div class="sp-actions">
        <button type="button" class="sp-btn" :disabled="loading" @click="loadAll">{{ loading ? 'Refreshing...' : 'Refresh' }}</button>
        <button type="button" class="sp-btn sp-btn-primary" @click="openAddEmployee">+ Add Employee</button>
      </div>
    </div>

    <div v-if="notice" class="sp-alert" :class="notice.type === 'success' ? 'sp-ok' : 'sp-err'">{{ notice.text }}</div>

    <div class="sp-tabs" role="tablist">
      <button
        v-for="t in [
          { id: 'employees', label: `Employees (${employees.length})` },
          { id: 'attendance', label: 'Attendance & Leave' },
          { id: 'payroll', label: `Payroll Runs (${payrollRuns.length})` },
          { id: 'payments', label: `Advances & Payments (${payments.length})` },
          { id: 'statements', label: 'Statements & Reports' }
        ]" :key="t.id" type="button" role="tab" class="sp-tab" :class="{ active: activeTab === t.id }" @click="activeTab = t.id as StaffTab; if (t.id === 'statements') loadStatement()"
      >
        {{ t.label }}
      </button>
    </div>

    <!-- 1. EMPLOYEES -->
    <div v-if="activeTab === 'employees'" class="sp-card">
      <div class="sp-toolbar">
        <input v-model="empSearch" type="search" class="sp-input" placeholder="Search code, name, phone..." style="min-width: 240px" />
        <select v-model="empDeptFilter" class="sp-select">
          <option value="all">All Departments</option>
          <option value="shop">Shop</option>
          <option value="warehouse">Warehouse</option>
          <option value="office">Office</option>
          <option value="delivery">Delivery</option>
          <option value="other">Other</option>
        </select>
        <select v-model="empStatusFilter" class="sp-select">
          <option value="all">All Status</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="terminated">Terminated</option>
        </select>
        <button type="button" class="sp-btn" @click="exportEmployeesCsv">Export CSV</button>
      </div>

      <div v-if="filteredEmployees.length === 0" class="sp-empty">No employees found. Click <strong>+ Add Employee</strong> to register staff.</div>
      <div v-else class="sp-table-wrap">
        <table class="sp-table">
          <thead>
            <tr>
              <th>Code</th><th>Name</th><th>Dept / Role</th><th>Joining</th><th>Pay Type</th>
              <th class="num">Base Rate</th><th class="num">Salary Payable</th><th class="num">Advance Recv.</th>
              <th>Status</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="e in filteredEmployees" :key="e.id">
              <td class="mono fw">{{ e.employeeCode }}</td>
              <td><div class="fw">{{ e.fullName }}</div><div class="small muted">{{ e.phone || '—' }}</div></td>
              <td><div>{{ e.designation }}</div><div class="small muted">{{ e.department }}</div></td>
              <td>{{ e.joiningDate }}</td>
              <td>{{ e.payType }}</td>
              <td class="num">{{ formatPaisaAsPkr(e.baseSalaryPaisa) }}</td>
              <td class="num fw">{{ formatPaisaAsPkr(e.salaryPayableBalancePaisa) }}</td>
              <td class="num">{{ formatPaisaAsPkr(e.advanceReceivableBalancePaisa) }}</td>
              <td><span class="sp-badge" :class="`st-${e.status}`">{{ e.status }}</span></td>
              <td>
                <div class="sp-actions">
                  <button type="button" class="sp-btn sp-btn-sm" @click="openEditEmployee(e)">Edit</button>
                  <button type="button" class="sp-btn sp-btn-sm" @click="openSalaryHistory(e)">Salary</button>
                  <button type="button" class="sp-btn sp-btn-sm" @click="openEmployeeStatement(e)">Stmt</button>
                  <button type="button" class="sp-btn sp-btn-sm" @click="archiveEmployee(e)">{{ e.status === 'active' ? 'Archive' : 'Activate' }}</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 2. ATTENDANCE -->
    <div v-else-if="activeTab === 'attendance'" class="sp-card">
      <div class="sp-kpis">
        <div class="sp-kpi"><span>Active Staff</span><strong>{{ attStats.total }}</strong></div>
        <div class="sp-kpi"><span>Present</span><strong>{{ attStats.present }}</strong></div>
        <div class="sp-kpi"><span>Absent</span><strong>{{ attStats.absent }}</strong></div>
        <div class="sp-kpi"><span>Half-Day</span><strong>{{ attStats.half }}</strong></div>
        <div class="sp-kpi"><span>Leave</span><strong>{{ attStats.leave }}</strong></div>
        <div class="sp-kpi"><span>Late</span><strong>{{ attStats.late }}</strong></div>
      </div>

      <div class="sp-grid-5">
        <div class="sp-field"><label>Date</label><input v-model="attDate" type="date" class="sp-input" @change="refreshAttendance" /></div>
        <div class="sp-field"><label>Employee</label><select v-model.number="attForm.employeeId" class="sp-select"><option v-for="e in employees.filter(x => x.status === 'active')" :key="e.id" :value="e.id">{{ e.employeeCode }} — {{ e.fullName }}</option></select></div>
        <div class="sp-field"><label>Status</label><select v-model="attForm.status" class="sp-select"><option value="present">Present</option><option value="absent">Absent</option><option value="half_day">Half Day</option><option value="paid_leave">Paid Leave</option><option value="unpaid_leave">Unpaid Leave</option></select></div>
        <div class="sp-field"><label>Late / OT (min)</label><div style="display:flex;gap:4px"><input v-model.number="attForm.lateMinutes" type="number" min="0" class="sp-input" style="width:65px" placeholder="Late" /><input v-model.number="attForm.overtimeMinutes" type="number" min="0" class="sp-input" style="width:65px" placeholder="OT" /></div></div>
        <div class="sp-field" style="justify-content:flex-end"><button type="button" class="sp-btn sp-btn-primary" :disabled="busy || !attForm.employeeId" @click="submitAttendance">Save Attendance</button></div>
      </div>

      <div class="sp-table-wrap">
        <table class="sp-table">
          <thead><tr><th>Employee</th><th>Date</th><th>Status</th><th>Late</th><th>OT</th><th>Notes</th><th>Action</th></tr></thead>
          <tbody>
            <tr v-if="attendanceRows.length === 0"><td colspan="7" class="sp-empty">No attendance recorded for {{ attDate }}.</td></tr>
            <tr v-for="r in attendanceRows" :key="r.id">
              <td class="fw">{{ empName(r.employeeId) }}</td>
              <td>{{ r.attendanceDate }}</td>
              <td><span class="sp-badge">{{ r.status }}</span></td>
              <td>{{ r.lateMinutes }}m</td>
              <td>{{ r.overtimeMinutes }}m</td>
              <td>{{ r.notes || '—' }}</td>
              <td><button type="button" class="sp-btn sp-btn-sm" @click="openCorrectAttendance(r)">Correct</button></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="sp-toolbar" style="margin-top:8px">
        <h4 style="margin:0">Monthly Summary</h4>
        <input v-model.number="attYear" type="number" class="sp-input" style="width:80px" @change="refreshAttendance" />
        <select v-model.number="attMonth" class="sp-select" @change="refreshAttendance"><option v-for="m in 12" :key="m" :value="m">Month {{ m }}</option></select>
        <select v-model.number="attEmpFilter" class="sp-select"><option :value="0">All Employees</option><option v-for="e in employees" :key="e.id" :value="e.id">{{ e.employeeCode }} — {{ e.fullName }}</option></select>
        <button type="button" class="sp-btn" @click="exportAttendanceCsv">Export Attendance CSV</button>
        <button type="button" class="sp-btn" :disabled="busy" @click="runDocPdf(buildAttendanceReportDoc())">Export PDF</button>
        <button type="button" class="sp-btn" :disabled="busy" @click="runDocPrint(buildAttendanceReportDoc())">Print</button>
      </div>
      <div class="sp-table-wrap">
        <table class="sp-table">
          <thead><tr><th>Employee</th><th>Present</th><th>Half-Day</th><th>Absent</th><th>Paid Leave</th><th>Unpaid Leave</th><th>Late (m)</th><th>OT (m)</th></tr></thead>
          <tbody>
            <tr v-if="filteredMonthlySummary.length === 0"><td colspan="8" class="sp-empty">No matching attendance records.</td></tr>
            <tr v-for="s in filteredMonthlySummary" :key="s.employeeId">
              <td class="fw">{{ s.employeeCode }} — {{ s.fullName }}</td>
              <td>{{ s.presentDays }}</td><td>{{ s.halfDays }}</td><td>{{ s.absentDays }}</td>
              <td>{{ s.paidLeaveDays }}</td><td>{{ s.unpaidLeaveDays }}</td><td>{{ s.lateMinutes }}</td><td>{{ s.overtimeMinutes }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 3. PAYROLL RUNS -->
    <div v-else-if="activeTab === 'payroll'" class="sp-card">
      <div class="sp-alert" :class="settings?.halfDayDeductionPct === null ? 'sp-warn' : 'sp-ok'" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div>
          <strong>Half-Day Deduction Setting:</strong>
          {{ settings?.halfDayDeductionPct === null ? 'UNCONFIGURED (approval blocked if half-days exist)' : `${settings?.halfDayDeductionPct}% of daily rate` }}
          · Monthly divisor fixed at <strong>30 days</strong>.
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          <input v-model="halfDayPctInput" type="number" min="0" max="100" step="0.5" placeholder="e.g. 50" class="sp-input" style="width:90px" />
          <button type="button" class="sp-btn sp-btn-sm" :disabled="busy" @click="saveHalfDaySetting">Save Rate</button>
        </div>
      </div>

      <div class="sp-alert sp-ok" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:12px">
          <strong>Weekly &amp; Overtime Policy:</strong>
          Auto-OT is {{ policyForm.standardWorkHoursPerDay && policyForm.overtimeMultiplier ? `${policyForm.standardWorkHoursPerDay}h/day × ${policyForm.overtimeMultiplier}x` : 'Manual (unconfigured)' }}
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
          <select v-model.number="policyForm.weeklyOffDay" class="sp-select" style="height:28px;font-size:11px" title="Weekly off day">
            <option :value="0">Off: Sun</option>
            <option :value="1">Off: Mon</option>
            <option :value="2">Off: Tue</option>
            <option :value="3">Off: Wed</option>
            <option :value="4">Off: Thu</option>
            <option :value="5">Off: Fri</option>
            <option :value="6">Off: Sat</option>
          </select>
          <label style="font-size:11px;display:flex;align-items:center;gap:4px">
            <input v-model="policyForm.weeklyOffPaid" type="checkbox" /> Paid Off
          </label>
          <select v-model="policyForm.incompleteWeekPolicy" class="sp-select" style="height:28px;font-size:11px">
            <option value="daily_prorated">Incomplete Week: Daily Prorated</option>
            <option value="full_week">Incomplete Week: Full Week</option>
          </select>
          <input v-model="policyForm.standardWorkHoursPerDay" type="number" min="1" max="24" step="0.5" placeholder="Hrs/day" class="sp-input" style="width:74px;height:28px" title="Standard work hours per day" />
          <input v-model="policyForm.overtimeMultiplier" type="number" min="0.5" max="5" step="0.1" placeholder="OT x" class="sp-input" style="width:68px;height:28px" title="Overtime multiplier (e.g. 1.5)" />
          <button type="button" class="sp-btn sp-btn-sm" :disabled="busy" @click="savePolicySetting">Save Policy</button>
        </div>
      </div>

      <div class="sp-toolbar">
        <input v-model.number="payYear" type="number" class="sp-input" style="width:85px" />
        <select v-model.number="payMonth" class="sp-select"><option v-for="m in 12" :key="m" :value="m">Month {{ m }}</option></select>
        <input v-model="payNotes" type="text" class="sp-input" placeholder="Optional run notes..." style="flex:1;min-width:180px" />
        <button type="button" class="sp-btn sp-btn-primary" :disabled="busy" @click="generateDraft()">Generate Draft</button>
      </div>

      <div class="sp-table-wrap">
        <table class="sp-table">
          <thead><tr><th>Run #</th><th>Period</th><th>Status</th><th class="num">Gross</th><th class="num">Ded.</th><th class="num">Adv. Recv.</th><th class="num">Net Payable</th><th>Actions</th></tr></thead>
          <tbody>
            <tr v-if="payrollRuns.length === 0"><td colspan="8" class="sp-empty">No payroll runs yet.</td></tr>
            <tr v-for="r in payrollRuns" :key="r.id" :style="activeRun?.id === r.id ? 'background:#f0fdfa' : ''">
              <td class="mono fw">{{ r.runNo }}</td>
              <td>{{ r.periodYear }}-{{ String(r.periodMonth).padStart(2, '0') }}</td>
              <td><span class="sp-badge" :class="`st-${r.status}`">{{ r.status }}</span></td>
              <td class="num">{{ formatPaisaAsPkr(r.totalGrossPaisa) }}</td>
              <td class="num">{{ formatPaisaAsPkr(r.totalDeductionPaisa) }}</td>
              <td class="num">{{ formatPaisaAsPkr(r.totalAdvanceRecoveryPaisa) }}</td>
              <td class="num fw">{{ formatPaisaAsPkr(r.totalNetPayablePaisa) }}</td>
              <td>
                <div class="sp-actions">
                  <button type="button" class="sp-btn sp-btn-sm" @click="activeRun = r">View</button>
                  <button v-if="r.status === 'draft'" type="button" class="sp-btn sp-btn-sm sp-btn-success" @click="approveRun(r.id)">Approve</button>
                  <button v-if="r.status === 'approved'" type="button" class="sp-btn sp-btn-sm sp-btn-danger" @click="reverseRunTarget = r; reverseRunReason = ''">Reverse</button>
                  <button v-if="r.status === 'reversed'" type="button" class="sp-btn sp-btn-sm sp-btn-primary" @click="payYear = r.periodYear; payMonth = r.periodMonth; generateDraft(r.id)">Replace</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="activeRun" class="sp-table-wrap" style="margin-top:8px">
        <div style="padding:8px 10px;background:#f8fafc;border-bottom:1px solid #dde3ea;font-size:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <span><strong>{{ activeRun.runNo }}</strong> ({{ activeRun.status.toUpperCase() }}) — {{ activeRun.lines.length }} employee(s)</span>
          <div class="sp-actions">
            <button type="button" class="sp-btn sp-btn-sm" @click="exportPayrollSummaryCsv">Export Payroll CSV</button>
            <button type="button" class="sp-btn sp-btn-sm" :disabled="busy" @click="() => { const d = buildPayrollSummaryDoc(); if (d) runDocPdf(d) }">Export PDF</button>
            <button type="button" class="sp-btn sp-btn-sm" :disabled="busy" @click="() => { const d = buildPayrollSummaryDoc(); if (d) runDocPrint(d) }">Print</button>
          </div>
        </div>
        <table class="sp-table">
          <thead><tr><th>Employee</th><th>Rate Snapshot</th><th>P/H/A</th><th class="num">Earned</th><th class="num">Half Ded.</th><th class="num">OT+Bonus</th><th class="num">Ded.</th><th class="num">Adv. Recv.</th><th class="num">Net</th><th></th></tr></thead>
          <tbody>
            <tr v-for="l in activeRun.lines" :key="l.id">
              <td class="fw">{{ l.employeeCode }} — {{ l.fullName }}</td>
              <td class="small">{{ payTypeRateLabel(l.payType, l.baseSalaryPaisa) }}</td>
              <td>{{ l.presentDays }}/{{ l.halfDays }}/{{ l.absentDays }}</td>
              <td class="num">{{ formatPaisaAsPkr(l.earnedSalaryPaisa) }}</td>
              <td class="num">{{ formatPaisaAsPkr(l.halfDayDeductionPaisa) }}</td>
              <td class="num">{{ formatPaisaAsPkr(l.overtimePaisa + l.bonusPaisa) }}</td>
              <td class="num">{{ formatPaisaAsPkr(l.deductionPaisa) }}</td>
              <td class="num">{{ formatPaisaAsPkr(l.advanceRecoveryPaisa) }}</td>
              <td class="num fw">{{ formatPaisaAsPkr(l.netPayablePaisa) }}</td>
              <td><button v-if="activeRun.status === 'draft'" type="button" class="sp-btn sp-btn-sm" @click="openAdjustLine(l)">Adjust</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 4. ADVANCES & SALARY PAYMENTS -->
    <div v-else-if="activeTab === 'payments'" class="sp-card">
      <div class="sp-grid-4">
        <div class="sp-field"><label>Employee</label><select v-model.number="paymentForm.employeeId" class="sp-select"><option v-for="e in employees" :key="e.id" :value="e.id">{{ e.employeeCode }} — {{ e.fullName }}</option></select></div>
        <div class="sp-field"><label>Type</label><select v-model="paymentForm.paymentKind" class="sp-select"><option value="salary">Salary Payment</option><option value="advance">Advance Disbursement</option></select></div>
        <div class="sp-field"><label>Cash / Bank Account</label><select v-model.number="paymentForm.financialAccountId" class="sp-select"><option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.code }} — {{ a.accountName }} ({{ formatPaisaAsPkr(a.balancePaisa) }})</option></select></div>
        <div class="sp-field"><label>Date</label><input v-model="paymentForm.paymentDate" type="date" class="sp-input" /></div>
        <div class="sp-field"><label>Amount (PKR)</label><input v-model.number="paymentForm.amountPkr" type="number" min="1" step="0.01" class="sp-input" /></div>
        <div v-if="paymentForm.paymentKind === 'salary'" class="sp-field"><label>Linked Payroll Run (optional)</label><select v-model.number="paymentForm.payrollRunId" class="sp-select"><option :value="0">General Salary Payable</option><option v-for="r in approvedRuns" :key="r.id" :value="r.id">{{ r.runNo }}</option></select></div>
        <div class="sp-field"><label>Reference #</label><input v-model="paymentForm.referenceNo" type="text" class="sp-input" placeholder="e.g. CHQ-101 / CASH" /></div>
        <div class="sp-field"><label>Notes</label><input v-model="paymentForm.notes" type="text" class="sp-input" /></div>
      </div>

      <div v-if="selectedPayEmp" class="sp-alert sp-ok" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <span><strong>{{ selectedPayEmp.fullName }}</strong> — Salary Payable: <strong>{{ formatPaisaAsPkr(selectedPayEmp.salaryPayableBalancePaisa) }}</strong> | Advance Receivable: <strong>{{ formatPaisaAsPkr(selectedPayEmp.advanceReceivableBalancePaisa) }}</strong></span>
        <button type="button" class="sp-btn sp-btn-primary" :disabled="busy || !paymentForm.amountPkr" @click="submitPayment">Post Payment</button>
      </div>

      <div class="sp-toolbar">
        <select v-model.number="payAdvEmpFilter" class="sp-select"><option :value="0">All Employees</option><option v-for="e in employees" :key="e.id" :value="e.id">{{ e.employeeCode }} — {{ e.fullName }}</option></select>
        <input v-model="payAdvFrom" type="date" class="sp-input" title="From date" />
        <input v-model="payAdvTo" type="date" class="sp-input" title="To date" />
        <button type="button" class="sp-btn" @click="exportAdvancePaymentsCsv">Export Advances &amp; Payments CSV</button>
      </div>

      <div class="sp-table-wrap">
        <table class="sp-table">
          <thead><tr><th>No.</th><th>Date</th><th>Employee</th><th>Kind</th><th>Account</th><th>Ref</th><th class="num">Amount</th><th>Status</th><th></th></tr></thead>
          <tbody>
            <tr v-if="filteredPayments.length === 0"><td colspan="9" class="sp-empty">No matching employee payments.</td></tr>
            <tr v-for="p in filteredPayments" :key="p.id">
              <td class="mono fw">{{ p.paymentNo }}</td>
              <td>{{ p.paymentDate }}</td>
              <td>{{ p.employeeCode }} — {{ p.fullName }}</td>
              <td>{{ p.paymentKind }}</td>
              <td>{{ acctName(p.financialAccountId) }}</td>
              <td class="mono">{{ p.referenceNo || '—' }}</td>
              <td class="num fw">{{ formatPaisaAsPkr(p.amountPaisa) }}</td>
              <td><span class="sp-badge" :class="`st-${p.status}`">{{ p.status }}</span></td>
              <td>
                <div class="sp-actions">
                  <button type="button" class="sp-btn sp-btn-sm" :disabled="busy" @click="runDocPdf(buildPaymentReceiptDoc(p))">PDF</button>
                  <button type="button" class="sp-btn sp-btn-sm" :disabled="busy" @click="runDocPrint(buildPaymentReceiptDoc(p))">Print</button>
                  <button v-if="p.status === 'posted'" type="button" class="sp-btn sp-btn-sm sp-btn-danger" @click="reversePayTarget = p; reversePayReason = ''">Reverse</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 5. STATEMENTS & REPORTS -->
    <div v-else class="sp-card">
      <div class="sp-toolbar">
        <select v-model.number="stmtEmpId" class="sp-select" style="min-width:260px" @change="loadStatement"><option v-for="e in employees" :key="e.id" :value="e.id">{{ e.employeeCode }} — {{ e.fullName }}</option></select>
        <button type="button" class="sp-btn" @click="loadStatement">Load Statement</button>
        <button type="button" class="sp-btn" :disabled="!statement" @click="exportStatementCsv">Export Statement CSV</button>
        <button type="button" class="sp-btn" :disabled="!statement || busy" @click="() => { const d = buildEmployeeStatementDoc(); if (d) runDocPdf(d) }">Export PDF</button>
        <button type="button" class="sp-btn" :disabled="!statement || busy" @click="() => { const d = buildEmployeeStatementDoc(); if (d) runDocPrint(d) }">Print</button>
      </div>

      <div v-if="statement" class="sp-kpis">
        <div class="sp-kpi"><span>Salary Payable (Owed to Employee)</span><strong>{{ formatPaisaAsPkr(statement.salaryPayableBalancePaisa) }}</strong></div>
        <div class="sp-kpi"><span>Advance Receivable (Owed by Employee)</span><strong>{{ formatPaisaAsPkr(statement.advanceReceivableBalancePaisa) }}</strong></div>
        <div class="sp-kpi"><span>Total Entries</span><strong>{{ statement.entries.length }}</strong></div>
      </div>

      <div v-if="statement" class="sp-table-wrap">
        <table class="sp-table">
          <thead><tr><th>Date</th><th>Bucket</th><th>Type</th><th>Dir</th><th class="num">Amount</th><th>Ref</th><th>Description</th></tr></thead>
          <tbody>
            <tr v-if="statement.entries.length === 0"><td colspan="7" class="sp-empty">No ledger entries yet.</td></tr>
            <tr v-for="en in statement.entries" :key="en.id">
              <td>{{ en.entryDate }}</td>
              <td><span class="sp-badge">{{ en.bucket }}</span></td>
              <td>{{ en.entryType }}</td>
              <td class="mono">{{ en.direction }}</td>
              <td class="num fw">{{ formatPaisaAsPkr(en.amountPaisa) }}</td>
              <td class="mono">{{ en.sourceRef }}</td>
              <td>{{ en.description }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MODALS -->
    <div v-if="empModalOpen" class="modal-backdrop" @click.self="empModalOpen = false">
      <div class="modal-card sp-modal">
        <h3 style="margin:0 0 8px">{{ editingEmpId ? 'Edit Employee' : 'Register New Employee' }}</h3>
        <div class="sp-grid-2">
          <div class="sp-field"><label>Full Name *</label><input v-model="empForm.fullName" class="sp-input" /></div>
          <div class="sp-field"><label>Designation *</label><input v-model="empForm.designation" class="sp-input" /></div>
          <div class="sp-field"><label>Mobile</label><input v-model="empForm.phone" class="sp-input" /></div>
          <div class="sp-field"><label>CNIC (optional)</label><input v-model="empForm.cnic" class="sp-input" /></div>
          <div class="sp-field"><label>Department</label><select v-model="empForm.department" class="sp-select"><option value="shop">Shop</option><option value="warehouse">Warehouse</option><option value="office">Office</option><option value="delivery">Delivery</option><option value="other">Other</option></select></div>
          <div v-if="!editingEmpId" class="sp-field"><label>Joining Date *</label><input v-model="empForm.joiningDate" type="date" class="sp-input" /></div>
          <div v-if="!editingEmpId" class="sp-field"><label>Pay Type</label><select v-model="empForm.payType" class="sp-select"><option value="monthly">Monthly (30-day divisor)</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></div>
          <div v-if="!editingEmpId" class="sp-field"><label>Base Salary / Rate (PKR)</label><input v-model.number="empForm.baseSalaryPkr" type="number" min="0" class="sp-input" /></div>
          <div class="sp-field"><label>Linked ERP User ID (optional)</label><input v-model="empForm.linkedUserId" class="sp-input" /></div>
          <div class="sp-field"><label>Address</label><input v-model="empForm.address" class="sp-input" /></div>
        </div>
        <div class="sp-modal-actions"><button type="button" class="sp-btn" @click="empModalOpen = false">Cancel</button><button type="button" class="sp-btn sp-btn-primary" :disabled="busy" @click="submitEmployee">Save</button></div>
      </div>
    </div>

    <div v-if="salaryTarget" class="modal-backdrop" @click.self="salaryTarget = null">
      <div class="modal-card sp-modal">
        <h3 style="margin:0 0 8px">Salary History — {{ salaryTarget.employeeCode }} ({{ salaryTarget.fullName }})</h3>
        <div class="sp-grid-4">
          <div class="sp-field"><label>Effective Date *</label><input v-model="salaryForm.effectiveDate" type="date" class="sp-input" /></div>
          <div class="sp-field"><label>Pay Type</label><select v-model="salaryForm.payType" class="sp-select"><option value="monthly">Monthly</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></div>
          <div class="sp-field"><label>Rate (PKR)</label><input v-model.number="salaryForm.baseSalaryPkr" type="number" min="0" class="sp-input" /></div>
          <div class="sp-field"><label>Reason *</label><input v-model="salaryForm.reason" class="sp-input" /></div>
        </div>
        <div style="text-align:end;margin:8px 0"><button type="button" class="sp-btn sp-btn-primary" :disabled="busy" @click="submitSalaryChange">Add Salary Change</button></div>
        <div class="sp-table-wrap">
          <table class="sp-table">
            <thead><tr><th>Effective</th><th>Type</th><th class="num">Rate</th><th>Reason</th><th>By</th></tr></thead>
            <tbody><tr v-for="h in salaryHistory" :key="h.id"><td>{{ h.effectiveDate }}</td><td>{{ h.payType }}</td><td class="num fw">{{ formatPaisaAsPkr(h.baseSalaryPaisa) }}</td><td>{{ h.reason }}</td><td>{{ h.approvedByName }}</td></tr></tbody>
          </table>
        </div>
        <div class="sp-modal-actions"><button type="button" class="sp-btn" @click="exportSalaryHistoryCsv">Export CSV</button><button type="button" class="sp-btn" @click="salaryTarget = null">Close</button></div>
      </div>
    </div>

    <div v-if="correctTarget" class="modal-backdrop" @click.self="correctTarget = null">
      <div class="modal-card sp-modal-sm">
        <h3 style="margin:0 0 8px">Correct Attendance ({{ correctTarget.attendanceDate }})</h3>
        <div class="sp-field"><label>Status</label><select v-model="correctForm.status" class="sp-select"><option value="present">Present</option><option value="absent">Absent</option><option value="half_day">Half Day</option><option value="paid_leave">Paid Leave</option><option value="unpaid_leave">Unpaid Leave</option></select></div>
        <div class="sp-grid-2"><div class="sp-field"><label>Late (m)</label><input v-model.number="correctForm.lateMinutes" type="number" min="0" class="sp-input" /></div><div class="sp-field"><label>OT (m)</label><input v-model.number="correctForm.overtimeMinutes" type="number" min="0" class="sp-input" /></div></div>
        <div class="sp-field"><label>Correction Reason *</label><input v-model="correctForm.reason" class="sp-input" placeholder="Min 3 chars" /></div>
        <div class="sp-modal-actions"><button type="button" class="sp-btn" @click="correctTarget = null">Cancel</button><button type="button" class="sp-btn sp-btn-primary" :disabled="busy" @click="submitCorrectAttendance">Save Correction</button></div>
      </div>
    </div>

    <div v-if="adjustLineTarget" class="modal-backdrop" @click.self="adjustLineTarget = null">
      <div class="modal-card sp-modal-sm">
        <h3 style="margin:0 0 8px">Adjust Draft — {{ adjustLineTarget.fullName }}</h3>
        <div class="sp-grid-2">
          <div class="sp-field"><label>Overtime (PKR)</label><input v-model.number="adjustForm.overtimePkr" type="number" min="0" class="sp-input" /></div>
          <div class="sp-field"><label>Bonus (PKR)</label><input v-model.number="adjustForm.bonusPkr" type="number" min="0" class="sp-input" /></div>
          <div class="sp-field"><label>Deduction (PKR)</label><input v-model.number="adjustForm.deductionPkr" type="number" min="0" class="sp-input" /></div>
          <div class="sp-field"><label>Advance Recovery (PKR)</label><input v-model.number="adjustForm.advanceRecoveryPkr" type="number" min="0" class="sp-input" /></div>
        </div>
        <div class="sp-modal-actions"><button type="button" class="sp-btn" @click="adjustLineTarget = null">Cancel</button><button type="button" class="sp-btn sp-btn-primary" :disabled="busy" @click="submitAdjustLine">Recalculate</button></div>
      </div>
    </div>

    <div v-if="reverseRunTarget" class="modal-backdrop" @click.self="reverseRunTarget = null">
      <div class="modal-card sp-modal-sm">
        <h3 style="margin:0 0 8px">Reverse Payroll {{ reverseRunTarget.runNo }}</h3>
        <p class="small muted">Active posted salary payments linked to this run must be reversed first.</p>
        <input v-model="reverseRunReason" class="sp-input" placeholder="Reason (min 5 chars)..." />
        <div class="sp-modal-actions"><button type="button" class="sp-btn" @click="reverseRunTarget = null">Cancel</button><button type="button" class="sp-btn sp-btn-danger" :disabled="busy" @click="confirmReverseRun">Confirm Reversal</button></div>
      </div>
    </div>

    <div v-if="reversePayTarget" class="modal-backdrop" @click.self="reversePayTarget = null">
      <div class="modal-card sp-modal-sm">
        <h3 style="margin:0 0 8px">Reverse Payment {{ reversePayTarget.paymentNo }}</h3>
        <input v-model="reversePayReason" class="sp-input" placeholder="Reason (min 5 chars)..." />
        <div class="sp-modal-actions"><button type="button" class="sp-btn" @click="reversePayTarget = null">Cancel</button><button type="button" class="sp-btn sp-btn-danger" :disabled="busy" @click="confirmReversePayment">Confirm Reversal</button></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.sp-hub { display: flex; flex-direction: column; gap: 10px; }
.sp-header { background: #fff; border: 1px solid #dde3ea; border-radius: 10px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.sp-title { margin: 0; font-size: 15px; font-weight: 800; color: #111827; }
.sp-sub { margin: 2px 0 0; font-size: 11px; color: #526071; }
.sp-tabs { display: flex; gap: 6px; border-bottom: 2px solid #dde3ea; flex-wrap: wrap; }
.sp-tab { padding: 7px 14px; border: 1px solid #dde3ea; border-bottom: none; border-radius: 7px 7px 0 0; background: #f3f4f8; color: #526071; font-size: 12px; font-weight: 700; cursor: pointer; }
.sp-tab.active { background: #fff; color: #111827; border-top: 3px solid #4798d7; margin-bottom: -2px; padding-bottom: 8px; }
.sp-card { background: #fff; border: 1px solid #dde3ea; border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
.sp-toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.sp-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
.sp-kpi { background: #f8fafc; border: 1px solid #dde3ea; border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: #526071; }
.sp-kpi strong { font-size: 15px; color: #0f172a; }
.sp-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.sp-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.sp-grid-5 { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; align-items: end; }
.sp-field { display: flex; flex-direction: column; gap: 4px; }
.sp-field label { font-size: 11px; font-weight: 700; color: #334155; }
.sp-input, .sp-select { height: 32px; padding: 0 8px; border: 1px solid #c8d1dc; border-radius: 7px; font-size: 12px; background: #fff; }
.sp-table-wrap { overflow-x: auto; border: 1px solid #dde3ea; border-radius: 8px; }
.sp-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.sp-table th { background: #f3f4f8; color: #526071; font-weight: 700; text-align: start; padding: 7px 9px; border-bottom: 1px solid #c8d1dc; white-space: nowrap; }
.sp-table td { padding: 7px 9px; border-bottom: 1px solid #dde3ea; vertical-align: middle; }
.sp-actions { display: flex; gap: 4px; flex-wrap: wrap; }
.sp-btn { height: 30px; padding: 0 12px; border-radius: 7px; border: 1px solid #c8d1dc; background: #fff; font-size: 12px; font-weight: 700; cursor: pointer; }
.sp-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.sp-btn-sm { height: 24px; padding: 0 8px; font-size: 11px; }
.sp-btn-primary { background: #3a6cdd; border-color: #2c57be; color: #fff; }
.sp-btn-success { background: #20a168; border-color: #168052; color: #fff; }
.sp-btn-danger { background: #dc2626; border-color: #b91c1c; color: #fff; }
.sp-badge { padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700; background: #e2e8f0; color: #334155; }
.st-active, .st-approved, .st-posted { background: #d1fae5; color: #065f46; }
.st-draft { background: #fef3c7; color: #92400e; }
.st-inactive, .st-terminated, .st-reversed { background: #fee2e2; color: #991b1b; }
.sp-alert { padding: 8px 11px; border-radius: 7px; font-size: 11.5px; border: 1px solid transparent; }
.sp-ok { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
.sp-err { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
.sp-warn { background: #fffbeb; border-color: #fcd34d; color: #92400e; }
.sp-empty { padding: 18px; text-align: center; color: #64748b; }
.sp-modal { width: 100%; max-width: 680px; }
.sp-modal-sm { width: 100%; max-width: 440px; display: flex; flex-direction: column; gap: 10px; }
.sp-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.num { text-align: end; }
.mono { font-family: Consolas, monospace; }
.fw { font-weight: 700; }
.small { font-size: 11px; }
.muted { color: #64748b; }
</style>
