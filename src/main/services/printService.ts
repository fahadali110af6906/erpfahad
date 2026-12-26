import { BrowserWindow } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type Database from 'better-sqlite3'
import {
  buildPrintPageCss,
  DEFAULT_PRINT_SETTINGS,
  escapePrintHtml,
  PrintSettingsInputSchema,
  type PrinterInfoDto,
  type PrintSettingsDto,
  type PrintSettingsInput
} from '../../shared/print'
import { appendAuditEvent } from '../database/auditRepository'
import { requireOwnerRole } from './authSession'

const PRINT_SETTINGS_FILENAME = 'print-settings.json'

function getSettingsPath(dataDir: string): string {
  return join(dataDir, PRINT_SETTINGS_FILENAME)
}

export function getPrintSettings(dataDir: string): PrintSettingsDto {
  const path = getSettingsPath(dataDir)
  if (!existsSync(path)) return { ...DEFAULT_PRINT_SETTINGS }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>
    const parsed = PrintSettingsInputSchema.safeParse(raw)
    if (!parsed.success) return { ...DEFAULT_PRINT_SETTINGS }
    return {
      ...parsed.data,
      updatedByName: typeof raw.updatedByName === 'string' ? raw.updatedByName : null,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    }
  } catch {
    return { ...DEFAULT_PRINT_SETTINGS }
  }
}

function writeSettingsAtomically(dataDir: string, dto: PrintSettingsDto): void {
  const target = getSettingsPath(dataDir)
  const dir = dirname(target)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tmp = `${target}.tmp-${Date.now()}`
  writeFileSync(tmp, JSON.stringify(dto, null, 2), 'utf-8')
  renameSync(tmp, target)
}

export function savePrintSettings(
  dataDir: string,
  db: Database.Database,
  rawInput: PrintSettingsInput
): PrintSettingsDto {
  const actor = requireOwnerRole('Save Print Setup Settings')
  const parsed = PrintSettingsInputSchema.parse(rawInput)
  const now = new Date().toISOString()
  const dto: PrintSettingsDto = {
    ...parsed,
    updatedByName: actor.userName,
    updatedAt: now
  }
  writeSettingsAtomically(dataDir, dto)
  appendAuditEvent(db, {
    actorUserId: actor.userId,
    actorUsername: actor.userName,
    actorRole: actor.userRole,
    eventType: 'print.settings.updated',
    targetType: 'print_settings',
    targetId: 'global',
    outcome: 'success',
    details: {
      paperSize: dto.paperSize,
      orientation: dto.orientation,
      marginMm: dto.marginMm,
      scalePct: dto.scalePct,
      copies: dto.copies,
      colorMode: dto.colorMode,
      hasDefaultPrinter: Boolean(dto.defaultPrinterName)
    }
  })
  return dto
}

export function resetPrintSettings(
  dataDir: string,
  db: Database.Database
): PrintSettingsDto {
  const actor = requireOwnerRole('Reset Print Setup Settings')
  const now = new Date().toISOString()
  const dto: PrintSettingsDto = {
    ...DEFAULT_PRINT_SETTINGS,
    updatedByName: actor.userName,
    updatedAt: now
  }
  writeSettingsAtomically(dataDir, dto)
  appendAuditEvent(db, {
    actorUserId: actor.userId,
    actorUsername: actor.userName,
    actorRole: actor.userRole,
    eventType: 'print.settings.reset',
    targetType: 'print_settings',
    targetId: 'global',
    outcome: 'success',
    details: { paperSize: dto.paperSize, orientation: dto.orientation }
  })
  return dto
}

export async function listSystemPrinters(
  win: BrowserWindow | null
): Promise<PrinterInfoDto[]> {
  if (!win || win.isDestroyed()) return []
  try {
    const printers = await win.webContents.getPrintersAsync()
    return printers.map((p) => {
      const extra = p as unknown as Record<string, unknown>
      return {
        name: p.name,
        displayName: p.displayName || p.name,
        isDefault: Boolean(extra['isDefault']),
        status: Number(extra['status'] ?? 0)
      }
    })
  } catch {
    return []
  }
}

export function buildSamplePreviewHtml(settings: PrintSettingsDto): string {
  const pageCss = buildPrintPageCss(settings)
  const dateLine = settings.showDate ? `<p><strong>Date:</strong> ${escapePrintHtml(new Date().toISOString().slice(0, 10))}</p>` : ''
  const contact = [settings.businessPhone, settings.businessAddress].filter(Boolean).join(' | ')
  const headerBanner = settings.headerText
    ? `<div style="background:#f1f5f9;padding:4px 8px;margin-bottom:8px;font-size:10px;border-left:3px solid #1e3a5f">${escapePrintHtml(settings.headerText)}</div>`
    : ''
  const footerLine = settings.footerText
    ? `<div style="margin-top:16px;padding-top:6px;border-top:1px solid #cbd5e1;font-size:9px;color:#64748b;text-align:center">${escapePrintHtml(settings.footerText)}</div>`
    : ''

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>Print Preview</title>
<style>
  ${pageCss}
  body { font-family:'Segoe UI',Arial,sans-serif; color:#1e293b; font-size:11px; margin:0; }
  .hdr { display:flex; justify-content:space-between; border-bottom:2px solid #1e3a5f; padding-bottom:8px; margin-bottom:10px; }
  h1 { margin:0; font-size:16px; color:#1e3a5f; }
  table { width:100%; border-collapse:collapse; margin-top:8px; }
  th, td { border:1px solid #cbd5e1; padding:5px 6px; }
  th { background:#1e3a5f; color:#fff; font-size:10px; text-align:left; }
  .num { text-align:right; white-space:nowrap; }
</style></head><body>
  ${headerBanner}
  <div class="hdr">
    <div>
      <h1>${escapePrintHtml(settings.businessName)}</h1>
      ${contact ? `<p style="margin:2px 0;color:#475569">${escapePrintHtml(contact)}</p>` : ''}
      <p style="margin:2px 0;font-size:10px;color:#64748b">Sample Print Preview — ${escapePrintHtml(settings.paperSize)} / ${escapePrintHtml(settings.orientation)} / ${escapePrintHtml(settings.colorMode)}</p>
    </div>
    <div style="text-align:right">
      <p style="margin:2px 0"><strong>Doc:</strong> SINV-000001</p>
      ${dateLine}
    </div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Article / Color</th><th>Packing</th><th class="num">Pairs</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
    <tbody>
      <tr><td>1</td><td>AF-101 Block Heel (Black)</td><td>6-pair (1)</td><td class="num">6</td><td class="num">PKR 1,200</td><td class="num">PKR 7,200</td></tr>
      <tr><td>2</td><td>AF-205 Comfort Flat (Maroon)</td><td>12-pair (1)</td><td class="num">12</td><td class="num">PKR 900</td><td class="num">PKR 10,800</td></tr>
    </tbody>
  </table>
  <div style="text-align:right;margin-top:10px;font-size:12px"><strong>Grand Total: PKR 18,000</strong></div>
  ${footerLine}
</body></html>`
}

export async function printHtmlDocument(
  html: string,
  settings: PrintSettingsDto,
  options?: { silent?: boolean; deviceName?: string }
): Promise<{ printed: boolean; cancelled: boolean; error?: string }> {
  const hidden = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  try {
    await hidden.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    const useSilent = Boolean(options?.silent)
    const deviceName = options?.deviceName ?? settings.defaultPrinterName
    if (useSilent && deviceName) {
      const printers = await hidden.webContents.getPrintersAsync()
      if (!printers.some((p) => p.name === deviceName)) {
        return {
          printed: false,
          cancelled: false,
          error: `Selected printer "${deviceName}" is not available. Choose another printer or use the system print dialog.`
        }
      }
    }
    return await new Promise((resolve) => {
      hidden.webContents.print(
        {
          silent: useSilent,
          printBackground: true,
          color: settings.colorMode === 'color',
          copies: settings.copies,
          deviceName: deviceName || undefined,
          landscape: settings.orientation === 'landscape'
        },
        (success, failureReason) => {
          if (success) {
            resolve({ printed: true, cancelled: false })
          } else if (/cancel/i.test(failureReason || '')) {
            resolve({ printed: false, cancelled: true, error: 'Print job cancelled by user.' })
          } else {
            resolve({ printed: false, cancelled: false, error: failureReason || 'Print failed.' })
          }
        }
      )
    })
  } catch (err) {
    return {
      printed: false,
      cancelled: false,
      error: err instanceof Error ? err.message : 'Unable to print document.'
    }
  } finally {
    if (!hidden.isDestroyed()) hidden.destroy()
  }
}
