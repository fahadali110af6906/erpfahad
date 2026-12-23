import type Database from 'better-sqlite3'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'
import {
  convertMaterialQuantity,
  CreateMaterialCategoryInputSchema,
  CreateMaterialInputSchema,
  CreateMaterialSupplierInputSchema,
  IssueMaterialToFactoryInputSchema,
  MaterialAdjustmentInputSchema,
  qtyToMilli,
  ReceiveMaterialPurchaseInputSchema,
  ReturnOrConsumeMaterialInputSchema,
  type CreateMaterialCategoryInput,
  type CreateMaterialInput,
  type CreateMaterialSupplierInput,
  type FactoryMaterialStatementRow,
  type IssueMaterialToFactoryInput,
  type MaterialAdjustmentInput,
  type MaterialCategoryRecord,
  type MaterialFactoryIssueRecord,
  type MaterialLedgerRow,
  type MaterialSupplierRecord,
  type MaterialUnit,
  type MaterialValuationSummary,
  type RawMaterialRecord,
  type ReceiveMaterialPurchaseInput,
  type ReturnOrConsumeMaterialInput
} from '../../shared/rawMaterials'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'

function getMaterialStockMilli(
  db: Database.Database,
  materialId: number,
  locationId?: number
): number {
  const row = locationId
    ? (db
        .prepare(
          `SELECT COALESCE(SUM(qty_delta_milli), 0) AS qty
           FROM raw_material_ledger WHERE material_id = ? AND location_id = ?`
        )
        .get(materialId, locationId) as { qty: number })
    : (db
        .prepare(
          `SELECT COALESCE(SUM(qty_delta_milli), 0) AS qty
           FROM raw_material_ledger WHERE material_id = ?`
        )
        .get(materialId) as { qty: number })
  return row.qty
}

function calcTotalCostPaisa(qtyMilli: number, unitCostPaisa: number): number {
  return Math.round((Math.abs(qtyMilli) * unitCostPaisa) / 1000)
}

function nextSeq(db: Database.Database, table: string, prefix: string): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${table}`)
    .get() as { max_id: number }
  return `${prefix}-${String(row.max_id + 1).padStart(6, '0')}`
}

export function listMaterialCategories(db: Database.Database): MaterialCategoryRecord[] {
  requirePermission('raw_material.view', 'List Raw Material Categories')
  const rows = db
    .prepare(`SELECT id, code, name, is_active FROM raw_material_categories ORDER BY id ASC`)
    .all() as Array<{ id: number; code: string; name: string; is_active: number }>
  return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, isActive: r.is_active === 1 }))
}

export function createMaterialCategory(
  db: Database.Database,
  rawInput: CreateMaterialCategoryInput
): MaterialCategoryRecord {
  const user = requireOwnerRole('Create Raw Material Category')
  const input = CreateMaterialCategoryInputSchema.parse(rawInput)
  const now = new Date().toISOString()
  const res = db
    .prepare(`INSERT INTO raw_material_categories (code, name, is_active, created_at) VALUES (?, ?, 1, ?)`)
    .run(input.code, input.name, now)
  const id = Number(res.lastInsertRowid)
  appendAuditEvent(db, {
    eventType: 'raw_material.category.created',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'raw_material_category',
    targetId: String(id),
    outcome: 'success',
    details: { summary: `Created raw material category ${input.code} (${input.name}).` }
  })
  return { id, code: input.code, name: input.name, isActive: true }
}

export function listRawMaterials(db: Database.Database): RawMaterialRecord[] {
  requirePermission('raw_material.view', 'List Raw Materials')
  const rows = db
    .prepare(
      `SELECT m.*, c.name AS category_name
       FROM raw_materials m
       JOIN raw_material_categories c ON c.id = m.category_id
       ORDER BY m.code ASC`
    )
    .all() as Array<{
    id: number
    code: string
    category_id: number
    category_name: string
    name: string
    base_unit: MaterialUnit
    specification: string
    variant: string
    reorder_threshold_milli: number
    avg_cost_paisa: number
    is_active: number
  }>
  return rows.map((r) => {
    const stock = getMaterialStockMilli(db, r.id)
    return {
      id: r.id,
      code: r.code,
      categoryId: r.category_id,
      categoryName: r.category_name,
      name: r.name,
      baseUnit: r.base_unit,
      specification: r.specification,
      variant: r.variant,
      reorderThresholdMilli: r.reorder_threshold_milli,
      avgCostPaisa: r.avg_cost_paisa,
      totalStockMilli: stock,
      valuationPaisa: calcTotalCostPaisa(stock, r.avg_cost_paisa),
      isLowStock: r.reorder_threshold_milli > 0 && stock <= r.reorder_threshold_milli,
      isActive: r.is_active === 1
    }
  })
}

export function createRawMaterial(
  db: Database.Database,
  rawInput: CreateMaterialInput
): RawMaterialRecord {
  const user = requireOwnerRole('Create Raw Material')
  const input = CreateMaterialInputSchema.parse(rawInput)
  const thresholdMilli = qtyToMilli(input.reorderThreshold)
  const now = new Date().toISOString()
  const res = db
    .prepare(
      `INSERT INTO raw_materials
       (code, category_id, name, base_unit, specification, variant, reorder_threshold_milli, avg_cost_paisa, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`
    )
    .run(
      input.code,
      input.categoryId,
      input.name,
      input.baseUnit,
      input.specification,
      input.variant,
      thresholdMilli,
      now,
      now
    )
  const id = Number(res.lastInsertRowid)
  appendAuditEvent(db, {
    eventType: 'raw_material.created',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'raw_material',
    targetId: String(id),
    outcome: 'success',
    details: { summary: `Created raw material ${input.code} (${input.name}, unit: ${input.baseUnit}).` }
  })
  return listRawMaterials(db).find((m) => m.id === id)!
}

export function listMaterialSuppliers(db: Database.Database): MaterialSupplierRecord[] {
  requirePermission('raw_material.view', 'List Material Suppliers')
  const rows = db
    .prepare(`SELECT id, code, name, phone, city, address, is_active FROM raw_material_suppliers ORDER BY name ASC`)
    .all() as Array<{
    id: number
    code: string
    name: string
    phone: string
    city: string
    address: string
    is_active: number
  }>
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    phone: r.phone,
    city: r.city,
    address: r.address,
    isActive: r.is_active === 1
  }))
}

export function createMaterialSupplier(
  db: Database.Database,
  rawInput: CreateMaterialSupplierInput
): MaterialSupplierRecord {
  const user = requireOwnerRole('Create Material Supplier')
  const input = CreateMaterialSupplierInputSchema.parse(rawInput)
  const now = new Date().toISOString()
  const res = db
    .prepare(
      `INSERT INTO raw_material_suppliers (code, name, phone, city, address, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    )
    .run(input.code, input.name, input.phone, input.city, input.address, now)
  const id = Number(res.lastInsertRowid)
  appendAuditEvent(db, {
    eventType: 'raw_material.supplier.created',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'raw_material_supplier',
    targetId: String(id),
    outcome: 'success',
    details: { summary: `Created raw material supplier ${input.code} (${input.name}).` }
  })
  return {
    id,
    code: input.code,
    name: input.name,
    phone: input.phone,
    city: input.city,
    address: input.address,
    isActive: true
  }
}

export function receiveMaterialPurchase(
  db: Database.Database,
  rawInput: ReceiveMaterialPurchaseInput
): { purchaseId: number; purchaseNo: string; totalAmountPaisa: number } {
  const user = requireOwnerRole('Receive Raw Material Purchase')
  const input = ReceiveMaterialPurchaseInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const pNo = nextSeq(db, 'raw_material_purchases', 'RMP')
    const pRes = db
      .prepare(
        `INSERT INTO raw_material_purchases
         (purchase_no, supplier_id, location_id, purchase_date, reference_no, total_amount_paisa, notes,
          created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      )
      .run(
        pNo,
        input.supplierId,
        input.locationId,
        input.purchaseDate,
        input.referenceNo,
        input.notes,
        user.userId,
        user.userName,
        now
      )
    const purchaseId = Number(pRes.lastInsertRowid)
    let grandTotalPaisa = 0

    for (const line of input.lines) {
      const mat = db
        .prepare(`SELECT id, code, base_unit, avg_cost_paisa FROM raw_materials WHERE id = ?`)
        .get(line.materialId) as
        | { id: number; code: string; base_unit: MaterialUnit; avg_cost_paisa: number }
        | undefined
      if (!mat) throw new Error(`Raw material #${line.materialId} not found.`)

      const qtyBase = line.inputUnit
        ? convertMaterialQuantity(line.quantity, line.inputUnit, mat.base_unit)
        : line.quantity
      const qtyMilli = qtyToMilli(qtyBase)
      if (qtyMilli <= 0) throw new Error('Received quantity must be positive.')

      const unitCostPaisa = realPkrToPaisaStrict(line.unitCostPkr)
      const lineTotalPaisa = calcTotalCostPaisa(qtyMilli, unitCostPaisa)
      grandTotalPaisa += lineTotalPaisa

      // Weighted Average Cost (WAC) recalculated atomically BEFORE inserting ledger entry
      const oldQtyMilli = Math.max(0, getMaterialStockMilli(db, mat.id))
      const newTotalQtyMilli = oldQtyMilli + qtyMilli
      const newAvgPaisa =
        newTotalQtyMilli > 0
          ? Math.round(
              (oldQtyMilli * mat.avg_cost_paisa + qtyMilli * unitCostPaisa) / newTotalQtyMilli
            )
          : unitCostPaisa

      db.prepare(`UPDATE raw_materials SET avg_cost_paisa = ?, updated_at = ? WHERE id = ?`).run(
        newAvgPaisa,
        now,
        mat.id
      )

      db.prepare(
        `INSERT INTO raw_material_purchase_lines
         (purchase_id, material_id, qty_milli, unit_cost_paisa, line_total_paisa)
         VALUES (?, ?, ?, ?, ?)`
      ).run(purchaseId, mat.id, qtyMilli, unitCostPaisa, lineTotalPaisa)

      db.prepare(
        `INSERT INTO raw_material_ledger
         (material_id, location_id, factory_id, design_id, issue_id, movement_date, movement_type,
          qty_delta_milli, unit_cost_paisa, total_cost_paisa, reference_no, notes,
          created_by_id, created_by_name, created_at)
         VALUES (?, ?, NULL, NULL, NULL, ?, 'purchase_receive', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        mat.id,
        input.locationId,
        input.purchaseDate,
        qtyMilli,
        unitCostPaisa,
        lineTotalPaisa,
        input.referenceNo,
        input.notes || `Purchase ${pNo}`,
        user.userId,
        user.userName,
        now
      )
    }

    db.prepare(`UPDATE raw_material_purchases SET total_amount_paisa = ? WHERE id = ?`).run(
      grandTotalPaisa,
      purchaseId
    )

    appendAuditEvent(db, {
      eventType: 'raw_material.purchase.received',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'raw_material_purchase',
      targetId: String(purchaseId),
      outcome: 'success',
      details: {
        summary: `Received raw material purchase ${pNo} (${input.referenceNo}), total PKR ${(grandTotalPaisa / 100).toFixed(2)}.`
      }
    })

    return { purchaseId, purchaseNo: pNo, totalAmountPaisa: grandTotalPaisa }
  })

  return tx.immediate()
}

export function listMaterialFactoryIssues(db: Database.Database): MaterialFactoryIssueRecord[] {
  requirePermission('raw_material.view', 'List Material Factory Issues')
  const rows = db
    .prepare(
      `SELECT i.*, m.code AS material_code, m.name AS material_name, m.base_unit,
              l.name AS location_name, f.name AS factory_name, d.article_code AS design_code
       FROM raw_material_factory_issues i
       JOIN raw_materials m ON m.id = i.material_id
       JOIN stock_locations l ON l.id = i.location_id
       JOIN factories f ON f.id = i.factory_id
       LEFT JOIN product_designs d ON d.id = i.design_id
       ORDER BY i.issue_date DESC, i.id DESC LIMIT 200`
    )
    .all() as Array<{
    id: number
    issue_no: string
    material_id: number
    material_code: string
    material_name: string
    base_unit: MaterialUnit
    location_id: number
    location_name: string
    factory_id: number
    factory_name: string
    design_id: number | null
    design_code: string | null
    work_order_ref: string
    issue_date: string
    issued_qty_milli: number
    returned_qty_milli: number
    consumed_qty_milli: number
    wastage_qty_milli: number
    unit_cost_paisa: number
    issued_value_paisa: number
    status: 'open' | 'reconciled'
    notes: string
  }>
  return rows.map((r) => ({
    id: r.id,
    issueNo: r.issue_no,
    materialId: r.material_id,
    materialCode: r.material_code,
    materialName: r.material_name,
    baseUnit: r.base_unit,
    locationId: r.location_id,
    locationName: r.location_name,
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    designId: r.design_id,
    designCode: r.design_code,
    workOrderRef: r.work_order_ref,
    issueDate: r.issue_date,
    issuedQtyMilli: r.issued_qty_milli,
    returnedQtyMilli: r.returned_qty_milli,
    consumedQtyMilli: r.consumed_qty_milli,
    wastageQtyMilli: r.wastage_qty_milli,
    outstandingQtyMilli:
      r.issued_qty_milli - r.returned_qty_milli - r.consumed_qty_milli - r.wastage_qty_milli,
    unitCostPaisa: r.unit_cost_paisa,
    issuedValuePaisa: r.issued_value_paisa,
    status: r.status,
    notes: r.notes
  }))
}

export function issueMaterialToFactory(
  db: Database.Database,
  rawInput: IssueMaterialToFactoryInput
): MaterialFactoryIssueRecord {
  const user = requireOwnerRole('Issue Raw Material to Factory')
  const input = IssueMaterialToFactoryInputSchema.parse(rawInput)
  const qtyMilli = qtyToMilli(input.quantity)
  if (qtyMilli <= 0) throw new Error('Issue quantity must be greater than zero.')
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const mat = db
      .prepare(`SELECT id, code, avg_cost_paisa FROM raw_materials WHERE id = ?`)
      .get(input.materialId) as { id: number; code: string; avg_cost_paisa: number } | undefined
    if (!mat) throw new Error('Raw material not found.')

    const factory = db
      .prepare(`SELECT id, name, status FROM factories WHERE id = ?`)
      .get(input.factoryId) as { id: number; name: string; status: string } | undefined
    if (!factory) throw new Error('Factory not found (must be unified factories.id entity).')
    if (factory.status !== 'active') throw new Error(`Factory "${factory.name}" is inactive.`)

    const availableMilli = getMaterialStockMilli(db, input.materialId, input.locationId)
    if (availableMilli < qtyMilli) {
      throw new Error(
        `Insufficient stock for ${mat.code}. Available: ${(availableMilli / 1000).toFixed(3)}, Requested: ${(qtyMilli / 1000).toFixed(3)}.`
      )
    }

    const issueNo = nextSeq(db, 'raw_material_factory_issues', 'RMI')
    const totalCostPaisa = calcTotalCostPaisa(qtyMilli, mat.avg_cost_paisa)

    const iRes = db
      .prepare(
        `INSERT INTO raw_material_factory_issues
         (issue_no, material_id, location_id, factory_id, design_id, work_order_ref, issue_date,
          reference_no, issued_qty_milli, unit_cost_paisa, issued_value_paisa, status, notes,
          created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`
      )
      .run(
        issueNo,
        input.materialId,
        input.locationId,
        input.factoryId,
        input.designId ?? null,
        input.workOrderRef,
        input.issueDate,
        input.referenceNo,
        qtyMilli,
        mat.avg_cost_paisa,
        totalCostPaisa,
        input.notes,
        user.userId,
        user.userName,
        now
      )
    const issueId = Number(iRes.lastInsertRowid)

    db.prepare(
      `INSERT INTO raw_material_ledger
       (material_id, location_id, factory_id, design_id, issue_id, movement_date, movement_type,
        qty_delta_milli, unit_cost_paisa, total_cost_paisa, reference_no, notes,
        created_by_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'issue_to_factory', ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      input.materialId,
      input.locationId,
      input.factoryId,
      input.designId ?? null,
      issueId,
      input.issueDate,
      -qtyMilli,
      mat.avg_cost_paisa,
      totalCostPaisa,
      input.referenceNo,
      input.notes || `Issued to ${factory.name} (${issueNo})`,
      user.userId,
      user.userName,
      now
    )

    appendAuditEvent(db, {
      eventType: 'raw_material.issued',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'raw_material_issue',
      targetId: String(issueId),
      outcome: 'success',
      details: {
        summary: `Issued ${(qtyMilli / 1000).toFixed(3)} of ${mat.code} to factory ${factory.name} (${issueNo}).`
      }
    })

    return issueId
  })

  const id = tx.immediate()
  return listMaterialFactoryIssues(db).find((i) => i.id === id)!
}

export function reconcileMaterialIssue(
  db: Database.Database,
  rawInput: ReturnOrConsumeMaterialInput
): MaterialFactoryIssueRecord {
  const user = requireOwnerRole('Record Material Return / Consumption / Wastage')
  const input = ReturnOrConsumeMaterialInputSchema.parse(rawInput)
  const qtyMilli = qtyToMilli(input.quantity)
  if (qtyMilli <= 0) throw new Error('Quantity must be greater than zero.')
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const issue = db
      .prepare(`SELECT * FROM raw_material_factory_issues WHERE id = ?`)
      .get(input.issueId) as {
      id: number
      issue_no: string
      material_id: number
      location_id: number
      factory_id: number
      design_id: number | null
      issued_qty_milli: number
      returned_qty_milli: number
      consumed_qty_milli: number
      wastage_qty_milli: number
      unit_cost_paisa: number
    } | undefined
    if (!issue) throw new Error('Material issue record not found.')

    const outstanding =
      issue.issued_qty_milli -
      issue.returned_qty_milli -
      issue.consumed_qty_milli -
      issue.wastage_qty_milli
    if (qtyMilli > outstanding) {
      throw new Error(
        `Quantity exceeds outstanding issued material (${(outstanding / 1000).toFixed(3)} remaining).`
      )
    }

    const newRet = issue.returned_qty_milli + (input.action === 'return_from_factory' ? qtyMilli : 0)
    const newCons = issue.consumed_qty_milli + (input.action === 'consumption' ? qtyMilli : 0)
    const newWaste = issue.wastage_qty_milli + (input.action === 'wastage' ? qtyMilli : 0)
    const status = newRet + newCons + newWaste === issue.issued_qty_milli ? 'reconciled' : 'open'

    db.prepare(
      `UPDATE raw_material_factory_issues
       SET returned_qty_milli = ?, consumed_qty_milli = ?, wastage_qty_milli = ?, status = ?
       WHERE id = ?`
    ).run(newRet, newCons, newWaste, status, issue.id)

    // Only returns add back to warehouse/shop stock; consumption & wastage already left stock upon issue
    const deltaMilli = input.action === 'return_from_factory' ? qtyMilli : 0
    const totalCostPaisa = calcTotalCostPaisa(qtyMilli, issue.unit_cost_paisa)

    db.prepare(
      `INSERT INTO raw_material_ledger
       (material_id, location_id, factory_id, design_id, issue_id, movement_date, movement_type,
        qty_delta_milli, unit_cost_paisa, total_cost_paisa, reference_no, notes,
        created_by_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      issue.material_id,
      issue.location_id,
      issue.factory_id,
      issue.design_id,
      issue.id,
      input.actionDate,
      input.action,
      deltaMilli,
      issue.unit_cost_paisa,
      totalCostPaisa,
      input.referenceNo,
      input.notes || `${input.action} on ${issue.issue_no}`,
      user.userId,
      user.userName,
      now
    )

    appendAuditEvent(db, {
      eventType: `raw_material.${input.action}`,
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'raw_material_issue',
      targetId: String(issue.id),
      outcome: 'success',
      details: {
        summary: `Recorded ${input.action} of ${(qtyMilli / 1000).toFixed(3)} on ${issue.issue_no} (status: ${status}).`
      }
    })
  })

  tx.immediate()
  return listMaterialFactoryIssues(db).find((i) => i.id === input.issueId)!
}

export function postMaterialAdjustment(
  db: Database.Database,
  rawInput: MaterialAdjustmentInput
): RawMaterialRecord {
  const user = requireOwnerRole('Approve Raw Material Stock Adjustment')
  const input = MaterialAdjustmentInputSchema.parse(rawInput)
  const countedMilli = qtyToMilli(input.countedQuantity)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const mat = db
      .prepare(`SELECT id, code, avg_cost_paisa FROM raw_materials WHERE id = ?`)
      .get(input.materialId) as { id: number; code: string; avg_cost_paisa: number } | undefined
    if (!mat) throw new Error('Raw material not found.')

    const currentMilli = getMaterialStockMilli(db, input.materialId, input.locationId)
    const diffMilli = countedMilli - currentMilli
    if (diffMilli === 0) throw new Error('Counted quantity matches system stock — no adjustment needed.')

    const movementType =
      input.adjustmentType === 'wastage'
        ? 'wastage'
        : diffMilli > 0
          ? 'adjustment_in'
          : 'adjustment_out'

    if (input.adjustmentType !== 'physical_count' && diffMilli > 0) {
      throw new Error('Wastage/damaged write-off cannot increase stock.')
    }

    db.prepare(
      `INSERT INTO raw_material_ledger
       (material_id, location_id, factory_id, design_id, issue_id, movement_date, movement_type,
        qty_delta_milli, unit_cost_paisa, total_cost_paisa, reference_no, notes,
        created_by_id, created_by_name, created_at)
       VALUES (?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      mat.id,
      input.locationId,
      input.adjustmentDate,
      movementType,
      diffMilli,
      mat.avg_cost_paisa,
      calcTotalCostPaisa(diffMilli, mat.avg_cost_paisa),
      `ADJ-${Date.now()}`,
      input.reason,
      user.userId,
      user.userName,
      now
    )

    appendAuditEvent(db, {
      eventType: 'raw_material.adjustment.posted',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'raw_material',
      targetId: String(mat.id),
      outcome: 'success',
      details: {
        summary: `Adjusted ${mat.code} by ${(diffMilli / 1000).toFixed(3)} (${input.adjustmentType}): ${input.reason}`
      }
    })
  })

  tx.immediate()
  return listRawMaterials(db).find((m) => m.id === input.materialId)!
}

export function listMaterialLedger(db: Database.Database): MaterialLedgerRow[] {
  requirePermission('raw_material.view', 'List Raw Material Ledger')
  const rows = db
    .prepare(
      `SELECT l.*, m.code AS material_code, m.name AS material_name, m.base_unit,
              loc.name AS location_name, f.name AS factory_name, d.article_code AS design_code
       FROM raw_material_ledger l
       JOIN raw_materials m ON m.id = l.material_id
       JOIN stock_locations loc ON loc.id = l.location_id
       LEFT JOIN factories f ON f.id = l.factory_id
       LEFT JOIN product_designs d ON d.id = l.design_id
       ORDER BY l.movement_date DESC, l.id DESC LIMIT 300`
    )
    .all() as Array<{
    id: number
    material_id: number
    material_code: string
    material_name: string
    base_unit: MaterialUnit
    location_name: string
    factory_name: string | null
    design_code: string | null
    movement_date: string
    movement_type: string
    qty_delta_milli: number
    unit_cost_paisa: number
    total_cost_paisa: number
    reference_no: string
    notes: string
    created_by_name: string
    created_at: string
  }>
  return rows.map((r) => ({
    id: r.id,
    materialId: r.material_id,
    materialCode: r.material_code,
    materialName: r.material_name,
    baseUnit: r.base_unit,
    locationName: r.location_name,
    factoryName: r.factory_name,
    designCode: r.design_code,
    movementDate: r.movement_date,
    movementType: r.movement_type,
    qtyDeltaMilli: r.qty_delta_milli,
    unitCostPaisa: r.unit_cost_paisa,
    totalCostPaisa: r.total_cost_paisa,
    referenceNo: r.reference_no,
    notes: r.notes,
    createdByName: r.created_by_name,
    createdAt: r.created_at
  }))
}

export function getFactoryMaterialStatement(
  db: Database.Database,
  factoryId?: number
): FactoryMaterialStatementRow[] {
  requirePermission('raw_material.view', 'Get Factory Material Statement')
  const where = factoryId ? 'WHERE i.factory_id = ?' : ''
  const args = factoryId ? [factoryId] : []
  const rows = db
    .prepare(
      `SELECT i.factory_id, f.name AS factory_name,
              i.material_id, m.code AS material_code, m.name AS material_name, m.base_unit,
              SUM(i.issued_qty_milli) AS issued_milli,
              SUM(i.returned_qty_milli) AS returned_milli,
              SUM(i.consumed_qty_milli) AS consumed_milli,
              SUM(i.wastage_qty_milli) AS wastage_milli,
              SUM(ROUND(((i.issued_qty_milli - i.returned_qty_milli - i.consumed_qty_milli - i.wastage_qty_milli) * i.unit_cost_paisa) / 1000.0)) AS outstanding_val
       FROM raw_material_factory_issues i
       JOIN factories f ON f.id = i.factory_id
       JOIN raw_materials m ON m.id = i.material_id
       ${where}
       GROUP BY i.factory_id, i.material_id
       ORDER BY f.name ASC, m.code ASC`
    )
    .all(...args) as Array<{
    factory_id: number
    factory_name: string
    material_id: number
    material_code: string
    material_name: string
    base_unit: MaterialUnit
    issued_milli: number
    returned_milli: number
    consumed_milli: number
    wastage_milli: number
    outstanding_val: number
  }>
  return rows.map((r) => ({
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    materialId: r.material_id,
    materialCode: r.material_code,
    materialName: r.material_name,
    baseUnit: r.base_unit,
    issuedMilli: r.issued_milli,
    returnedMilli: r.returned_milli,
    consumedMilli: r.consumed_milli,
    wastageMilli: r.wastage_milli,
    outstandingMilli: r.issued_milli - r.returned_milli - r.consumed_milli - r.wastage_milli,
    outstandingValuePaisa: r.outstanding_val ?? 0
  }))
}

export function getMaterialValuationSummary(db: Database.Database): MaterialValuationSummary {
  requirePermission('raw_material.view', 'Get Raw Material Valuation Summary')
  const mats = listRawMaterials(db)
  const stmt = getFactoryMaterialStatement(db)
  return {
    costMethod: 'weighted_average',
    totalMaterials: mats.length,
    lowStockCount: mats.filter((m) => m.isLowStock).length,
    totalInventoryValuePaisa: mats.reduce((s, m) => s + m.valuationPaisa, 0),
    totalOutstandingAtFactoriesPaisa: stmt.reduce((s, r) => s + r.outstandingValuePaisa, 0)
  }
}
