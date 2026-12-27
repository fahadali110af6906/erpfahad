import { z } from 'zod'

export const PaperSizeSchema = z.enum(['A4', 'A5', 'Letter', 'Thermal80mm', 'Thermal58mm'])
export type PaperSize = z.infer<typeof PaperSizeSchema>

export const PrintOrientationSchema = z.enum(['portrait', 'landscape'])
export type PrintOrientation = z.infer<typeof PrintOrientationSchema>

export const PrintColorModeSchema = z.enum(['color', 'grayscale'])
export type PrintColorMode = z.infer<typeof PrintColorModeSchema>

export const PrintSettingsInputSchema = z.object({
  defaultPrinterName: z.string().trim().max(200).default(''),
  paperSize: PaperSizeSchema.default('A4'),
  orientation: PrintOrientationSchema.default('portrait'),
  marginMm: z.number().int().min(0).max(40).default(12),
  scalePct: z.number().int().min(50).max(150).default(100),
  copies: z.number().int().min(1).max(20).default(1),
  colorMode: PrintColorModeSchema.default('color'),
  showPageNumbers: z.boolean().default(true),
  showDate: z.boolean().default(true),
  showLogo: z.boolean().default(true),
  businessName: z.string().trim().min(1).max(120).default('AF Shoes Wholesale'),
  businessPhone: z.string().trim().max(60).default(''),
  businessAddress: z.string().trim().max(240).default(''),
  headerText: z.string().trim().max(200).default(''),
  footerText: z.string().trim().max(240).default('Thank you for your business — شکریہ!')
})
export type PrintSettingsInput = z.infer<typeof PrintSettingsInputSchema>

export interface PrintSettingsDto extends PrintSettingsInput {
  updatedByName: string | null
  updatedAt: string | null
}

export interface PrinterInfoDto {
  name: string
  displayName: string
  isDefault: boolean
  status: number
}

export const DEFAULT_PRINT_SETTINGS: PrintSettingsDto = {
  defaultPrinterName: '',
  paperSize: 'A4',
  orientation: 'portrait',
  marginMm: 12,
  scalePct: 100,
  copies: 1,
  colorMode: 'color',
  showPageNumbers: true,
  showDate: true,
  showLogo: true,
  businessName: 'AF Shoes Wholesale',
  businessPhone: '',
  businessAddress: '',
  headerText: '',
  footerText: 'Thank you for your business — شکریہ!',
  updatedByName: null,
  updatedAt: null
}

export function resolveCssPageSize(size: PaperSize, orientation: PrintOrientation): string {
  switch (size) {
    case 'A4':
      return `A4 ${orientation}`
    case 'A5':
      return `A5 ${orientation}`
    case 'Letter':
      return `letter ${orientation}`
    case 'Thermal80mm':
      return `80mm auto`
    case 'Thermal58mm':
      return `58mm auto`
  }
}

export function buildPrintPageCss(
  settings: PrintSettingsDto,
  overrideOrientation?: PrintOrientation
): string {
  const orientation = overrideOrientation ?? settings.orientation
  const cssSize = resolveCssPageSize(settings.paperSize, orientation)
  const gray = settings.colorMode === 'grayscale' ? 'filter: grayscale(100%);' : ''
  const scale = settings.scalePct !== 100 ? `zoom: ${(settings.scalePct / 100).toFixed(2)};` : ''
  const pageNumRule = settings.showPageNumbers
    ? `@bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 9px; color: #64748b; }`
    : ''
  return `
  @page {
    size: ${cssSize};
    margin: ${settings.marginMm}mm;
    ${pageNumRule}
  }
  html, body { ${gray} ${scale} }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  `
}

export function escapePrintHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export const GenericPrintDocumentSchema = z.object({
  title: z.string().trim().min(1).max(160),
  docRef: z.string().trim().min(1).max(100),
  docDate: z.string().trim().max(40).optional().default(''),
  statusLabel: z.string().trim().max(60).optional().default(''),
  subtitle: z.string().trim().max(240).optional().default(''),
  metaLines: z.array(z.string().trim().max(240)).max(20).optional().default([]),
  headers: z.array(z.string().trim().max(80)).min(1).max(20),
  numericCols: z.array(z.number().int().min(0).max(19)).optional().default([]),
  rows: z.array(z.array(z.union([z.string(), z.number()]))).max(5000),
  totals: z
    .array(z.object({ label: z.string().trim().max(120), value: z.string().trim().max(120), emphasize: z.boolean().optional() }))
    .max(20)
    .optional()
    .default([]),
  footerNote: z.string().trim().max(300).optional().default(''),
  orientation: PrintOrientationSchema.optional(),
  paperSizeOverride: PaperSizeSchema.optional(),
  filename: z.string().trim().max(120).optional()
})
export type GenericPrintDocumentInput = z.input<typeof GenericPrintDocumentSchema>

export function buildErpDocumentHtml(
  doc: GenericPrintDocumentInput,
  settings: PrintSettingsDto = DEFAULT_PRINT_SETTINGS,
  logoDataUri?: string | null
): string {
  const effectiveSettings: PrintSettingsDto = doc.paperSizeOverride
    ? { ...settings, paperSize: doc.paperSizeOverride }
    : settings
  const pageCss = buildPrintPageCss(effectiveSettings, doc.orientation)
  const isThermal =
    effectiveSettings.paperSize === 'Thermal80mm' || effectiveSettings.paperSize === 'Thermal58mm'
  const numSet = new Set(doc.numericCols ?? [])
  const contact = [settings.businessPhone, settings.businessAddress].filter(Boolean).join(' | ')
  const logoImg =
    settings.showLogo && logoDataUri
      ? `<img src="${logoDataUri}" alt="Logo" style="height:${isThermal ? '28px' : '40px'};width:auto;object-fit:contain;margin-right:8px;" />`
      : ''
  const headerBanner = settings.headerText
    ? `<div style="background:#f1f5f9;padding:4px 8px;margin-bottom:8px;font-size:${isThermal ? '9px' : '10px'};border-left:3px solid #1e3a5f">${escapePrintHtml(settings.headerText)}</div>`
    : ''
  const metaHtml = (doc.metaLines ?? [])
    .map((m) => `<p style="margin:2px 0;color:#334155">${escapePrintHtml(m)}</p>`)
    .join('')
  const thHtml = doc.headers
    .map((h, i) => `<th${numSet.has(i) ? ' class="num"' : ''}>${escapePrintHtml(h)}</th>`)
    .join('')
  const tbodyHtml =
    doc.rows.length === 0
      ? `<tr><td colspan="${doc.headers.length}" style="text-align:center;color:#64748b;padding:12px;">No records.</td></tr>`
      : doc.rows
          .map(
            (r) =>
              `<tr>${r
                .map((cell, i) => `<td${numSet.has(i) ? ' class="num"' : ''}>${escapePrintHtml(cell)}</td>`)
                .join('')}</tr>`
          )
          .join('')
  const totalsHtml = (doc.totals ?? [])
    .map(
      (t) =>
        `<p style="margin:2px 0;${t.emphasize ? 'font-size:13px;font-weight:800;' : ''}">${escapePrintHtml(t.label)}: <strong>${escapePrintHtml(t.value)}</strong></p>`
    )
    .join('')
  const footerParts = [doc.footerNote, settings.footerText].filter(Boolean)
  const footerHtml =
    footerParts.length > 0
      ? `<div class="ftr">${footerParts.map((f) => escapePrintHtml(f)).join(' · ')}</div>`
      : ''
  const dateDisplay = settings.showDate && doc.docDate ? `<p style="margin:2px 0"><strong>Date:</strong> ${escapePrintHtml(doc.docDate)}</p>` : ''
  const statusDisplay = doc.statusLabel
    ? `<span style="display:inline-block;padding:1px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:9px;font-weight:700">${escapePrintHtml(doc.statusLabel)}</span>`
    : ''

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${escapePrintHtml(doc.title)} ${escapePrintHtml(doc.docRef)}</title>
<style>
  ${pageCss}
  body { font-family:'Segoe UI',Arial,sans-serif; color:#1e293b; font-size:${isThermal ? '9.5px' : '10.5px'}; margin:0; }
  .hdr { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; border-bottom:2px solid #1e3a5f; padding-bottom:6px; margin-bottom:8px; flex-wrap:${isThermal ? 'wrap' : 'nowrap'}; }
  .brand { display:flex; align-items:center; }
  h1 { margin:0; font-size:${isThermal ? '12px' : '16px'}; color:#1e3a5f; }
  table { width:100%; border-collapse:collapse; margin-top:8px; }
  th, td { border:1px solid #cbd5e1; padding:${isThermal ? '3px' : '4px 6px'}; }
  th { background:#1e3a5f; color:#fff; font-size:${isThermal ? '8.5px' : '9.5px'}; text-align:left; }
  .num { text-align:right; white-space:nowrap; }
  .totals { margin-top:10px; text-align:right; }
  .ftr { margin-top:14px; padding-top:6px; border-top:1px solid #cbd5e1; font-size:9px; color:#64748b; text-align:center; }
</style></head><body>
  ${headerBanner}
  <div class="hdr">
    <div class="brand">
      ${logoImg}
      <div>
        <h1>${escapePrintHtml(settings.businessName)}</h1>
        <p style="margin:1px 0;font-weight:700">${escapePrintHtml(doc.title)}</p>
        ${doc.subtitle ? `<p style="margin:1px 0;color:#475569">${escapePrintHtml(doc.subtitle)}</p>` : ''}
        ${contact && !isThermal ? `<p style="margin:1px 0;font-size:9px;color:#64748b">${escapePrintHtml(contact)}</p>` : ''}
      </div>
    </div>
    <div style="text-align:${isThermal ? 'left' : 'right'}">
      <p style="margin:2px 0"><strong>Ref:</strong> ${escapePrintHtml(doc.docRef)} ${statusDisplay}</p>
      ${dateDisplay}
    </div>
  </div>
  ${metaHtml}
  <table>
    <thead><tr>${thHtml}</tr></thead>
    <tbody>${tbodyHtml}</tbody>
  </table>
  ${totalsHtml ? `<div class="totals">${totalsHtml}</div>` : ''}
  ${footerHtml}
</body></html>`
}
