import { BrowserWindow, dialog } from 'electron'
import { writeFileSync } from 'fs'
import type { CustomerStatementResult } from '../../shared/customers'
import { formatPaisaAsPkr } from '../../shared/factoryLedger'
import { buildPrintPageCss, DEFAULT_PRINT_SETTINGS, type PrintSettingsDto } from '../../shared/print'
import type { SalesInvoiceRecord } from '../../shared/salesInvoices'
import { requirePermission } from './authSession'

function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildSalesInvoiceHtml(
  inv: SalesInvoiceRecord,
  printSettings: PrintSettingsDto = DEFAULT_PRINT_SETTINGS,
  logoDataUri?: string | null
): string {
  const titleNo = inv.invoiceNo || inv.draftNo
  const pageCss = buildPrintPageCss(printSettings)
  const contact = [printSettings.businessPhone, printSettings.businessAddress].filter(Boolean).join(' | ')
  const logoImg =
    printSettings.showLogo && logoDataUri
      ? `<img src="${logoDataUri}" alt="Logo" style="height:40px;width:auto;object-fit:contain;margin-right:10px;" />`
      : ''
  const headerBanner = printSettings.headerText
    ? `<div style="background:#f1f5f9;padding:4px 8px;margin-bottom:8px;font-size:10px;border-left:3px solid #1e3a5f">${esc(printSettings.headerText)}</div>`
    : ''
  const footerLine = printSettings.footerText
    ? `<div style="margin-top:14px;padding-top:6px;border-top:1px solid #cbd5e1;font-size:9px;color:#64748b;text-align:center">${esc(printSettings.footerText)}</div>`
    : ''
  const watermark =
    inv.status === 'draft'
      ? '<div class="wm">DRAFT — NOT POSTED</div>'
      : inv.status === 'rejected'
        ? '<div class="wm">REJECTED DRAFT</div>'
        : inv.status === 'reversed'
          ? '<div class="wm">REVERSED (PRE-HANDOVER)</div>'
          : ''

  const rows = inv.lines
    .map(
      (l) => `<tr>
      <td>${l.lineNo}</td>
      <td>${esc(l.articleCode)} — ${esc(l.designName)}</td>
      <td>${esc(l.colorName)}</td>
      <td>${esc(l.packingType)} (${l.packetCount})</td>
      <td class="num">${l.totalPairs}</td>
      <td class="num">${esc(formatPaisaAsPkr(l.unitRatePaisa))}</td>
      <td class="num">${esc(formatPaisaAsPkr(l.lineDiscountPaisa))}</td>
      <td class="num"><strong>${esc(formatPaisaAsPkr(l.lineNetPaisa))}</strong></td>
    </tr>`
    )
    .join('')

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>Invoice ${esc(titleNo)}</title>
<style>
  ${pageCss}
  body { font-family:'Segoe UI',Arial,sans-serif; color:#1e293b; font-size:11px; margin:0; position:relative; }
  .wm { text-align:center; font-size:16px; font-weight:800; color:#b91c1c; border:2px dashed #b91c1c; padding:6px; margin-bottom:10px; }
  .hdr { display:flex; justify-content:space-between; border-bottom:2px solid #1e3a5f; padding-bottom:8px; margin-bottom:12px; }
  h1 { margin:0; font-size:17px; color:#1e3a5f; }
  table { width:100%; border-collapse:collapse; margin-top:10px; }
  th, td { border:1px solid #cbd5e1; padding:5px 6px; }
  th { background:#1e3a5f; color:#fff; text-align:left; font-size:10px; }
  .num { text-align:right; white-space:nowrap; }
  .totals { margin-top:12px; text-align:right; font-size:12px; }
</style></head><body>
  ${headerBanner}
  ${watermark}
  <div class="hdr">
    <div style="display:flex;align-items:center">${logoImg}<div><h1>${esc(printSettings.businessName)} — Sales Invoice</h1>${contact ? `<p style="margin:2px 0;color:#475569;font-size:10px">${esc(contact)}</p>` : ''}<p><strong>${esc(inv.customerName)}</strong> (${esc(inv.customerCode)})</p></div></div>
    <div style="text-align:right"><p><strong>No:</strong> ${esc(titleNo)} (${esc(inv.status.toUpperCase())})</p><p><strong>Date:</strong> ${esc(inv.invoiceDate)} | <strong>Location:</strong> ${esc(inv.locationCode)}</p></div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Design</th><th>Color</th><th>Packing (Qty)</th><th class="num">Pairs</th><th class="num">Rate/Pair</th><th class="num">Discount</th><th class="num">Line Net</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals">
    <p>Subtotal Gross: ${esc(formatPaisaAsPkr(inv.subtotalGrossPaisa))}</p>
    <p>Line Discounts: ${esc(formatPaisaAsPkr(inv.lineDiscountTotalPaisa))} | Invoice Discount: ${esc(formatPaisaAsPkr(inv.invoiceDiscountPaisa))}</p>
    <p style="font-size:14px;"><strong>Net Total: ${esc(formatPaisaAsPkr(inv.netTotalPaisa))}</strong></p>
  </div>
  ${footerLine}
</body></html>`
}

export function buildCustomerStatementHtml(
  stmt: CustomerStatementResult,
  printSettings: PrintSettingsDto = DEFAULT_PRINT_SETTINGS,
  logoDataUri?: string | null
): string {
  const pageCss = buildPrintPageCss(printSettings, 'landscape')
  const logoImg =
    printSettings.showLogo && logoDataUri
      ? `<img src="${logoDataUri}" alt="Logo" style="height:36px;width:auto;object-fit:contain;margin-right:10px;" />`
      : ''
  const footerLine = printSettings.footerText
    ? `<div style="margin-top:10px;padding-top:5px;border-top:1px solid #cbd5e1;font-size:9px;color:#64748b;text-align:center">${esc(printSettings.footerText)}</div>`
    : ''
  const rows = stmt.rows
    .map(
      (r) => `<tr>
      <td>${esc(r.entryDate)}</td>
      <td>${esc(r.entryNo)}</td>
      <td>${esc(r.originKind)} / ${esc(r.entryType)}</td>
      <td>${esc(r.sourceRef)}</td>
      <td>${esc(r.description)}</td>
      <td class="num">${r.debitPaisa ? esc(formatPaisaAsPkr(r.debitPaisa)) : '-'}</td>
      <td class="num">${r.creditPaisa ? esc(formatPaisaAsPkr(r.creditPaisa)) : '-'}</td>
      <td class="num"><strong>${esc(formatPaisaAsPkr(r.runningBalancePaisa))}</strong></td>
    </tr>`
    )
    .join('')

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>Statement ${esc(stmt.customer.customerCode)}</title>
<style>
  ${pageCss}
  body { font-family:'Segoe UI',Arial,sans-serif; color:#1e293b; font-size:10px; margin:0; }
  .hdr { display:flex; justify-content:space-between; border-bottom:2px solid #1e3a5f; padding-bottom:6px; margin-bottom:10px; }
  h1 { margin:0; font-size:15px; color:#1e3a5f; }
  table { width:100%; border-collapse:collapse; }
  th, td { border:1px solid #cbd5e1; padding:4px 5px; }
  th { background:#1e3a5f; color:#fff; font-size:9px; text-align:left; }
  .num { text-align:right; white-space:nowrap; }
  .legend { margin-top:8px; font-size:9px; color:#475569; }
</style></head><body>
  <div class="hdr">
    <div style="display:flex;align-items:center">${logoImg}<div><h1>${esc(printSettings.businessName)} — Customer Account Statement</h1><p><strong>${esc(stmt.customer.name)}</strong> (${esc(stmt.customer.customerCode)})</p></div></div>
    <div style="text-align:right"><p><strong>Closing Balance:</strong> ${esc(formatPaisaAsPkr(stmt.closingBalancePaisa))} ${stmt.closingBalancePaisa >= 0 ? 'DR' : 'CR'}</p></div>
  </div>
  <table>
    <thead><tr><th>Date</th><th>Entry No</th><th>Origin / Type</th><th>Ref</th><th>Description</th><th class="num">Debit (+)</th><th class="num">Credit (−)</th><th class="num">Running Bal</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="legend"><strong>DR</strong> — قابلِ وصول رقم (Customer owes the business) | <strong>CR</strong> — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer's account)</p>
  ${footerLine}
</body></html>`
}

async function saveHtmlAsPdf(
  parentWindow: BrowserWindow | null,
  defaultName: string,
  title: string,
  html: string
): Promise<{ saved: boolean; filePath?: string }> {
  const saveResult = parentWindow
    ? await dialog.showSaveDialog(parentWindow, {
        title,
        defaultPath: defaultName,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
      })
    : await dialog.showSaveDialog({
        title,
        defaultPath: defaultName,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
      })
  if (saveResult.canceled || !saveResult.filePath) return { saved: false }

  const pdfWin = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false }
  })
  try {
    await pdfWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    const pdfBuf = await pdfWin.webContents.printToPDF({ printBackground: true })
    writeFileSync(saveResult.filePath, pdfBuf)
    return { saved: true, filePath: saveResult.filePath }
  } finally {
    pdfWin.destroy()
  }
}

export async function exportSalesInvoicePdf(
  parentWindow: BrowserWindow | null,
  inv: SalesInvoiceRecord,
  printSettings?: PrintSettingsDto,
  logoDataUri?: string | null
): Promise<{ saved: boolean; filePath?: string }> {
  requirePermission('sales.invoice.view', 'Export Sales Invoice PDF')
  const safe = (inv.invoiceNo || inv.draftNo).replace(/[^a-zA-Z0-9_-]/g, '')
  return saveHtmlAsPdf(parentWindow, `Sales-Invoice-${safe}.pdf`, 'Export Sales Invoice PDF', buildSalesInvoiceHtml(inv, printSettings, logoDataUri))
}

export async function exportCustomerStatementPdf(
  parentWindow: BrowserWindow | null,
  stmt: CustomerStatementResult,
  printSettings?: PrintSettingsDto,
  logoDataUri?: string | null
): Promise<{ saved: boolean; filePath?: string }> {
  requirePermission('customer_ledger.view', 'Export Customer Statement PDF')
  const safe = stmt.customer.customerCode.replace(/[^a-zA-Z0-9_-]/g, '')
  return saveHtmlAsPdf(parentWindow, `Customer-Statement-${safe}.pdf`, 'Export Customer Statement PDF', buildCustomerStatementHtml(stmt, printSettings, logoDataUri))
}
