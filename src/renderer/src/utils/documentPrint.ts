import type { GenericPrintDocumentInput } from '../../../shared/print'

export interface PrintActionOutcome {
  ok: boolean
  message: string
}

export async function exportErpDocumentPdf(doc: GenericPrintDocumentInput): Promise<PrintActionOutcome> {
  if (!window.afErp?.print?.exportDocumentPdf) {
    return { ok: false, message: 'PDF export is unavailable in this environment.' }
  }
  try {
    const res = await window.afErp.print.exportDocumentPdf(doc)
    if (!res?.ok) {
      return { ok: false, message: res?.error || 'PDF export failed.' }
    }
    if (!res.data?.saved) {
      return { ok: true, message: 'PDF export cancelled.' }
    }
    return { ok: true, message: `PDF saved: ${res.data.filePath}` }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'PDF export failed.' }
  }
}

export async function printErpDocument(
  doc: GenericPrintDocumentInput,
  silent = false
): Promise<PrintActionOutcome> {
  if (!window.afErp?.print?.printDocument) {
    return { ok: false, message: 'Printing is unavailable in this environment.' }
  }
  try {
    const res = await window.afErp.print.printDocument(doc, silent)
    if (res?.data?.cancelled) {
      return { ok: true, message: 'Print cancelled.' }
    }
    if (!res?.ok) {
      return { ok: false, message: res?.error || 'Printing failed.' }
    }
    return { ok: true, message: `Sent to printer: ${doc.docRef}` }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Printing failed.' }
  }
}
