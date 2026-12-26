import { z } from 'zod'

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')

export const EmployeeDepartmentSchema = z.enum(['shop', 'warehouse', 'office', 'delivery', 'other'])
export type EmployeeDepartment = z.infer<typeof EmployeeDepartmentSchema>

export const EmployeeStatusSchema = z.enum(['active', 'inactive', 'terminated'])
export type EmployeeStatus = z.infer<typeof EmployeeStatusSchema>

export const PayTypeSchema = z.enum(['monthly', 'daily', 'weekly'])
export type PayType = z.infer<typeof PayTypeSchema>

export const AttendanceStatusSchema = z.enum([
  'present',
  'absent',
  'half_day',
  'paid_leave',
  'unpaid_leave'
])
export type AttendanceStatus = z.infer<typeof AttendanceStatusSchema>

export const PayrollRunStatusSchema = z.enum(['draft', 'approved', 'reversed'])
export type PayrollRunStatus = z.infer<typeof PayrollRunStatusSchema>

export const EmployeeLedgerBucketSchema = z.enum(['salary_payable', 'advance_receivable'])
export type EmployeeLedgerBucket = z.infer<typeof EmployeeLedgerBucketSchema>

export const EmployeePaymentKindSchema = z.enum(['salary', 'advance'])
export type EmployeePaymentKind = z.infer<typeof EmployeePaymentKindSchema>

export const UpdateStaffPayrollSettingsSchema = z.object({
  halfDayDeductionPct: z.number().finite().min(0).max(100).nullable()
})
export type UpdateStaffPayrollSettingsInput = z.infer<typeof UpdateStaffPayrollSettingsSchema>

export const IncompleteWeekPolicySchema = z.enum(['daily_prorated', 'full_week'])
export type IncompleteWeekPolicy = z.infer<typeof IncompleteWeekPolicySchema>

export const PayrollPolicySchema = z.object({
  weeklyOffDay: z.number().int().min(0).max(6).default(0),
  weeklyOffPaid: z.boolean().default(false),
  incompleteWeekPolicy: IncompleteWeekPolicySchema.default('daily_prorated'),
  standardWorkHoursPerDay: z.number().finite().min(1).max(24).nullable().default(null),
  overtimeMultiplier: z.number().finite().min(0.5).max(5).nullable().default(null)
})
export type PayrollPolicyInput = z.infer<typeof PayrollPolicySchema>

export interface PayrollPolicyDto extends PayrollPolicyInput {
  updatedByName: string | null
  updatedAt: string | null
}

export const DEFAULT_PAYROLL_POLICY: PayrollPolicyDto = {
  weeklyOffDay: 0,
  weeklyOffPaid: false,
  incompleteWeekPolicy: 'daily_prorated',
  standardWorkHoursPerDay: null,
  overtimeMultiplier: null,
  updatedByName: null,
  updatedAt: null
}

export const CreateEmployeeInputSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  cnic: z.string().trim().max(30).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  address: z.string().trim().max(240).optional().default(''),
  designation: z.string().trim().min(2).max(80),
  department: EmployeeDepartmentSchema.default('shop'),
  joiningDate: IsoDateSchema,
  payType: PayTypeSchema.default('monthly'),
  baseSalaryPkr: z.number().finite().min(0).max(100_000_000),
  linkedUserId: z.string().trim().min(1).nullable().optional(),
  notes: z.string().trim().max(400).optional().default('')
})
export type CreateEmployeeInput = z.infer<typeof CreateEmployeeInputSchema>

export const UpdateEmployeeInputSchema = z.object({
  id: z.number().int().positive(),
  fullName: z.string().trim().min(2).max(120),
  cnic: z.string().trim().max(30).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  address: z.string().trim().max(240).optional().default(''),
  designation: z.string().trim().min(2).max(80),
  department: EmployeeDepartmentSchema,
  linkedUserId: z.string().trim().min(1).nullable().optional(),
  notes: z.string().trim().max(400).optional().default('')
})
export type UpdateEmployeeInput = z.infer<typeof UpdateEmployeeInputSchema>

export const SetEmployeeStatusInputSchema = z.object({
  id: z.number().int().positive(),
  status: EmployeeStatusSchema,
  leavingDate: IsoDateSchema.nullable().optional(),
  reason: z.string().trim().max(300).optional().default('')
})
export type SetEmployeeStatusInput = z.infer<typeof SetEmployeeStatusInputSchema>

export const ChangeEmployeeSalaryInputSchema = z.object({
  employeeId: z.number().int().positive(),
  effectiveDate: IsoDateSchema,
  payType: PayTypeSchema,
  baseSalaryPkr: z.number().finite().min(0).max(100_000_000),
  reason: z.string().trim().min(3).max(300)
})
export type ChangeEmployeeSalaryInput = z.infer<typeof ChangeEmployeeSalaryInputSchema>

export const RecordAttendanceInputSchema = z.object({
  employeeId: z.number().int().positive(),
  attendanceDate: IsoDateSchema,
  status: AttendanceStatusSchema,
  lateMinutes: z.number().int().min(0).max(1440).optional().default(0),
  overtimeMinutes: z.number().int().min(0).max(1440).optional().default(0),
  notes: z.string().trim().max(300).optional().default('')
})
export type RecordAttendanceInput = z.infer<typeof RecordAttendanceInputSchema>

export const UpdateAttendanceInputSchema = z.object({
  id: z.number().int().positive(),
  status: AttendanceStatusSchema,
  lateMinutes: z.number().int().min(0).max(1440).optional().default(0),
  overtimeMinutes: z.number().int().min(0).max(1440).optional().default(0),
  notes: z.string().trim().max(300).optional().default(''),
  reason: z.string().trim().min(3, 'Correction reason must be at least 3 characters').max(300)
})
export type UpdateAttendanceInput = z.infer<typeof UpdateAttendanceInputSchema>

export const GeneratePayrollDraftInputSchema = z.object({
  periodYear: z.number().int().min(2020).max(2100),
  periodMonth: z.number().int().min(1).max(12),
  replacesRunId: z.number().int().positive().nullable().optional(),
  notes: z.string().trim().max(400).optional().default('')
})
export type GeneratePayrollDraftInput = z.infer<typeof GeneratePayrollDraftInputSchema>

export const AdjustPayrollDraftLineInputSchema = z.object({
  payrollRunId: z.number().int().positive(),
  lineId: z.number().int().positive(),
  overtimePkr: z.number().finite().min(0).optional(),
  bonusPkr: z.number().finite().min(0).optional(),
  deductionPkr: z.number().finite().min(0).optional(),
  advanceRecoveryPkr: z.number().finite().min(0).optional(),
  notes: z.string().trim().max(300).optional()
})
export type AdjustPayrollDraftLineInput = z.infer<typeof AdjustPayrollDraftLineInputSchema>

export const ReversePayrollRunInputSchema = z.object({
  payrollRunId: z.number().int().positive(),
  reason: z.string().trim().min(5).max(400)
})
export type ReversePayrollRunInput = z.infer<typeof ReversePayrollRunInputSchema>

export const RecordEmployeePaymentInputSchema = z.object({
  employeeId: z.number().int().positive(),
  payrollRunId: z.number().int().positive().nullable().optional(),
  paymentKind: EmployeePaymentKindSchema,
  paymentDate: IsoDateSchema,
  amountPkr: z.number().finite().positive().max(100_000_000),
  financialAccountId: z.number().int().positive(),
  referenceNo: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
  idempotencyKey: z.string().trim().min(1).max(120).optional()
})
export type RecordEmployeePaymentInput = z.infer<typeof RecordEmployeePaymentInputSchema>

export const ReverseEmployeePaymentInputSchema = z.object({
  paymentId: z.number().int().positive(),
  reason: z.string().trim().min(5).max(400)
})
export type ReverseEmployeePaymentInput = z.infer<typeof ReverseEmployeePaymentInputSchema>

export interface StaffPayrollSettingsDto {
  monthlySalaryDivisor: 30
  halfDayDeductionPct: number | null
  updatedByName: string | null
  updatedAt: string | null
}

export interface EmployeeRecord {
  id: number
  employeeCode: string
  fullName: string
  cnic: string
  phone: string
  address: string
  designation: string
  department: EmployeeDepartment
  joiningDate: string
  leavingDate: string | null
  status: EmployeeStatus
  payType: PayType
  baseSalaryPaisa: number
  linkedUserId: string | null
  notes: string
  salaryPayableBalancePaisa: number
  advanceReceivableBalancePaisa: number
  createdAt: string
  updatedAt: string
}

export interface EmployeeSalaryHistoryRecord {
  id: number
  employeeId: number
  effectiveDate: string
  payType: PayType
  baseSalaryPaisa: number
  reason: string
  approvedByName: string
  createdAt: string
}

export interface EmployeeAttendanceRecord {
  id: number
  employeeId: number
  attendanceDate: string
  status: AttendanceStatus
  lateMinutes: number
  overtimeMinutes: number
  notes: string
  recordedByName: string
  updatedAt: string
}

export interface MonthlyAttendanceSummary {
  employeeId: number
  employeeCode: string
  fullName: string
  periodYear: number
  periodMonth: number
  presentDays: number
  halfDays: number
  absentDays: number
  paidLeaveDays: number
  unpaidLeaveDays: number
  lateMinutes: number
  overtimeMinutes: number
  recordedDays: number
}

export interface PayrollRunLineRecord {
  id: number
  payrollRunId: number
  employeeId: number
  employeeCode: string
  fullName: string
  presentDays: number
  halfDays: number
  absentDays: number
  paidLeaveDays: number
  unpaidLeaveDays: number
  lateMinutes: number
  overtimeMinutes: number
  payType: PayType
  baseSalaryPaisa: number
  earnedSalaryPaisa: number
  halfDayDeductionPaisa: number
  overtimePaisa: number
  bonusPaisa: number
  deductionPaisa: number
  advanceRecoveryPaisa: number
  netPayablePaisa: number
  accrualLedgerEntryId: number | null
  recoverySalaryLedgerEntryId: number | null
  recoveryAdvanceLedgerEntryId: number | null
  notes: string
}

export interface PayrollRunRecord {
  id: number
  runNo: string
  periodYear: number
  periodMonth: number
  periodStart: string
  periodEnd: string
  status: PayrollRunStatus
  replacesRunId: number | null
  halfDayDeductionPctSnapshot: number | null
  totalGrossPaisa: number
  totalOvertimePaisa: number
  totalBonusPaisa: number
  totalDeductionPaisa: number
  totalAdvanceRecoveryPaisa: number
  totalNetPayablePaisa: number
  approvedByName: string | null
  approvedAt: string | null
  reversedByName: string | null
  reversedAt: string | null
  reversalReason: string | null
  notes: string
  createdByName: string
  createdAt: string
  updatedAt: string
  lines: PayrollRunLineRecord[]
}

export interface EmployeePaymentRecord {
  id: number
  paymentNo: string
  employeeId: number
  employeeCode: string
  fullName: string
  payrollRunId: number | null
  paymentKind: EmployeePaymentKind
  paymentDate: string
  amountPaisa: number
  financialAccountId: number
  financialLedgerEntryId: number | null
  employeeLedgerEntryId: number | null
  status: 'posted' | 'reversed'
  referenceNo: string
  notes: string
  reversalReason: string | null
  reversedAt: string | null
  createdByName: string
  createdAt: string
}

export interface EmployeeLedgerEntryRecord {
  id: number
  idempotencyKey: string
  employeeId: number
  entryDate: string
  bucket: EmployeeLedgerBucket
  entryType: string
  direction: 'debit' | 'credit'
  amountPaisa: number
  description: string
  sourceType: string
  sourceId: number
  sourceRef: string
  reversalOfEntryId: number | null
  createdByName: string
  createdAt: string
}

export interface EmployeeStatementResult {
  employee: EmployeeRecord
  salaryPayableBalancePaisa: number
  advanceReceivableBalancePaisa: number
  entries: EmployeeLedgerEntryRecord[]
}
