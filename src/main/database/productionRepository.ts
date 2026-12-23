import type Database from 'better-sqlite3'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'
import {
  buildStrictSizeDistribution,
  CreateProductionOrderInputSchema,
  LinkProductionIssueInputSchema,
  pairsPerPacketFor,
  ReceiveFinishedGoodsInputSchema,
  RecordProductionCostInputSchema,
  type CreateProductionOrderInput,
  type LinkProductionIssueInput,
  type ProductionBomLineRecord,
  type ProductionFinishedReceiptRecord,
  type ProductionOrderRecord,
  type ProductionPackingType,
  type ProductionReportRow,
  type ReceiveFinishedGoodsInput,
  type RecordProductionCostInput
} from '../../shared/production'
import { qtyToMilli } from '../../shared/rawMaterials'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'

function nextSeq(db: Database.Database, table: string, prefix: string): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${table}`)
    .get() as { max_id: number }
  return `${prefix}-${String(row.max_id + 1).padStart(6, '0')}`
}

function getOrderRecord(db: Database.Database, orderId: number): ProductionOrderRecord {
  const o = db
    .prepare(
      `SELECT p.*, f.name AS factory_name, d.article_code AS design_code, d.name AS design_name,
              c.color_name
       FROM production_orders p
       JOIN factories f ON f.id = p.factory_id
       JOIN product_designs d ON d.id = p.design_id
       JOIN product_colors c ON c.id = p.color_id
       WHERE p.id = ?`
    )
    .get(orderId) as
    | {
        id: number
        order_no: string
        factory_id: number
        factory_name: string
        design_id: number
        design_code: string
        design_name: string
        color_id: number
        color_name: string
        packing_type: ProductionPackingType
        planned_packets: number
        planned_pairs: number
        received_packets: number
        received_pairs: number
        labor_rate_per_pair_paisa: number
        order_date: string
        expected_completion_date: string | null
        status: ProductionOrderRecord['status']
        notes: string
      }
    | undefined
  if (!o) throw new Error('Production order not found.')

  const bomRows = db
    .prepare(
      `SELECT b.*, m.code AS material_code, m.name AS material_name, m.base_unit
       FROM production_order_boms b
       JOIN raw_materials m ON m.id = b.material_id
       WHERE b.order_id = ?
       ORDER BY m.code ASC`
    )
    .all(orderId) as Array<{
    id: number
    material_id: number
    material_code: string
    material_name: string
    base_unit: string
    qty_per_pair_milli: number
    planned_qty_milli: number
    unit_cost_paisa: number
  }>

  const linkedAgg = db
    .prepare(
      `SELECT i.material_id,
              SUM(i.issued_qty_milli) AS issued_milli,
              SUM(i.returned_qty_milli) AS returned_milli,
              SUM(i.consumed_qty_milli) AS consumed_milli,
              SUM(i.wastage_qty_milli) AS wastage_milli,
              SUM(ROUND(((i.consumed_qty_milli + i.wastage_qty_milli) * i.unit_cost_paisa) / 1000.0)) AS mat_cost_paisa
       FROM production_material_links l
       JOIN raw_material_factory_issues i ON i.id = l.issue_id
       WHERE l.order_id = ?
       GROUP BY i.material_id`
    )
    .all(orderId) as Array<{
    material_id: number
    issued_milli: number
    returned_milli: number
    consumed_milli: number
    wastage_milli: number
    mat_cost_paisa: number
  }>
  const aggByMat = new Map(linkedAgg.map((r) => [r.material_id, r]))

  const boms: ProductionBomLineRecord[] = bomRows.map((b) => {
    const agg = aggByMat.get(b.material_id)
    const consumed = agg?.consumed_milli ?? 0
    const wastage = agg?.wastage_milli ?? 0
    return {
      id: b.id,
      materialId: b.material_id,
      materialCode: b.material_code,
      materialName: b.material_name,
      baseUnit: b.base_unit,
      qtyPerPairMilli: b.qty_per_pair_milli,
      plannedQtyMilli: b.planned_qty_milli,
      actualIssuedMilli: agg?.issued_milli ?? 0,
      actualConsumedMilli: consumed,
      actualReturnedMilli: agg?.returned_milli ?? 0,
      actualWastageMilli: wastage,
      varianceMilli: consumed + wastage - b.planned_qty_milli,
      unitCostPaisa: b.unit_cost_paisa
    }
  })

  const rcptRows = db
    .prepare(
      `SELECT r.*, loc.name AS location_name
       FROM production_finished_receipts r
       JOIN stock_locations loc ON loc.id = r.location_id
       WHERE r.order_id = ?
       ORDER BY r.receipt_date ASC, r.id ASC`
    )
    .all(orderId) as Array<{
    id: number
    receipt_no: string
    order_id: number
    location_id: number
    location_name: string
    receipt_date: string
    packing_type: ProductionPackingType
    packet_count: number
    total_pairs: number
    stock_tx_id: number
    labor_cost_paisa: number
    material_cost_paisa: number
    total_cost_paisa: number
    unit_cost_per_pair_paisa: number
    reference_no: string
    notes: string
    created_by_name: string
    created_at: string
  }>
  const receipts: ProductionFinishedReceiptRecord[] = rcptRows.map((r) => ({
    id: r.id,
    receiptNo: r.receipt_no,
    orderId: r.order_id,
    locationId: r.location_id,
    locationName: r.location_name,
    receiptDate: r.receipt_date,
    packingType: r.packing_type,
    packetCount: r.packet_count,
    totalPairs: r.total_pairs,
    stockTxId: r.stock_tx_id,
    laborCostPaisa: r.labor_cost_paisa,
    materialCostPaisa: r.material_cost_paisa,
    totalCostPaisa: r.total_cost_paisa,
    unitCostPerPairPaisa: r.unit_cost_per_pair_paisa,
    referenceNo: r.reference_no,
    notes: r.notes,
    createdByName: r.created_by_name,
    createdAt: r.created_at
  }))

  const costEntries = db
    .prepare(
      `SELECT cost_type, COALESCE(SUM(amount_paisa), 0) AS s
       FROM production_cost_entries
       WHERE order_id = ? AND status = 'approved'
       GROUP BY cost_type`
    )
    .all(orderId) as Array<{ cost_type: string; s: number }>
  const costMap = new Map(costEntries.map((c) => [c.cost_type, c.s]))

  const linkedMaterialCost = linkedAgg.reduce((s, r) => s + (r.mat_cost_paisa ?? 0), 0)
  const extraMaterialCost = costMap.get('material_deduction') ?? 0
  const totalMaterialCostPaisa = linkedMaterialCost + extraMaterialCost
  const totalLaborCostPaisa =
    o.received_pairs * o.labor_rate_per_pair_paisa + (costMap.get('labor') ?? 0)
  const totalOtherCostPaisa = costMap.get('other_cost') ?? 0

  return {
    id: o.id,
    orderNo: o.order_no,
    factoryId: o.factory_id,
    factoryName: o.factory_name,
    designId: o.design_id,
    designCode: o.design_code,
    designName: o.design_name,
    colorId: o.color_id,
    colorName: o.color_name,
    packingType: o.packing_type,
    plannedPackets: o.planned_packets,
    plannedPairs: o.planned_pairs,
    receivedPackets: o.received_packets,
    receivedPairs: o.received_pairs,
    remainingPackets: o.planned_packets - o.received_packets,
    laborRatePerPairPaisa: o.labor_rate_per_pair_paisa,
    totalMaterialCostPaisa,
    totalLaborCostPaisa,
    totalOtherCostPaisa,
    totalProductionCostPaisa: totalMaterialCostPaisa + totalLaborCostPaisa + totalOtherCostPaisa,
    orderDate: o.order_date,
    expectedCompletionDate: o.expected_completion_date,
    status: o.status,
    notes: o.notes,
    boms,
    receipts
  }
}

export function listProductionOrders(db: Database.Database): ProductionOrderRecord[] {
  requirePermission('production.view', 'List Production Orders')
  const ids = db
    .prepare(`SELECT id FROM production_orders ORDER BY order_date DESC, id DESC LIMIT 200`)
    .all() as Array<{ id: number }>
  return ids.map((r) => getOrderRecord(db, r.id))
}

export function createProductionOrder(
  db: Database.Database,
  rawInput: CreateProductionOrderInput
): ProductionOrderRecord {
  const user = requireOwnerRole('Create Production Order')
  const input = CreateProductionOrderInputSchema.parse(rawInput)
  const plannedPairs = input.plannedPackets * pairsPerPacketFor(input.packingType)
  const laborRatePaisa = realPkrToPaisaStrict(input.laborRatePerPairPkr)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const factory = db
      .prepare(`SELECT id, name, status FROM factories WHERE id = ?`)
      .get(input.factoryId) as { id: number; name: string; status: string } | undefined
    if (!factory || factory.status !== 'active') {
      throw new Error('Active unified factory (factories.id) is required.')
    }

    const color = db
      .prepare(`SELECT id FROM product_colors WHERE id = ? AND design_id = ?`)
      .get(input.colorId, input.designId)
    if (!color) throw new Error('Color does not belong to the selected design.')

    const orderNo = nextSeq(db, 'production_orders', 'WO')
    const res = db
      .prepare(
        `INSERT INTO production_orders
         (order_no, factory_id, design_id, color_id, packing_type, planned_packets, planned_pairs,
          received_packets, received_pairs, labor_rate_per_pair_paisa, order_date,
          expected_completion_date, status, notes, created_by_id, created_by_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'in_production', ?, ?, ?, ?, ?)`
      )
      .run(
        orderNo,
        input.factoryId,
        input.designId,
        input.colorId,
        input.packingType,
        input.plannedPackets,
        plannedPairs,
        laborRatePaisa,
        input.orderDate,
        input.expectedCompletionDate ?? null,
        input.notes,
        user.userId,
        user.userName,
        now,
        now
      )
    const orderId = Number(res.lastInsertRowid)

    for (const bom of input.bomLines) {
      const mat = db
        .prepare(`SELECT id, avg_cost_paisa FROM raw_materials WHERE id = ?`)
        .get(bom.materialId) as { id: number; avg_cost_paisa: number } | undefined
      if (!mat) throw new Error(`Raw material #${bom.materialId} not found.`)
      const perPairMilli = qtyToMilli(bom.qtyPerPair)
      const plannedQtyMilli = perPairMilli * plannedPairs
      db.prepare(
        `INSERT INTO production_order_boms
         (order_id, material_id, qty_per_pair_milli, planned_qty_milli, unit_cost_paisa)
         VALUES (?, ?, ?, ?, ?)`
      ).run(orderId, mat.id, perPairMilli, plannedQtyMilli, mat.avg_cost_paisa)
    }

    appendAuditEvent(db, {
      eventType: 'production.order.created',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'production_order',
      targetId: String(orderId),
      outcome: 'success',
      details: {
        summary: `Created work order ${orderNo} (${input.plannedPackets} × ${input.packingType} = ${plannedPairs} pairs) for ${factory.name}.`
      }
    })
    return orderId
  })

  const id = tx.immediate()
  return getOrderRecord(db, id)
}

export function linkMaterialIssueToOrder(
  db: Database.Database,
  rawInput: LinkProductionIssueInput
): ProductionOrderRecord {
  const user = requireOwnerRole('Link Material Issue to Production Order')
  const input = LinkProductionIssueInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const order = db
      .prepare(`SELECT id, order_no, factory_id FROM production_orders WHERE id = ?`)
      .get(input.orderId) as { id: number; order_no: string; factory_id: number } | undefined
    if (!order) throw new Error('Production order not found.')

    const issue = db
      .prepare(`SELECT id, issue_no, factory_id FROM raw_material_factory_issues WHERE id = ?`)
      .get(input.issueId) as { id: number; issue_no: string; factory_id: number } | undefined
    if (!issue) throw new Error('Material issue not found.')
    if (issue.factory_id !== order.factory_id) {
      throw new Error('Material issue factory must match the production order factory.')
    }

    db.prepare(
      `INSERT INTO production_material_links (order_id, issue_id, created_at) VALUES (?, ?, ?)`
    ).run(order.id, issue.id, now)

    appendAuditEvent(db, {
      eventType: 'production.material.linked',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'production_order',
      targetId: String(order.id),
      outcome: 'success',
      details: { summary: `Linked material issue ${issue.issue_no} to work order ${order.order_no}.` }
    })
  })
  tx.immediate()
  return getOrderRecord(db, input.orderId)
}

export function receiveFinishedGoods(
  db: Database.Database,
  rawInput: ReceiveFinishedGoodsInput
): ProductionOrderRecord {
  const user = requireOwnerRole('Receive Production Finished Goods')
  const input = ReceiveFinishedGoodsInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const order = db
      .prepare(`SELECT * FROM production_orders WHERE id = ?`)
      .get(input.orderId) as {
      id: number
      order_no: string
      factory_id: number
      design_id: number
      color_id: number
      packing_type: ProductionPackingType
      planned_packets: number
      received_packets: number
      received_pairs: number
      labor_rate_per_pair_paisa: number
      status: string
    } | undefined
    if (!order) throw new Error('Production order not found.')
    if (order.status === 'cancelled' || order.status === 'completed') {
      throw new Error(`Cannot receive finished goods for order in status "${order.status}".`)
    }
    const remaining = order.planned_packets - order.received_packets
    if (input.packetCount > remaining) {
      throw new Error(
        `Packet count (${input.packetCount}) exceeds remaining planned packets (${remaining}).`
      )
    }

    const totalPairs = input.packetCount * pairsPerPacketFor(order.packing_type)
    const sizeDist = buildStrictSizeDistribution(order.packing_type, input.packetCount)
    const rcptNo = nextSeq(db, 'production_finished_receipts', 'PRCV')
    const stockRef = `PROD-${order.order_no}-${input.referenceNo}`

    const stRes = db
      .prepare(
        `INSERT INTO stock_transactions
         (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
          reason, notes, user_id, user_name, user_role, created_at)
         VALUES (?, 'factory_purchase_inward', ?, NULL, ?, 'Production Receipt', ?, ?, ?, ?, ?)`
      )
      .run(
        stockRef,
        input.receiptDate,
        input.locationId,
        input.notes || `Finished goods receipt ${rcptNo} for ${order.order_no}`,
        user.userId,
        user.userName,
        user.userRole,
        now
      )
    const stockTxId = Number(stRes.lastInsertRowid)

    const insertLine = db.prepare(
      `INSERT INTO stock_transaction_lines
       (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const upsertBal = db.prepare(
      `INSERT INTO stock_balances (design_id, color_id, location_id, size, quantity_pairs, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(design_id, color_id, location_id, size)
       DO UPDATE SET quantity_pairs = quantity_pairs + excluded.quantity_pairs, updated_at = excluded.updated_at`
    )
    for (const s of sizeDist) {
      insertLine.run(
        stockTxId,
        order.design_id,
        order.color_id,
        input.locationId,
        s.size,
        s.pairs,
        order.packing_type,
        input.packetCount,
        now
      )
      upsertBal.run(order.design_id, order.color_id, input.locationId, s.size, s.pairs, now)
    }

    const laborCostPaisa = totalPairs * order.labor_rate_per_pair_paisa
    const linkedMatRow = db
      .prepare(
        `SELECT COALESCE(SUM(ROUND(((i.consumed_qty_milli + i.wastage_qty_milli) * i.unit_cost_paisa) / 1000.0)), 0) AS mat_cost
         FROM production_material_links l
         JOIN raw_material_factory_issues i ON i.id = l.issue_id
         WHERE l.order_id = ?`
      )
      .get(order.id) as { mat_cost: number }
    const plannedTotalPairs = order.planned_packets * pairsPerPacketFor(order.packing_type)
    const matCostPaisa = Math.round((linkedMatRow.mat_cost * totalPairs) / plannedTotalPairs)
    const totalCostPaisa = laborCostPaisa + matCostPaisa
    const unitCostPaisa = Math.round(totalCostPaisa / totalPairs)

    db.prepare(
      `INSERT INTO production_finished_receipts
       (receipt_no, order_id, location_id, receipt_date, packing_type, packet_count, total_pairs,
        stock_tx_id, labor_cost_paisa, material_cost_paisa, total_cost_paisa, unit_cost_per_pair_paisa,
        reference_no, notes, created_by_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      rcptNo,
      order.id,
      input.locationId,
      input.receiptDate,
      order.packing_type,
      input.packetCount,
      totalPairs,
      stockTxId,
      laborCostPaisa,
      matCostPaisa,
      totalCostPaisa,
      unitCostPaisa,
      input.referenceNo,
      input.notes,
      user.userId,
      user.userName,
      now
    )

    const newRecvPackets = order.received_packets + input.packetCount
    const newRecvPairs = order.received_pairs + totalPairs
    const newStatus = newRecvPackets === order.planned_packets ? 'completed' : 'partially_received'

    db.prepare(
      `UPDATE production_orders
       SET received_packets = ?, received_pairs = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).run(newRecvPackets, newRecvPairs, newStatus, now, order.id)

    appendAuditEvent(db, {
      eventType: 'production.goods.received',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'production_order',
      targetId: String(order.id),
      outcome: 'success',
      details: {
        summary: `Received ${input.packetCount} × ${order.packing_type} (${totalPairs} pairs) for ${order.order_no} (${rcptNo}).`
      }
    })
  })

  tx.immediate()
  return getOrderRecord(db, input.orderId)
}

export function recordProductionCost(
  db: Database.Database,
  rawInput: RecordProductionCostInput
): ProductionOrderRecord {
  const user = requireOwnerRole('Approve Production Cost Entry')
  const input = RecordProductionCostInputSchema.parse(rawInput)
  const amountPaisa = realPkrToPaisaStrict(input.amountPkr)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const order = db
      .prepare(`SELECT id, order_no FROM production_orders WHERE id = ?`)
      .get(input.orderId) as { id: number; order_no: string } | undefined
    if (!order) throw new Error('Production order not found.')

    db.prepare(
      `INSERT INTO production_cost_entries
       (order_id, cost_type, amount_paisa, effective_date, reference_no, notes, status,
        created_by_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?)`
    ).run(
      order.id,
      input.costType,
      amountPaisa,
      input.effectiveDate,
      input.referenceNo,
      input.notes,
      user.userId,
      user.userName,
      now
    )

    appendAuditEvent(db, {
      eventType: 'production.cost.approved',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'production_order',
      targetId: String(order.id),
      outcome: 'success',
      details: {
        summary: `Approved ${input.costType} PKR ${(amountPaisa / 100).toFixed(2)} for ${order.order_no} (${input.referenceNo}).`
      }
    })
  })
  tx.immediate()
  return getOrderRecord(db, input.orderId)
}

export function getProductionReport(db: Database.Database): ProductionReportRow[] {
  requirePermission('production.view', 'Get Production Report')
  const orders = listProductionOrders(db)
  const grouped = new Map<string, ProductionReportRow>()
  for (const o of orders) {
    const key = `${o.factoryId}|${o.designCode}|${o.colorName}`
    const cur = grouped.get(key) ?? {
      factoryId: o.factoryId,
      factoryName: o.factoryName,
      designCode: o.designCode,
      colorName: o.colorName,
      orderCount: 0,
      plannedPairs: 0,
      receivedPairs: 0,
      totalMaterialCostPaisa: 0,
      totalLaborCostPaisa: 0,
      totalProductionCostPaisa: 0
    }
    cur.orderCount += 1
    cur.plannedPairs += o.plannedPairs
    cur.receivedPairs += o.receivedPairs
    cur.totalMaterialCostPaisa += o.totalMaterialCostPaisa
    cur.totalLaborCostPaisa += o.totalLaborCostPaisa
    cur.totalProductionCostPaisa += o.totalProductionCostPaisa
    grouped.set(key, cur)
  }
  return [...grouped.values()]
}
