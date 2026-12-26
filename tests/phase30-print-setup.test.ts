import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { buildSalesInvoiceHtml } from '../src/main/services/customerPdfService'
import {
  buildSamplePreviewHtml,
  getPrintSettings,
  resetPrintSettings,
  savePrintSettings
} from '../src/main/services/printService'
import { DEFAULT_SALESMAN_PERMISSIONS } from '../src/shared/auth'
import { DEFAULT_PRINT_SETTINGS, PrintSettingsInputSchema } from '../src/shared/print'
import type { SalesInvoiceRecord } from '../src/shared/salesInvoices'

const OWNER = { userId: 'owner-p30', userName: 'Owner P30', userRole: 'owner' as const }
const SALESMAN = {
  userId: 'sales-p30',
  userName: 'Salesman P30',
  userRole: 'salesman' as const,
  permissions: new Set<string>(DEFAULT_SALESMAN_PERMISSIONS)
}

describe('Phase 30.1 — Print Setup & Printing Management', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p30-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p30', OWNER.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('returns defaults initially, persists Owner settings, audits changes, and resets cleanly', () => {
    const { db, dir } = setup()
    expect(getPrintSettings(dir)).toEqual(DEFAULT_PRINT_SETTINGS)

    const saved = savePrintSettings(dir, db, {
      defaultPrinterName: 'HP-LaserJet-Office',
      paperSize: 'A5',
      orientation: 'landscape',
      marginMm: 8,
      scalePct: 90,
      copies: 2,
      colorMode: 'grayscale',
      showPageNumbers: true,
      showDate: true,
      showLogo: false,
      businessName: 'AF Shoes Lahore',
      businessPhone: '0300-1234567',
      businessAddress: 'Shah Alam Market',
      headerText: 'Wholesale Copy',
      footerText: 'شکریہ!'
    })
    expect(saved.paperSize).toBe('A5')
    expect(saved.copies).toBe(2)

    // Persisted across reload
    const reloaded = getPrintSettings(dir)
    expect(reloaded.businessName).toBe('AF Shoes Lahore')
    expect(reloaded.defaultPrinterName).toBe('HP-LaserJet-Office')
    expect(reloaded.colorMode).toBe('grayscale')

    // Audit recorded
    const audits = db
      .prepare(`SELECT event_type FROM auth_audit_logs WHERE target_type = 'print_settings' ORDER BY id ASC`)
      .all() as Array<{ event_type: string }>
    expect(audits.map((a) => a.event_type)).toContain('print.settings.updated')

    // Reset restores defaults
    const reset = resetPrintSettings(dir, db)
    expect(reset.paperSize).toBe('A4')
    expect(reset.defaultPrinterName).toBe('')
    expect(reset.copies).toBe(1)
  })

  it('rejects invalid print settings via Zod and enforces Owner-only RBAC', () => {
    const { db, dir } = setup()
    expect(() => PrintSettingsInputSchema.parse({ marginMm: 99 })).toThrow()
    expect(() => PrintSettingsInputSchema.parse({ scalePct: 10 })).toThrow()
    expect(() => PrintSettingsInputSchema.parse({ copies: 0 })).toThrow()
    expect(() => PrintSettingsInputSchema.parse({ businessName: '' })).toThrow()

    setSessionUserForTesting(SALESMAN, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    expect(() => savePrintSettings(dir, db, { ...DEFAULT_PRINT_SETTINGS })).toThrow(/Owner/i)
    expect(() => resetPrintSettings(dir, db)).toThrow(/Owner/i)
  })

  it('applies centralized print settings to preview and sales invoice HTML (Urdu, grayscale, margins, thead)', () => {
    const { db, dir } = setup()
    const settings = savePrintSettings(dir, db, {
      ...DEFAULT_PRINT_SETTINGS,
      paperSize: 'Thermal80mm',
      marginMm: 4,
      colorMode: 'grayscale',
      businessName: 'AF Shoes Brand Test',
      headerText: 'Original Invoice',
      footerText: 'شکریہ!'
    })

    const preview = buildSamplePreviewHtml(settings)
    expect(preview).toContain('80mm auto')
    expect(preview).toContain('grayscale(100%)')
    expect(preview).toContain('AF Shoes Brand Test')
    expect(preview).toContain('Original Invoice')
    expect(preview).toContain('شکریہ!')
    expect(preview).toContain('table-header-group')

    const mockInv: SalesInvoiceRecord = {
      id: 1,
      draftNo: 'DRF-000001',
      invoiceNo: 'SINV-000001',
      revisedFromInvoiceId: null,
      customerId: 1,
      customerCode: 'CUS-0001',
      customerName: 'Test Dealer',
      locationId: 1,
      locationCode: 'SHOP',
      locationName: 'Main Shop',
      invoiceDate: '2026-04-01',
      status: 'approved',
      subtotalGrossPaisa: 720000,
      lineDiscountTotalPaisa: 0,
      invoiceDiscountPaisa: 0,
      netTotalPaisa: 720000,
      totalPackets6: 1,
      totalPackets12: 0,
      totalPairs: 6,
      hasRateOverride: false,
      notes: '',
      createdById: 'owner-p30',
      createdByName: 'Owner',
      createdByRole: 'owner',
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-01T00:00:00.000Z',
      rejectedByName: null,
      rejectedAt: null,
      rejectionReason: null,
      approvedByName: 'Owner',
      approvedAt: '2026-04-01T00:00:00.000Z',
      stockTransactionId: 1,
      ledgerEntryId: 1,
      reversedByName: null,
      reversedAt: null,
      reversalReason: null,
      reversalMode: null,
      stockRestored: false,
      lines: [
        {
          id: 1,
          lineNo: 1,
          designId: 1,
          articleCode: 'AF-101',
          designName: 'Block Heel',
          colorId: 1,
          colorName: 'Black',
          packingType: '6-pair',
          packetCount: 1,
          totalPairs: 6,
          catalogRatePaisa: 120000,
          unitRatePaisa: 120000,
          lineGrossPaisa: 720000,
          lineDiscountPaisa: 0,
          lineNetPaisa: 720000,
          notes: '',
          sizes: [
            { size: 36, pairsQty: 1 },
            { size: 37, pairsQty: 1 },
            { size: 38, pairsQty: 1 },
            { size: 39, pairsQty: 1 },
            { size: 40, pairsQty: 1 },
            { size: 41, pairsQty: 1 }
          ]
        }
      ]
    }
    const html = buildSalesInvoiceHtml(mockInv, settings)
    expect(html).toContain('AF Shoes Brand Test')
    expect(html).toContain('SINV-000001')
    expect(html).toContain('Original Invoice')
    expect(html).toContain('شکریہ!')
    expect(html).toContain('grayscale(100%)')
  })
})
