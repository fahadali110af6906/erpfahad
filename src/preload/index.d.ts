import type {
  CatalogApiResult,
  CatalogFilter,
  CatalogStats,
  DesignStatus,
  ImagePayload,
  ProductDesignRecord,
  SaveDesignInput
} from '../shared/catalog'
import type {
  OpeningStockInput,
  ReconciliationResult,
  StockAdjustmentInput,
  StockFilter,
  StockLedgerEntry,
  StockLocationRecord,
  StockMatrixRow,
  StockOverviewResult,
  StockTransferInput
} from '../shared/inventory'
import type {
  CreateDamagedExceptionInput,
  DamagedExceptionRecord,
  ReverseDamagedExceptionInput
} from '../shared/damaged'
import type {
  FactoryRecord,
  FactoryStatus,
  InwardBatchRecord,
  PurchaseFilter,
  PurchaseRecord,
  ReceiveInwardInput,
  SaveFactoryInput,
  SavePurchaseInput
} from '../shared/purchase'
import type {
  AdvanceSourceRow,
  FactoryAdvanceAdjustmentRecord,
  FactoryBalanceSummary,
  FactoryChequeRecord,
  FactoryDeductionRecord,
  FactoryLedgerReconciliationResult,
  FactoryOpeningBalanceRecord,
  FactoryPaymentRecord,
  FactoryStatementFilter,
  FactoryStatementResult,
  InwardBatchLedgerLinkRecord,
  IssueChequeInput,
  OpeningBalanceInput,
  PostAdvanceAdjustmentInput,
  PurchaseOutstandingRow,
  ReverseAdvanceAdjustmentInput,
  ReverseDeductionInput,
  ReverseInwardBatchInput,
  ReverseOpeningBalanceInput,
  ReversePaymentInput,
  SaveDeductionDraftInput,
  SavePaymentDraftInput,
  SplitPaymentDraftInput,
  TransitionChequeInput
} from '../shared/factoryLedger'
import type {
  AuditQueryFilter,
  ChangeOwnPasswordInput,
  CreateSalesmanInput,
  LoginCredentialsInput,
  OwnerBootstrapInput,
  OwnerBootstrapResult,
  PaginatedAuditResult,
  PublicSessionDto,
  PublicUserDto,
  RecoverOwnerInput,
  ResetSalesmanPasswordInput,
  RotateRecoveryCodeResult,
  SecuritySettingsDto,
  SetSalesmanPermissionsInput,
  SetUserActiveStatusInput,
  UpdateSecuritySettingsInput,
  UpdateUserDisplayNameInput,
  UserWithPermissionsDto
} from '../shared/auth'

export interface AuthBridgeApi {
  getBootstrapStatus: () => Promise<CatalogApiResult<{ needsOwnerSetup: boolean }>>
  setupOwner: (input: OwnerBootstrapInput) => Promise<CatalogApiResult<OwnerBootstrapResult>>
  login: (input: LoginCredentialsInput) => Promise<CatalogApiResult<PublicSessionDto>>
  me: () => Promise<CatalogApiResult<PublicSessionDto | null>>
  logout: () => Promise<CatalogApiResult<boolean>>
  lock: () => Promise<CatalogApiResult<PublicSessionDto>>
  unlock: (password: string) => Promise<CatalogApiResult<PublicSessionDto>>
  heartbeat: () => Promise<CatalogApiResult<PublicSessionDto | null>>
  changeOwnPassword: (input: ChangeOwnPasswordInput) => Promise<CatalogApiResult<PublicUserDto>>
  recoverOwner: (input: RecoverOwnerInput) => Promise<CatalogApiResult<PublicUserDto>>
  rotateRecoveryCode: (currentPassword: string) => Promise<CatalogApiResult<RotateRecoveryCodeResult>>
  onLocked: (callback: (reason: string) => void) => () => void
}

export interface UsersBridgeApi {
  list: () => Promise<CatalogApiResult<UserWithPermissionsDto[]>>
  createSalesman: (input: CreateSalesmanInput) => Promise<CatalogApiResult<UserWithPermissionsDto>>
  updateDisplayName: (input: UpdateUserDisplayNameInput) => Promise<CatalogApiResult<PublicUserDto>>
  setActiveStatus: (input: SetUserActiveStatusInput) => Promise<CatalogApiResult<PublicUserDto>>
  resetPassword: (input: ResetSalesmanPasswordInput) => Promise<CatalogApiResult<PublicUserDto>>
  setPermissions: (input: SetSalesmanPermissionsInput) => Promise<CatalogApiResult<string[]>>
}

export interface SecurityBridgeApi {
  getSettings: () => Promise<CatalogApiResult<SecuritySettingsDto>>
  updateTimeout: (input: UpdateSecuritySettingsInput) => Promise<CatalogApiResult<SecuritySettingsDto>>
}

export interface AuditBridgeApi {
  list: (filter?: Partial<AuditQueryFilter>) => Promise<CatalogApiResult<PaginatedAuditResult>>
}

export interface AppInfo {
  name: string
  version: string
  platform: string
  electronVersion: string
  chromeVersion: string
  nodeVersion: string
}

export interface PickedImageResult {
  metadata: ImagePayload
  dataUrl: string
}

export interface CatalogBridgeApi {
  getStats: () => Promise<CatalogApiResult<CatalogStats>>
  listDesigns: (filter?: Partial<CatalogFilter>) => Promise<CatalogApiResult<ProductDesignRecord[]>>
  getDesign: (id: number) => Promise<CatalogApiResult<ProductDesignRecord>>
  listColors: () => Promise<CatalogApiResult<string[]>>
  createDesign: (input: SaveDesignInput) => Promise<CatalogApiResult<ProductDesignRecord>>
  updateDesign: (
    id: number,
    input: SaveDesignInput
  ) => Promise<CatalogApiResult<ProductDesignRecord>>
  setDesignStatus: (
    id: number,
    status: DesignStatus
  ) => Promise<CatalogApiResult<ProductDesignRecord>>
  pickImage: () => Promise<CatalogApiResult<PickedImageResult | null>>
}

export interface StockBridgeApi {
  listLocations: () => Promise<CatalogApiResult<StockLocationRecord[]>>
  getOverview: (filter?: Partial<StockFilter>) => Promise<CatalogApiResult<StockOverviewResult>>
  getMatrix: (filter?: Partial<StockFilter>) => Promise<CatalogApiResult<StockMatrixRow[]>>
  listLedger: (filter?: Partial<StockFilter>) => Promise<CatalogApiResult<StockLedgerEntry[]>>
  postOpeningStock: (
    input: OpeningStockInput
  ) => Promise<CatalogApiResult<{ transactionId: number; referenceNo: string; totalPairs: number }>>
  postAdjustment: (
    input: StockAdjustmentInput
  ) => Promise<
    CatalogApiResult<{ transactionId: number; referenceNo: string; totalPairsChanged: number }>
  >
  postTransfer: (
    input: StockTransferInput
  ) => Promise<
    CatalogApiResult<{ transactionId: number; referenceNo: string; totalPairsMoved: number }>
  >
  reconcile: () => Promise<CatalogApiResult<ReconciliationResult>>
}

export interface PurchaseBridgeApi {
  listFactories: (
    search?: string,
    status?: 'all' | FactoryStatus
  ) => Promise<CatalogApiResult<FactoryRecord[]>>
  createFactory: (input: SaveFactoryInput) => Promise<CatalogApiResult<FactoryRecord>>
  updateFactory: (id: number, input: SaveFactoryInput) => Promise<CatalogApiResult<FactoryRecord>>
  setFactoryStatus: (
    id: number,
    status: FactoryStatus
  ) => Promise<CatalogApiResult<FactoryRecord>>
  listPurchases: (filter?: Partial<PurchaseFilter>) => Promise<CatalogApiResult<PurchaseRecord[]>>
  getPurchase: (id: number) => Promise<CatalogApiResult<PurchaseRecord>>
  createDraft: (input: SavePurchaseInput) => Promise<CatalogApiResult<PurchaseRecord>>
  updateDraft: (id: number, input: SavePurchaseInput) => Promise<CatalogApiResult<PurchaseRecord>>
  confirmPurchase: (id: number) => Promise<CatalogApiResult<PurchaseRecord>>
  receiveInward: (input: ReceiveInwardInput) => Promise<CatalogApiResult<InwardBatchRecord>>
  listBatches: () => Promise<CatalogApiResult<InwardBatchRecord[]>>
}

export interface DamagedBridgeApi {
  listExceptions: () => Promise<CatalogApiResult<DamagedExceptionRecord[]>>
  createException: (
    input: CreateDamagedExceptionInput
  ) => Promise<CatalogApiResult<DamagedExceptionRecord>>
  reverseException: (
    input: ReverseDamagedExceptionInput
  ) => Promise<CatalogApiResult<DamagedExceptionRecord>>
}

export interface FactoryLedgerBridgeApi {
  getSummary: (factoryId: number) => Promise<CatalogApiResult<FactoryBalanceSummary>>
  getStatement: (
    filter: Partial<FactoryStatementFilter>
  ) => Promise<CatalogApiResult<FactoryStatementResult>>
  listPurchaseOutstandings: (
    factoryId: number
  ) => Promise<CatalogApiResult<PurchaseOutstandingRow[]>>
  listAdvanceSources: (factoryId: number) => Promise<CatalogApiResult<AdvanceSourceRow[]>>
  listOpeningBalances: (
    factoryId?: number
  ) => Promise<CatalogApiResult<FactoryOpeningBalanceRecord[]>>
  setOpeningBalance: (
    input: OpeningBalanceInput
  ) => Promise<CatalogApiResult<FactoryOpeningBalanceRecord>>
  reverseOpeningBalance: (
    input: ReverseOpeningBalanceInput
  ) => Promise<CatalogApiResult<FactoryOpeningBalanceRecord>>
  listPayments: (factoryId?: number) => Promise<CatalogApiResult<FactoryPaymentRecord[]>>
  createPaymentDraft: (
    input: SavePaymentDraftInput
  ) => Promise<CatalogApiResult<FactoryPaymentRecord>>
  createSplitPaymentDraft: (input: SplitPaymentDraftInput) => Promise<
    CatalogApiResult<{
      splitGroupId: string
      payablePayment: FactoryPaymentRecord
      advancePayment: FactoryPaymentRecord
    }>
  >
  cancelDraftPayment: (paymentId: number) => Promise<CatalogApiResult<FactoryPaymentRecord>>
  approvePayment: (paymentId: number) => Promise<CatalogApiResult<FactoryPaymentRecord>>
  reversePayment: (input: ReversePaymentInput) => Promise<CatalogApiResult<FactoryPaymentRecord>>
  listCheques: (factoryId?: number) => Promise<CatalogApiResult<FactoryChequeRecord[]>>
  issueCheque: (input: IssueChequeInput) => Promise<CatalogApiResult<FactoryPaymentRecord>>
  transitionCheque: (
    input: TransitionChequeInput
  ) => Promise<CatalogApiResult<FactoryPaymentRecord>>
  listAdvanceAdjustments: (
    factoryId?: number
  ) => Promise<CatalogApiResult<FactoryAdvanceAdjustmentRecord[]>>
  postAdvanceAdjustment: (
    input: PostAdvanceAdjustmentInput
  ) => Promise<CatalogApiResult<FactoryAdvanceAdjustmentRecord>>
  reverseAdvanceAdjustment: (
    input: ReverseAdvanceAdjustmentInput
  ) => Promise<CatalogApiResult<FactoryAdvanceAdjustmentRecord>>
  listDeductions: (factoryId?: number) => Promise<CatalogApiResult<FactoryDeductionRecord[]>>
  createDeductionDraft: (
    input: SaveDeductionDraftInput
  ) => Promise<CatalogApiResult<FactoryDeductionRecord>>
  cancelDraftDeduction: (deductionId: number) => Promise<CatalogApiResult<FactoryDeductionRecord>>
  approveDeduction: (deductionId: number) => Promise<CatalogApiResult<FactoryDeductionRecord>>
  reverseDeduction: (
    input: ReverseDeductionInput
  ) => Promise<CatalogApiResult<FactoryDeductionRecord>>
  listInwardLinks: (
    factoryId?: number
  ) => Promise<CatalogApiResult<InwardBatchLedgerLinkRecord[]>>
  reverseInwardBatch: (input: ReverseInwardBatchInput) => Promise<
    CatalogApiResult<{
      reversalId: number
      reversalNo: string
      stockTxId: number
      ledgerEntryId: number
    }>
  >
  reconcile: (factoryId?: number) => Promise<CatalogApiResult<FactoryLedgerReconciliationResult>>
  exportPdf: (
    filter: Partial<FactoryStatementFilter>
  ) => Promise<CatalogApiResult<{ saved: boolean; filePath?: string }>>
  printStatement: (filter: Partial<FactoryStatementFilter>) => Promise<CatalogApiResult<boolean>>
}

import type {
  BackupCatalogEntry,
  BackupConfig,
  BackupDashboardDto,
  CreateManualBackupInput,
  ExecuteRestoreInput,
  RestoreValidationReport,
  RetentionPreviewResult,
  ValidateRestoreInput
} from '../shared/backup'

export interface BackupBridgeApi {
  getDashboard: () => Promise<CatalogApiResult<BackupDashboardDto>>
  list: () => Promise<CatalogApiResult<BackupCatalogEntry[]>>
  selectFolder: () => Promise<CatalogApiResult<string | null>>
  selectFile: () => Promise<CatalogApiResult<string | null>>
  createManual: (input: CreateManualBackupInput) => Promise<CatalogApiResult<BackupCatalogEntry>>
  verify: (filePath: string) => Promise<CatalogApiResult<RestoreValidationReport>>
  deleteBackup: (filePath: string) => Promise<CatalogApiResult<{ deleted: boolean }>>
  updateSettings: (input: BackupConfig) => Promise<CatalogApiResult<BackupConfig>>
  previewRetention: (
    override?: Partial<BackupConfig>
  ) => Promise<CatalogApiResult<RetentionPreviewResult>>
  runRetention: () => Promise<
    CatalogApiResult<{ deletedCount: number; capConflict: boolean; capConflictMessage: string | null }>
  >
  validateRestore: (input: ValidateRestoreInput) => Promise<CatalogApiResult<RestoreValidationReport>>
  executeRestore: (input: ExecuteRestoreInput) => Promise<
    CatalogApiResult<{
      restored: true
      safetyDbPath: string | null
      safetyImagesDir: string | null
      schemaVersion: number
      imageCount: number
    }>
  >
  runHealthCheck: () => Promise<
    CatalogApiResult<{
      status: 'clean' | 'recovered_rollback' | 'recovered_finalized' | 'recovery_required'
      message: string | null
      integrity: string
      fkIssues: number
    }>
  >
}

import type {
  CreateCustomerInput,
  CustomerFilter,
  CustomerLedgerFilter,
  CustomerReconciliationResult,
  CustomerRecord,
  CustomerStatementResult,
  CustomerStatus,
  StageHistoricalImportInput,
  StageImportResult,
  UpdateCustomerInput
} from '../shared/customers'
import type {
  CancelDraftInput,
  RejectDraftInput,
  ReverseInvoiceInput,
  SalesInvoiceFilter,
  SalesInvoiceRecord,
  SaveSalesDraftInput
} from '../shared/salesInvoices'

export interface CustomerBridgeApi {
  list: (filter?: Partial<CustomerFilter>) => Promise<CatalogApiResult<CustomerRecord[]>>
  get: (id: number) => Promise<CatalogApiResult<CustomerRecord>>
  create: (input: CreateCustomerInput) => Promise<CatalogApiResult<CustomerRecord>>
  update: (input: UpdateCustomerInput) => Promise<CatalogApiResult<CustomerRecord>>
  setStatus: (id: number, status: CustomerStatus) => Promise<CatalogApiResult<CustomerRecord>>
  getStatement: (
    filter: Partial<CustomerLedgerFilter>
  ) => Promise<CatalogApiResult<CustomerStatementResult>>
  exportStatementPdf: (
    filter: Partial<CustomerLedgerFilter>
  ) => Promise<CatalogApiResult<{ saved: boolean; filePath?: string }>>
  reconcile: (customerId?: number) => Promise<CatalogApiResult<CustomerReconciliationResult>>
  stageImport: (input: StageHistoricalImportInput) => Promise<CatalogApiResult<StageImportResult>>
  commitImport: (
    batchId: number
  ) => Promise<CatalogApiResult<{ postedCount: number; skippedDuplicates: number }>>
}

export interface SalesInvoiceBridgeApi {
  list: (filter?: Partial<SalesInvoiceFilter>) => Promise<CatalogApiResult<SalesInvoiceRecord[]>>
  get: (id: number) => Promise<CatalogApiResult<SalesInvoiceRecord>>
  saveDraft: (input: SaveSalesDraftInput) => Promise<CatalogApiResult<SalesInvoiceRecord>>
  approve: (invoiceId: number) => Promise<CatalogApiResult<SalesInvoiceRecord>>
  rejectDraft: (input: RejectDraftInput) => Promise<CatalogApiResult<SalesInvoiceRecord>>
  cancelDraft: (input: CancelDraftInput) => Promise<CatalogApiResult<SalesInvoiceRecord>>
  reviseRejected: (rejectedInvoiceId: number) => Promise<CatalogApiResult<SalesInvoiceRecord>>
  reverse: (input: ReverseInvoiceInput) => Promise<CatalogApiResult<SalesInvoiceRecord>>
  exportPdf: (invoiceId: number) => Promise<CatalogApiResult<{ saved: boolean; filePath?: string }>>
}

import type {
  AllocateAdvanceInput,
  CreateReceiptDraftInput,
  CustomerReceiptRecord,
  InvoiceOutstandingRow,
  ReverseReceiptInput,
  TransitionChequeInput as CustomerTransitionChequeInput
} from '../shared/customerReceipts'

export interface CustomerReceiptBridgeApi {
  list: (customerId?: number) => Promise<CatalogApiResult<CustomerReceiptRecord[]>>
  listOutstandings: (customerId: number) => Promise<CatalogApiResult<InvoiceOutstandingRow[]>>
  createDraft: (input: CreateReceiptDraftInput) => Promise<CatalogApiResult<CustomerReceiptRecord>>
  approve: (receiptId: number) => Promise<CatalogApiResult<CustomerReceiptRecord>>
  transitionCheque: (
    input: CustomerTransitionChequeInput
  ) => Promise<CatalogApiResult<CustomerReceiptRecord>>
  reverse: (input: ReverseReceiptInput) => Promise<CatalogApiResult<CustomerReceiptRecord>>
  allocateAdvance: (input: AllocateAdvanceInput) => Promise<CatalogApiResult<CustomerReceiptRecord>>
}

import type {
  AccountStatementFilter,
  AccountStatementResult,
  BankReconciliationRecord,
  CashBankReconciliationReport,
  CreateBankReconciliationInput,
  CreateExpenseCategoryInput,
  CreateFinancialAccountInput,
  CreateTransferInput,
  CreateVoucherInput,
  DailyCashClosingInput,
  DailyCashClosingRecord,
  ExpenseCategoryRecord,
  ExternalLinkCandidateRow,
  FinancialAccountRecord,
  FinancialTransferRecord,
  FinancialVoucherRecord,
  LinkExternalPaymentInput,
  PostAccountOpeningBalanceInput,
  ReverseFinancialItemInput,
  UnifiedChequeSummaryRow,
  UpdateFinancialAccountInput
} from '../shared/cashBank'

export interface CashBankBridgeApi {
  listAccounts: () => Promise<CatalogApiResult<FinancialAccountRecord[]>>
  createAccount: (input: CreateFinancialAccountInput) => Promise<CatalogApiResult<FinancialAccountRecord>>
  updateAccount: (input: UpdateFinancialAccountInput) => Promise<CatalogApiResult<FinancialAccountRecord>>
  postOpeningBalance: (
    input: PostAccountOpeningBalanceInput
  ) => Promise<CatalogApiResult<FinancialAccountRecord>>
  listExpenseCategories: () => Promise<CatalogApiResult<ExpenseCategoryRecord[]>>
  createExpenseCategory: (
    input: CreateExpenseCategoryInput
  ) => Promise<CatalogApiResult<ExpenseCategoryRecord>>
  listVouchers: (accountId?: number) => Promise<CatalogApiResult<FinancialVoucherRecord[]>>
  createVoucher: (input: CreateVoucherInput) => Promise<CatalogApiResult<FinancialVoucherRecord>>
  approveVoucher: (voucherId: number) => Promise<CatalogApiResult<FinancialVoucherRecord>>
  reverseVoucher: (
    input: ReverseFinancialItemInput
  ) => Promise<CatalogApiResult<FinancialVoucherRecord>>
  listTransfers: () => Promise<CatalogApiResult<FinancialTransferRecord[]>>
  createTransfer: (input: CreateTransferInput) => Promise<CatalogApiResult<FinancialTransferRecord>>
  reverseTransfer: (
    input: ReverseFinancialItemInput
  ) => Promise<CatalogApiResult<FinancialTransferRecord>>
  listExternalCandidates: () => Promise<CatalogApiResult<ExternalLinkCandidateRow[]>>
  linkExternalPayment: (
    input: LinkExternalPaymentInput
  ) => Promise<CatalogApiResult<{ ledgerEntryId: number; amountPaisa: number }>>
  getStatement: (filter: AccountStatementFilter) => Promise<CatalogApiResult<AccountStatementResult>>
  listCheques: () => Promise<CatalogApiResult<UnifiedChequeSummaryRow[]>>
  listDailyClosings: () => Promise<CatalogApiResult<DailyCashClosingRecord[]>>
  performDailyClosing: (
    input: DailyCashClosingInput
  ) => Promise<CatalogApiResult<DailyCashClosingRecord>>
  listBankReconciliations: () => Promise<CatalogApiResult<BankReconciliationRecord[]>>
  performBankReconciliation: (
    input: CreateBankReconciliationInput
  ) => Promise<CatalogApiResult<BankReconciliationRecord>>
  reconcile: () => Promise<CatalogApiResult<CashBankReconciliationReport>>
}

import type {
  CreateMaterialCategoryInput,
  CreateMaterialInput,
  CreateMaterialSupplierInput,
  FactoryMaterialStatementRow,
  IssueMaterialToFactoryInput,
  MaterialAdjustmentInput,
  MaterialCategoryRecord,
  MaterialFactoryIssueRecord,
  MaterialLedgerRow,
  MaterialSupplierRecord,
  MaterialValuationSummary,
  RawMaterialRecord,
  ReceiveMaterialPurchaseInput,
  ReturnOrConsumeMaterialInput
} from '../shared/rawMaterials'

export interface RawMaterialBridgeApi {
  listCategories: () => Promise<CatalogApiResult<MaterialCategoryRecord[]>>
  createCategory: (input: CreateMaterialCategoryInput) => Promise<CatalogApiResult<MaterialCategoryRecord>>
  listMaterials: () => Promise<CatalogApiResult<RawMaterialRecord[]>>
  createMaterial: (input: CreateMaterialInput) => Promise<CatalogApiResult<RawMaterialRecord>>
  listSuppliers: () => Promise<CatalogApiResult<MaterialSupplierRecord[]>>
  createSupplier: (input: CreateMaterialSupplierInput) => Promise<CatalogApiResult<MaterialSupplierRecord>>
  receivePurchase: (
    input: ReceiveMaterialPurchaseInput
  ) => Promise<CatalogApiResult<{ purchaseId: number; purchaseNo: string; totalAmountPaisa: number }>>
  listIssues: () => Promise<CatalogApiResult<MaterialFactoryIssueRecord[]>>
  issueToFactory: (
    input: IssueMaterialToFactoryInput
  ) => Promise<CatalogApiResult<MaterialFactoryIssueRecord>>
  reconcileIssue: (
    input: ReturnOrConsumeMaterialInput
  ) => Promise<CatalogApiResult<MaterialFactoryIssueRecord>>
  postAdjustment: (input: MaterialAdjustmentInput) => Promise<CatalogApiResult<RawMaterialRecord>>
  listLedger: () => Promise<CatalogApiResult<MaterialLedgerRow[]>>
  getFactoryStatement: (factoryId?: number) => Promise<CatalogApiResult<FactoryMaterialStatementRow[]>>
  getValuationSummary: () => Promise<CatalogApiResult<MaterialValuationSummary>>
}

import type {
  CreateProductionOrderInput,
  LinkProductionIssueInput,
  ProductionOrderRecord,
  ProductionReportRow,
  ReceiveFinishedGoodsInput,
  RecordProductionCostInput
} from '../shared/production'

export interface ProductionBridgeApi {
  listOrders: () => Promise<CatalogApiResult<ProductionOrderRecord[]>>
  createOrder: (input: CreateProductionOrderInput) => Promise<CatalogApiResult<ProductionOrderRecord>>
  linkMaterialIssue: (input: LinkProductionIssueInput) => Promise<CatalogApiResult<ProductionOrderRecord>>
  receiveFinishedGoods: (
    input: ReceiveFinishedGoodsInput
  ) => Promise<CatalogApiResult<ProductionOrderRecord>>
  recordCost: (input: RecordProductionCostInput) => Promise<CatalogApiResult<ProductionOrderRecord>>
  getReport: () => Promise<CatalogApiResult<ProductionReportRow[]>>
}

import type {
  AcknowledgeFactoryReturnInput,
  ConfirmClaimItemFactoryInput,
  CreateCustomerClaimInput,
  CustomerClaimRecord,
  DispatchFactoryReturnInput,
  FactoryRecoveryReportRow,
  RejectCustomerClaimInput,
  SetClaimItemRoutingInput
} from '../shared/customerClaims'

export interface CustomerClaimBridgeApi {
  list: () => Promise<CatalogApiResult<CustomerClaimRecord[]>>
  create: (input: CreateCustomerClaimInput) => Promise<CatalogApiResult<CustomerClaimRecord>>
  confirmFactory: (input: ConfirmClaimItemFactoryInput) => Promise<CatalogApiResult<CustomerClaimRecord>>
  setRouting: (input: SetClaimItemRoutingInput) => Promise<CatalogApiResult<CustomerClaimRecord>>
  approve: (claimId: number) => Promise<CatalogApiResult<CustomerClaimRecord>>
  reject: (input: RejectCustomerClaimInput) => Promise<CatalogApiResult<CustomerClaimRecord>>
  dispatchReturn: (input: DispatchFactoryReturnInput) => Promise<CatalogApiResult<CustomerClaimRecord>>
  acknowledgeReturn: (
    input: AcknowledgeFactoryReturnInput
  ) => Promise<CatalogApiResult<CustomerClaimRecord>>
  getRecoveryReport: () => Promise<CatalogApiResult<FactoryRecoveryReportRow[]>>
}

import type {
  ApproveRepairCostInput,
  CreateRepairCaseInput,
  RepairCaseRecord,
  RepairFactoryReportRow,
  TransitionRepairStatusInput
} from '../shared/repairs'

export interface RepairBridgeApi {
  list: () => Promise<CatalogApiResult<RepairCaseRecord[]>>
  create: (input: CreateRepairCaseInput) => Promise<CatalogApiResult<RepairCaseRecord>>
  transition: (input: TransitionRepairStatusInput) => Promise<CatalogApiResult<RepairCaseRecord>>
  approveCost: (input: ApproveRepairCostInput) => Promise<CatalogApiResult<RepairCaseRecord>>
  getFactoryReport: () => Promise<CatalogApiResult<RepairFactoryReportRow[]>>
}

import type {
  ClearanceRecord,
  ClearanceReportSummary,
  CreateClearanceDraftInput,
  ReverseClearanceInput
} from '../shared/clearance'

export interface ClearanceBridgeApi {
  list: () => Promise<CatalogApiResult<ClearanceRecord[]>>
  createDraft: (input: CreateClearanceDraftInput) => Promise<CatalogApiResult<ClearanceRecord>>
  approve: (clearanceId: number) => Promise<CatalogApiResult<ClearanceRecord>>
  reverse: (input: ReverseClearanceInput) => Promise<CatalogApiResult<ClearanceRecord>>
  getReportSummary: () => Promise<CatalogApiResult<ClearanceReportSummary>>
}

import type {
  AssignDeliveryPersonInput,
  CreateDeliveryJobInput,
  CreateDeliveryPersonInput,
  DeliveryJobRecord,
  DeliveryPersonRecord,
  DeliveryPersonReportRow,
  TransitionDeliveryStatusInput
} from '../shared/delivery'

export interface DeliveryBridgeApi {
  listPersons: () => Promise<CatalogApiResult<DeliveryPersonRecord[]>>
  createPerson: (input: CreateDeliveryPersonInput) => Promise<CatalogApiResult<DeliveryPersonRecord>>
  setPersonActive: (id: number, isActive: boolean) => Promise<CatalogApiResult<DeliveryPersonRecord>>
  listJobs: () => Promise<CatalogApiResult<DeliveryJobRecord[]>>
  createJob: (input: CreateDeliveryJobInput) => Promise<CatalogApiResult<DeliveryJobRecord>>
  assignPerson: (input: AssignDeliveryPersonInput) => Promise<CatalogApiResult<DeliveryJobRecord>>
  transitionStatus: (input: TransitionDeliveryStatusInput) => Promise<CatalogApiResult<DeliveryJobRecord>>
  getPersonReport: () => Promise<CatalogApiResult<DeliveryPersonReportRow[]>>
}

import type { ErpExecutiveAnalytics, ReportDateRange } from '../shared/reports'
import type {
  AdjustPayrollDraftLineInput,
  ChangeEmployeeSalaryInput,
  CreateEmployeeInput,
  EmployeeAttendanceRecord,
  EmployeePaymentRecord,
  EmployeeRecord,
  EmployeeSalaryHistoryRecord,
  EmployeeStatementResult,
  GeneratePayrollDraftInput,
  MonthlyAttendanceSummary,
  PayrollPolicyDto,
  PayrollPolicyInput,
  PayrollRunRecord,
  RecordAttendanceInput,
  RecordEmployeePaymentInput,
  ReverseEmployeePaymentInput,
  ReversePayrollRunInput,
  SetEmployeeStatusInput,
  StaffPayrollSettingsDto,
  UpdateAttendanceInput,
  UpdateEmployeeInput,
  UpdateStaffPayrollSettingsInput
} from '../shared/staffPayroll'

export interface ReportsBridgeApi {
  getExecutiveAnalytics: (range?: ReportDateRange) => Promise<CatalogApiResult<ErpExecutiveAnalytics>>
}

export interface StaffPayrollBridgeApi {
  getSettings: () => Promise<CatalogApiResult<StaffPayrollSettingsDto>>
  updateSettings: (input: UpdateStaffPayrollSettingsInput) => Promise<CatalogApiResult<StaffPayrollSettingsDto>>
  getPolicy: () => Promise<CatalogApiResult<PayrollPolicyDto>>
  updatePolicy: (input: PayrollPolicyInput) => Promise<CatalogApiResult<PayrollPolicyDto>>
  listEmployees: () => Promise<CatalogApiResult<EmployeeRecord[]>>
  createEmployee: (input: CreateEmployeeInput) => Promise<CatalogApiResult<EmployeeRecord>>
  updateEmployee: (input: UpdateEmployeeInput) => Promise<CatalogApiResult<EmployeeRecord>>
  setEmployeeStatus: (input: SetEmployeeStatusInput) => Promise<CatalogApiResult<EmployeeRecord>>
  changeSalary: (input: ChangeEmployeeSalaryInput) => Promise<CatalogApiResult<EmployeeSalaryHistoryRecord>>
  getSalaryHistory: (employeeId: number) => Promise<CatalogApiResult<EmployeeSalaryHistoryRecord[]>>
  recordAttendance: (input: RecordAttendanceInput) => Promise<CatalogApiResult<EmployeeAttendanceRecord>>
  updateAttendance: (input: UpdateAttendanceInput) => Promise<CatalogApiResult<EmployeeAttendanceRecord>>
  listAttendanceByDate: (date: string) => Promise<CatalogApiResult<EmployeeAttendanceRecord[]>>
  getMonthlyAttendanceSummary: (year: number, month: number) => Promise<CatalogApiResult<MonthlyAttendanceSummary[]>>
  listPayrollRuns: () => Promise<CatalogApiResult<PayrollRunRecord[]>>
  generatePayrollDraft: (input: GeneratePayrollDraftInput) => Promise<CatalogApiResult<PayrollRunRecord>>
  adjustPayrollDraftLine: (input: AdjustPayrollDraftLineInput) => Promise<CatalogApiResult<PayrollRunRecord>>
  approvePayrollRun: (payrollRunId: number) => Promise<CatalogApiResult<PayrollRunRecord>>
  reversePayrollRun: (input: ReversePayrollRunInput) => Promise<CatalogApiResult<PayrollRunRecord>>
  recordPayment: (input: RecordEmployeePaymentInput) => Promise<CatalogApiResult<EmployeePaymentRecord>>
  reversePayment: (input: ReverseEmployeePaymentInput) => Promise<CatalogApiResult<EmployeePaymentRecord>>
  listPayments: (employeeId?: number) => Promise<CatalogApiResult<EmployeePaymentRecord[]>>
  getStatement: (employeeId: number) => Promise<CatalogApiResult<EmployeeStatementResult>>
}

import type { GenericPrintDocumentInput, PrinterInfoDto, PrintSettingsDto, PrintSettingsInput } from '../shared/print'

export interface PrintBridgeApi {
  getSettings: () => Promise<CatalogApiResult<PrintSettingsDto>>
  saveSettings: (input: PrintSettingsInput) => Promise<CatalogApiResult<PrintSettingsDto>>
  resetSettings: () => Promise<CatalogApiResult<PrintSettingsDto>>
  listPrinters: () => Promise<CatalogApiResult<PrinterInfoDto[]>>
  getPreviewHtml: (override?: PrintSettingsInput) => Promise<CatalogApiResult<string>>
  printTestPage: (silent?: boolean) => Promise<CatalogApiResult<{ printed: boolean; cancelled: boolean; error?: string }>>
  exportDocumentPdf: (doc: GenericPrintDocumentInput) => Promise<CatalogApiResult<{ saved: boolean; filePath?: string }>>
  printDocument: (doc: GenericPrintDocumentInput, silent?: boolean) => Promise<CatalogApiResult<{ printed: boolean; cancelled: boolean; error?: string }>>
}

export interface AfErpApi {
  minimizeWindow: () => Promise<void>
  toggleMaximizeWindow: () => Promise<boolean>
  closeWindow: () => Promise<void>
  isMaximized: () => Promise<boolean>
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void
  getAppInfo: () => Promise<AppInfo>
  mobile: {
    status: () => Promise<CatalogApiResult<{ enabled: boolean; running: boolean; urls: string[] }>>
    setEnabled: (enabled: boolean) => Promise<CatalogApiResult<{ enabled: boolean; running: boolean; urls: string[] }>>
  }
  catalog: CatalogBridgeApi
  stock: StockBridgeApi
  purchase: PurchaseBridgeApi
  damaged: DamagedBridgeApi
  factoryLedger: FactoryLedgerBridgeApi
  auth: AuthBridgeApi
  users: UsersBridgeApi
  security: SecurityBridgeApi
  audit: AuditBridgeApi
  backup: BackupBridgeApi
  customer: CustomerBridgeApi
  sales: SalesInvoiceBridgeApi
  receipts: CustomerReceiptBridgeApi
  cashBank: CashBankBridgeApi
  rawMaterials: RawMaterialBridgeApi
  production: ProductionBridgeApi
  claims: CustomerClaimBridgeApi
  repairs: RepairBridgeApi
  clearance: ClearanceBridgeApi
  delivery: DeliveryBridgeApi
  reports: ReportsBridgeApi
  staffPayroll: StaffPayrollBridgeApi
  print: PrintBridgeApi
}

declare global {
  interface Window {
    afErp?: AfErpApi
  }
}

export {}
