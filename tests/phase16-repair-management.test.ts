import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import { createCustomer } from '../src/main/database/customerRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { createFactory } from '../src/main/database/purchaseRepository'
import {
  approveRepairCostDeduction,
  createRepairCase,
  getRepairFactoryReport,
  transitionRepairStatus
} from '../src/main/database/repairRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-p16', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p16', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 16 — Repair Management', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p16-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p16', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p16', SALESMAN.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('tracks full repair lifecycle, factory-paid cost deduction, duplicate block, no sellable stock movement & RBAC', () => {
    const { db, dir } = setup()
    const factory = createFactory(db, {
      code: 'FAC-16',
      name: 'Repair Factory Unit',
      contactPerson: '',
      phone: '03003334445',
      city: 'Lahore',
      address: '',
      notes: ''
    })
    const design = createDesign(
      db,
      {
        articleCode: 'RPR-D1',
        name: 'Heel 16',
        description: '',
        status: 'active',
        perPairPrice: 1200,
        colors: [{ colorName: 'Black', hexCode: '#000000' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    const cust = createCustomer(db, {
      name: 'Kamran Footwear',
      customerType: 'wholesaler',
      contactPerson: '',
      phone: '03007778889',
      city: 'Faisalabad',
      address: '',
      notes: ''
    })

    const r = createRepairCase(db, {
      customerId: cust.id,
      designId: design.id,
      colorId: design.colors[0].id,
      size: 38,
      factoryId: factory.id,
      defectDescription: 'Loose heel cap',
      repairInstructions: 'Replace steel pin and re-glue',
      evidenceNote: 'Photo #1',
      dueDate: '2026-01-01' // overdue check
    })
    expect(r.status).toBe('created')
    expect(r.isOverdue).toBe(true)

    // Invalid jump blocked
    expect(() =>
      transitionRepairStatus(db, {
        repairId: r.id,
        targetStatus: 'returned_to_customer',
        eventDate: '2026-04-02',
        handoverRef: '',
        notes: ''
      })
    ).toThrow(/Invalid repair status transition/i)

    // Full valid lifecycle
    transitionRepairStatus(db, { repairId: r.id, targetStatus: 'sent_to_factory', eventDate: '2026-04-02', handoverRef: 'CH-1', notes: '' })
    transitionRepairStatus(db, { repairId: r.id, targetStatus: 'received_by_factory', eventDate: '2026-04-03', handoverRef: '', notes: '' })
    transitionRepairStatus(db, { repairId: r.id, targetStatus: 'in_progress', eventDate: '2026-04-03', handoverRef: '', notes: '' })
    transitionRepairStatus(db, { repairId: r.id, targetStatus: 'repaired', eventDate: '2026-04-04', handoverRef: '', notes: '' })
    transitionRepairStatus(db, { repairId: r.id, targetStatus: 'qc_passed', eventDate: '2026-04-04', handoverRef: '', notes: 'Looks good' })

    // Approve factory-paid repair cost (PKR 250) -> posts factory deduction
    const costed = approveRepairCostDeduction(db, {
      repairId: r.id,
      costPkr: 250,
      effectiveDate: '2026-04-04',
      notes: 'Factory pays repair'
    })
    expect(costed.costApproved).toBe(true)
    expect(costed.repairCostPaisa).toBe(25000)

    // Duplicate cost posting blocked
    expect(() =>
      approveRepairCostDeduction(db, { repairId: r.id, costPkr: 250, effectiveDate: '2026-04-04', notes: '' })
    ).toThrow(/already been approved/i)

    // Direct return to customer
    const completed = transitionRepairStatus(db, {
      repairId: r.id,
      targetStatus: 'returned_to_customer',
      eventDate: '2026-04-05',
      handoverRef: 'CUST-ACK-1',
      notes: 'Received by Kamran'
    })
    expect(completed.status).toBe('returned_to_customer')
    expect(completed.customerReturnedDate).toBe('2026-04-05')
    expect(completed.isOverdue).toBe(false)
    expect(completed.events.length).toBe(7)

    // Verify ZERO sellable stock movement & immutable events trigger
    expect((db.prepare(`SELECT COUNT(*) AS cnt FROM stock_transaction_lines`).get() as { cnt: number }).cnt).toBe(0)
    expect(() => db.prepare(`UPDATE repair_case_events SET notes = 'hack'`).run()).toThrow(/immutable/i)
    expect(() => db.prepare(`DELETE FROM repair_case_events`).run()).toThrow(/immutable/i)

    // Factory report
    const rep = getRepairFactoryReport(db)
    expect(rep.length).toBe(1)
    expect(rep[0].completedCases).toBe(1)
    expect(rep[0].totalApprovedCostPaisa).toBe(25000)

    // RBAC
    setSessionUserForTesting(SALESMAN, { permissions: ['repair.view'] })
    expect(() =>
      approveRepairCostDeduction(db, { repairId: r.id, costPkr: 100, effectiveDate: '2026-04-05', notes: '' })
    ).toThrow(/Owner/i)

    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
