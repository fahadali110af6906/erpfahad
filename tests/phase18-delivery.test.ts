import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import { createCustomer } from '../src/main/database/customerRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  assignDeliveryPerson,
  createDeliveryJob,
  createDeliveryPerson,
  getDeliveryPersonReport,
  transitionDeliveryStatus
} from '../src/main/database/deliveryRepository'
import {
  approveSalesInvoice,
  saveSalesInvoiceDraft
} from '../src/main/database/salesInvoiceRepository'
import { listLocations, postOpeningStock } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-p18', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p18', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 18 — Delivery Management', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p18-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p18', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p18', SALESMAN.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('blocks draft invoice dispatch, prevents duplicate jobs, tracks failed redelivery & POD, keeps stock untouched & enforces RBAC', () => {
    const { db, dir } = setup()
    const design = createDesign(
      db,
      {
        articleCode: 'DLV-D1',
        name: 'Delivery Sandal',
        description: '',
        status: 'active',
        perPairPrice: 1000,
        colors: [{ colorName: 'Black', hexCode: '#000000' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    const shopId = listLocations(db).find((l) => l.code === 'SHOP')!.id
    postOpeningStock(db, {
      referenceNo: 'OPN-P18',
      transactionDate: '2026-04-01',
      designId: design.id,
      colorId: design.colors[0].id,
      locationId: shopId,
      packingType: '6-pair',
      packetCount: 5,
      notes: ''
    })
    const cust = createCustomer(db, {
      name: 'Zain Footwear',
      customerType: 'wholesaler',
      contactPerson: '',
      phone: '03006667778',
      city: 'Lahore',
      address: 'Shah Alam Market',
      notes: ''
    })

    // Draft invoice must be BLOCKED from delivery job creation
    const draft = saveSalesInvoiceDraft(db, {
      customerId: cust.id,
      locationId: shopId,
      invoiceDate: '2026-04-02',
      invoiceDiscountPkr: 0,
      notes: '',
      lines: [
        {
          designId: design.id,
          colorId: design.colors[0].id,
          packingType: '6-pair',
          packetCount: 1,
          unitRatePkr: 1000,
          lineDiscountPkr: 0,
          notes: ''
        }
      ]
    })
    expect(() =>
      createDeliveryJob(db, {
        invoiceId: draft.id,
        address: 'Shah Alam Market',
        contactPhone: '03006667778',
        instructions: '',
        promisedDate: '2026-04-04',
        deliveryChargePkr: 200
      })
    ).toThrow(/Only approved sales invoices/i)

    // Approve invoice (deducts 6 pairs once from stock)
    const approved = approveSalesInvoice(db, draft.id)
    const stockAfterApprove = (
      db.prepare(`SELECT COALESCE(SUM(delta_pairs), 0) AS bal FROM stock_transaction_lines`).get() as {
        bal: number
      }
    ).bal
    expect(stockAfterApprove).toBe(24)

    const rider = createDeliveryPerson(db, {
      code: 'DRV-01',
      name: 'Imran Rider',
      phone: '03008889990',
      vehicleInfo: 'Suzuki Loader'
    })

    const job = createDeliveryJob(db, {
      invoiceId: approved.id,
      deliveryPersonId: null,
      address: 'Shah Alam Market, Shop 14',
      contactPhone: '03006667778',
      instructions: 'Call before arrival',
      promisedDate: '2026-04-04',
      deliveryChargePkr: 250
    })
    expect(job.status).toBe('pending')

    // Duplicate delivery job for same invoice BLOCKED
    expect(() =>
      createDeliveryJob(db, {
        invoiceId: approved.id,
        address: 'Dup',
        contactPhone: '03006667778',
        instructions: '',
        promisedDate: '2026-04-04',
        deliveryChargePkr: 0
      })
    ).toThrow()

    // Assign -> Dispatch -> Fail -> Redeliver (Re-assign -> Dispatch -> Deliver with POD)
    assignDeliveryPerson(db, { jobId: job.id, deliveryPersonId: rider.id, notes: 'First attempt' })
    transitionDeliveryStatus(db, { jobId: job.id, targetStatus: 'dispatched', eventDate: '2026-04-03', handoverRef: 'CH-1', receiverName: '', evidenceNote: '', reason: '' })
    transitionDeliveryStatus(db, { jobId: job.id, targetStatus: 'failed', eventDate: '2026-04-03', handoverRef: '', receiverName: '', evidenceNote: '', reason: 'Shop closed' })
    assignDeliveryPerson(db, { jobId: job.id, deliveryPersonId: rider.id, promisedDate: '2026-04-05', notes: 'Redelivery' })
    transitionDeliveryStatus(db, { jobId: job.id, targetStatus: 'dispatched', eventDate: '2026-04-05', handoverRef: 'CH-2', receiverName: '', evidenceNote: '', reason: '' })
    const delivered = transitionDeliveryStatus(db, {
      jobId: job.id,
      targetStatus: 'delivered',
      eventDate: '2026-04-05',
      handoverRef: '',
      receiverName: 'Zain Bhai',
      evidenceNote: 'Signed receipt #42',
      reason: ''
    })
    expect(delivered.status).toBe('delivered')
    expect(delivered.receiverName).toBe('Zain Bhai')
    expect(delivered.events.length).toBe(7)

    // Stock MUST remain unchanged at 24 (never deducted twice!)
    const stockAfterDeliver = (
      db.prepare(`SELECT COALESCE(SUM(delta_pairs), 0) AS bal FROM stock_transaction_lines`).get() as {
        bal: number
      }
    ).bal
    expect(stockAfterDeliver).toBe(24)

    // Immutable event history triggers
    expect(() => db.prepare(`UPDATE delivery_job_events SET notes = 'hack'`).run()).toThrow(/immutable/i)
    expect(() => db.prepare(`DELETE FROM delivery_job_events`).run()).toThrow(/immutable/i)

    // Report
    const rep = getDeliveryPersonReport(db)
    expect(rep.length).toBe(1)
    expect(rep[0].deliveredJobs).toBe(1)

    // RBAC
    setSessionUserForTesting(SALESMAN, { permissions: ['delivery.view'] })
    expect(() =>
      createDeliveryPerson(db, { code: 'DRV-X', name: 'Blocked', phone: '03001234567', vehicleInfo: '' })
    ).toThrow(/Owner/i)

    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
