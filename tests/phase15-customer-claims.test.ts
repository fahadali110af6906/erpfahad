import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  acknowledgeFactoryReturn,
  approveCustomerClaim,
  confirmClaimItemFactory,
  createCustomerClaim,
  dispatchFactoryReturn,
  getFactoryRecoveryReport,
  rejectCustomerClaim,
  setClaimItemRouting
} from '../src/main/database/customerClaimRepository'
import { createCustomer } from '../src/main/database/customerRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { createProductionOrder } from '../src/main/database/productionRepository'
import { createFactory } from '../src/main/database/purchaseRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-p15', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p15', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 15 — Customer Claims, Returns & Factory Recovery', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p15-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p15', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p15', SALESMAN.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('handles mixed-factory claims, legacy confirmation, Rs 500x3=1500 deduction, return/ack, repair routing, rejection & RBAC', () => {
    const { db, dir } = setup()

    const facA = createFactory(db, {
      code: 'FAC-15A',
      name: 'Factory Alpha',
      contactPerson: '',
      phone: '03001111111',
      city: 'Lahore',
      address: '',
      notes: ''
    })
    const facB = createFactory(db, {
      code: 'FAC-15B',
      name: 'Factory Beta',
      contactPerson: '',
      phone: '03002222222',
      city: 'Karachi',
      address: '',
      notes: ''
    })
    const d1 = createDesign(
      db,
      {
        articleCode: 'CLM-D1',
        name: 'Sandal 500',
        description: '',
        status: 'active',
        perPairPrice: 500,
        colors: [{ colorName: 'Black', hexCode: '#000000' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    const dLegacy = createDesign(
      db,
      {
        articleCode: 'CLM-LEG',
        name: 'Legacy Pump',
        description: '',
        status: 'active',
        perPairPrice: 500,
        colors: [{ colorName: 'Red', hexCode: '#991B1B' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    // Link d1 -> Factory Alpha automatically via production order
    createProductionOrder(db, {
      factoryId: facA.id,
      designId: d1.id,
      colorId: d1.colors[0].id,
      packingType: '6-pair',
      plannedPackets: 5,
      laborRatePerPairPkr: 100,
      orderDate: '2026-04-01',
      notes: '',
      bomLines: []
    })

    const cust = createCustomer(db, {
      name: 'Usman Shoes',
      customerType: 'wholesaler',
      contactPerson: '',
      phone: '03005556667',
      city: 'Multan',
      address: '',
      notes: ''
    })

    // Mixed claim: 2 pairs of d1 (auto facA, Rs 500 each) + 1 legacy pair (no factory yet, Rs 500)
    const claim = createCustomerClaim(db, {
      customerId: cust.id,
      claimDate: '2026-04-05',
      referenceNo: 'CUST-CLM-01',
      evidenceNote: 'WhatsApp photo verified',
      items: [
        { designId: d1.id, colorId: d1.colors[0].id, size: 37, defectReason: 'Sole cracked', routingDecision: 'return_to_factory' },
        { designId: d1.id, colorId: d1.colors[0].id, size: 39, defectReason: 'Strap torn', routingDecision: 'return_to_factory' },
        { designId: dLegacy.id, colorId: dLegacy.colors[0].id, size: 38, defectReason: 'Glue open', routingDecision: 'repair' }
      ]
    })
    expect(claim.totalPairs).toBe(3)
    expect(claim.totalClaimPaisa).toBe(150000) // Rs 1,500
    expect(claim.items[0].factoryId).toBe(facA.id)
    expect(claim.items[2].factoryId).toBeNull()

    // Duplicate claim ref blocked
    expect(() =>
      createCustomerClaim(db, {
        customerId: cust.id,
        claimDate: '2026-04-05',
        referenceNo: 'CUST-CLM-01',
        evidenceNote: '',
        items: [{ designId: d1.id, colorId: d1.colors[0].id, size: 36, defectReason: 'Dup', routingDecision: 'return_to_factory' }]
      })
    ).toThrow()

    // Approval blocked until Owner confirms legacy item's responsible factory
    expect(() => approveCustomerClaim(db, claim.id)).toThrow(/no responsible factory linkage/i)

    // Owner confirms legacy item -> Factory Beta & confirms repair routing
    confirmClaimItemFactory(db, { itemId: claim.items[2].id, factoryId: facB.id })
    setClaimItemRouting(db, { itemId: claim.items[2].id, routingDecision: 'repair' })

    // Approve claim -> posts Rs 1,000 deduction to Factory Alpha & Rs 500 to Factory Beta
    const approved = approveCustomerClaim(db, claim.id)
    expect(approved.status).toBe('approved')

    // Duplicate approval blocked
    expect(() => approveCustomerClaim(db, claim.id)).toThrow(/Only draft claims/i)

    const dedA = db
      .prepare(`SELECT amount_paisa, direction, bucket, source_type FROM factory_ledger_entries WHERE factory_id = ?`)
      .get(facA.id) as { amount_paisa: number; direction: string; bucket: string; source_type: string }
    expect(dedA).toEqual({ amount_paisa: 100000, direction: 'debit', bucket: 'payable', source_type: 'factory_deduction' })

    const dedB = db
      .prepare(`SELECT amount_paisa FROM factory_ledger_entries WHERE factory_id = ?`)
      .get(facB.id) as { amount_paisa: number }
    expect(dedB.amount_paisa).toBe(50000)

    // Verify ZERO defective shoes entered sellable stock!
    const stockLines = db.prepare(`SELECT COUNT(*) AS cnt FROM stock_transaction_lines`).get() as { cnt: number }
    expect(stockLines.cnt).toBe(0)

    // Dispatch physical return to Factory Alpha & acknowledge
    const dispatched = dispatchFactoryReturn(db, {
      claimId: claim.id,
      factoryId: facA.id,
      dispatchDate: '2026-04-06',
      challanRef: 'CH-RET-01',
      notes: 'Sent via cargo'
    })
    expect(dispatched.status).toBe('returned_to_factory')
    expect(dispatched.returns[0].pairCount).toBe(2)

    const acked = acknowledgeFactoryReturn(db, {
      returnId: dispatched.returns[0].id,
      acknowledgedDate: '2026-04-07',
      acknowledgedByNote: 'Received by Ustad Alpha'
    })
    expect(acked.returns[0].status).toBe('acknowledged')

    // Rejection preserves history
    const rejClaim = createCustomerClaim(db, {
      customerId: cust.id,
      claimDate: '2026-04-08',
      referenceNo: 'CUST-CLM-REJ',
      evidenceNote: '',
      items: [{ designId: d1.id, colorId: d1.colors[0].id, size: 40, defectReason: 'Customer wear', routingDecision: 'return_to_factory' }]
    })
    const rejected = rejectCustomerClaim(db, { claimId: rejClaim.id, reason: 'Normal wear and tear' })
    expect(rejected.status).toBe('rejected')
    expect(rejected.rejectionReason).toBe('Normal wear and tear')

    // Recovery report
    const rep = getFactoryRecoveryReport(db)
    expect(rep.length).toBe(2)
    expect(rep.find((r) => r.factoryId === facB.id)?.repairRoutedPairs).toBe(1)

    // RBAC
    setSessionUserForTesting(SALESMAN, { permissions: ['customer_claim.view', 'customer_claim.create'] })
    expect(() => approveCustomerClaim(db, rejClaim.id)).toThrow(/Owner/i)

    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
