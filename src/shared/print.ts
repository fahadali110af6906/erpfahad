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
