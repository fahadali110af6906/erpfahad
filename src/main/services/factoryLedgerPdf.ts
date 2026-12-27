import { BrowserWindow, dialog } from 'electron'
import { writeFileSync } from 'fs'
import { formatPaisaAsPkr, type FactoryStatementResult } from '../../shared/factoryLedger'
import { buildPrintPageCss, DEFAULT_PRINT_SETTINGS, type PrintSettingsDto } from '../../shared/print'
import { requireOwnerRole } from './authSession'

function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildStatementHtml(
  statement: FactoryStatementResult,
  printSettings: PrintSettingsDto = DEFAULT_PRINT_SETTINGS,
  logoDataUri?: string | null
): string {
  const pageCss = buildPrintPageCss(printSettings, 'landscape')
  const logoImg =
    printSettings.showLogo && logoDataUri
      ? `<img src="${logoDataUri}" alt="Logo" style="height:40px;width:auto;object-fit:contain;margin-right:10px;" />`
      : ''
  const periodLabel =
    statement.dateFrom || statement.dateTo
      ? `${esc(statement.dateFrom || 'Beginning')} to ${esc(statement.dateTo || 'Today')}`
      : 'All Dates'

  const rowsHtml =
    statement.rows.length === 0
      ? `<tr><td colspan="10" style="text-align:center;color:#64748b;padding:16px;">No posted transactions in the selected period.</td></tr>`
      : statement.rows
          .map(
            (r) => `
      <tr>
        <td>${esc(r.entryDate)}</td>
        <td>${esc(r.entryNo)}</td>
        <td>${esc(r.entryType.replace(/_/g, ' '))}</td>
        <td>${esc(r.sourceRef)}${r.purchaseNo ? ` / ${esc(r.purchaseNo)}` : ''}</td>
        <td>${esc(r.description)}</td>
        <td class="num">${r.payableCreditPaisa ? esc(formatPaisaAsPkr(r.payableCreditPaisa)) : '-'}</td>
        <td class="num">${r.payableDebitPaisa ? esc(formatPaisaAsPkr(r.payableDebitPaisa)) : '-'}</td>
        <td class="num">${r.advanceDebitPaisa ? esc(formatPaisaAsPkr(r.advanceDebitPaisa)) : '-'}</td>
        <td class="num">${r.advanceCreditPaisa ? esc(formatPaisaAsPkr(r.advanceCreditPaisa)) : '-'}</td>
        <td class="num"><strong>${esc(formatPaisaAsPkr(r.runningPayablePaisa))}</strong><br/><span class="muted">Adv: ${esc(formatPaisaAsPkr(r.runningAdvancePaisa))}</span></td>
      </tr>`
          )
          .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Factory Statement — ${esc(statement.factory.name)}</title>
<style>
  ${pageCss}
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; font-size: 10px; margin: 0; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1e3a5f; padding-bottom: 8px; margin-bottom: 12px; }
  .header h1 { margin: 0 0 2px; font-size: 16px; color: #1e3a5f; }
  .header p { margin: 1px 0; color: #475569; }
  .summary-grid { display: flex; gap: 10px; margin-bottom: 12px; }
  .card { flex: 1; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px; background: #f8fafc; }
  .card .lbl { font-size: 9px; color: #64748b; text-transform: uppercase; letter-spacing: 0.3px; }
  .card .val { font-size: 12px; font-weight: 700; color: #0f172a; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 5px; vertical-align: top; }
  th { background: #1e3a5f; color: #ffffff; font-weight: 600; font-size: 9px; text-align: left; }
  tr { page-break-inside: avoid; }
  .num { text-align: right; white-space: nowrap; }
  .muted { color: #64748b; font-size: 8px; }
  .closing { margin-top: 12px; border-top: 2px solid #1e3a5f; padding-top: 8px; display: flex; justify-content: space-between; }
  .note { margin-top: 8px; font-size: 9px; color: #64748b; }
</style>
</head>
<body>
  <div class="header">
    <div style="display:flex;align-items:center">
      ${logoImg}
      <div>
        <h1>${esc(printSettings.businessName)} — Unified Factory Account Statement</h1>
        <p><strong>${esc(statement.factory.name)}</strong> (${esc(statement.factory.code)})</p>
        <p>Contact: ${esc(statement.factory.contactPerson || '—')} | Phone: ${esc(statement.factory.phone)}</p>
      </div>
    </div>
    <div style="text-align:right">
      <p><strong>Period:</strong> ${periodLabel}</p>
      <p><strong>Generated:</strong> ${esc(new Date(statement.generatedAt).toLocaleString())}</p>
      <p class="muted">Unified Factory &amp; Artisan Account (factories.id #${statement.factory.id})</p>
    </div>
  </div>

  <div class="summary-grid">
    <div class="card"><div class="lbl">Opening Payable</div><div class="val">${esc(formatPaisaAsPkr(statement.openingPayablePaisa))}</div></div>
    <div class="card"><div class="lbl">Opening Unadjusted Advance</div><div class="val">${esc(formatPaisaAsPkr(statement.openingAdvancePaisa))}</div></div>
    <div class="card"><div class="lbl">Closing Factory Payable</div><div class="val">${esc(formatPaisaAsPkr(statement.closingPayablePaisa))}</div></div>
    <div class="card"><div class="lbl">Closing Unadjusted Advance</div><div class="val">${esc(formatPaisaAsPkr(statement.closingAdvancePaisa))}</div></div>
    <div class="card"><div class="lbl">Closing Net Position</div><div class="val">${esc(formatPaisaAsPkr(statement.closingNetPositionPaisa))}</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Entry No</th>
        <th>Type</th>
        <th>Source / PO</th>
        <th>Description</th>
        <th class="num">Payable Cr (+)</th>
        <th class="num">Payable Dr (-)</th>
        <th class="num">Advance Dr (+)</th>
        <th class="num">Advance Cr (-)</th>
        <th class="num">Running Bal</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="closing">
    <div>
      <strong>Period Totals:</strong>
      Payable Cr: ${esc(formatPaisaAsPkr(statement.periodPayableCreditPaisa))} |
      Payable Dr: ${esc(formatPaisaAsPkr(statement.periodPayableDebitPaisa))} |
      Advance Dr: ${esc(formatPaisaAsPkr(statement.periodAdvanceDebitPaisa))} |
      Advance Cr: ${esc(formatPaisaAsPkr(statement.periodAdvanceCreditPaisa))}
    </div>
    <div>
      <strong>Pending Cheques (not posted):</strong>
      Payable ${esc(formatPaisaAsPkr(statement.pendingChequesPayablePaisa))} |
      Advance ${esc(formatPaisaAsPkr(statement.pendingChequesAdvancePaisa))}
    </div>
  </div>
  <p class="note">Payable Balance = Payable Credits − Payable Debits. Unadjusted Advance = Advance Debits − Advance Credits. Net Position = Payable − Unadjusted Advance. All values stored in integer paisa.</p>
</body>
</html>`
}

export async function exportFactoryStatementPdf(
  parentWindow: BrowserWindow | null,
  statement: FactoryStatementResult,
  printSettings?: PrintSettingsDto,
  logoDataUri?: string | null
): Promise<{ saved: boolean; filePath?: string }> {
  requireOwnerRole('Export Factory Ledger PDF')
  const safeCode = statement.factory.code.replace(/[^a-zA-Z0-9_-]/g, '')
  const defaultName = `Factory-Statement-${safeCode}-${statement.dateTo || new Date().toISOString().slice(0, 10)}.pdf`

  const saveResult = parentWindow
    ? await dialog.showSaveDialog(parentWindow, {
        title: 'Export Factory Statement PDF',
        defaultPath: defaultName,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
      })
    : await dialog.showSaveDialog({
        title: 'Export Factory Statement PDF',
        defaultPath: defaultName,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
      })

  if (saveResult.canceled || !saveResult.filePath) {
    return { saved: false }
  }

  const html = buildStatementHtml(statement, printSettings, logoDataUri)
  const pdfWin = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false
    }
  })

  try {
    await pdfWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    const pdfBuffer = await pdfWin.webContents.printToPDF({
      pageSize: 'A4',
      landscape: true,
      printBackground: true
    })
    writeFileSync(saveResult.filePath, pdfBuffer)
    return { saved: true, filePath: saveResult.filePath }
  } finally {
    if (!pdfWin.isDestroyed()) pdfWin.destroy()
  }
}

export async function printFactoryStatement(
  statement: FactoryStatementResult,
  printSettings?: PrintSettingsDto,
  logoDataUri?: string | null
): Promise<void> {
  requireOwnerRole('Print Factory Ledger Statement')
  const html = buildStatementHtml(statement, printSettings, logoDataUri)
  const printWin = new BrowserWindow({
    show: true,
    width: 1024,
    height: 768,
    title: `Print Statement — ${statement.factory.name}`,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false
    }
  })
  await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  printWin.webContents.print({ printBackground: true })
}
