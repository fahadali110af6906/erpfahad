<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { CustomerRecord } from '../../../../shared/customers'
import type {
  CustomerPaymentMethod,
  CustomerReceiptRecord,
  InvoiceOutstandingRow
} from '../../../../shared/customerReceipts'
import { formatPaisaAsPkr } from '../../../../shared/factoryLedger'
import type { GenericPrintDocumentInput } from '../../../../shared/print'
import { useAuthStore } from '../../stores/authStore'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const authStore = useAuthStore()
const customers = ref<CustomerRecord[]>([])
const receipts = ref<CustomerReceiptRecord[]>([])
const outstandings = ref<InvoiceOutstandingRow[]>([])
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const customerId = ref(0)
const receiptDate = ref(new Date().toISOString().slice(0, 10))
const paymentMethod = ref<CustomerPaymentMethod>('cash')
const amountPkr = ref(0)
const referenceNo = ref('')
const notes = ref('')
const chequeNo = ref('')
const bankName = ref('')
const chequeDate = ref(new Date().toISOString().slice(0, 10))

async function loadAll(): Promise<void> {
  const [cRes, rRes] = await Promise.all([
    window.afErp?.customer.list({ status: 'active' }),
    window.afErp?.receipts.list()
  ])
  if (cRes?.ok && cRes.data) {
    customers.value = cRes.data
    if (!customerId.value && cRes.data[0]) customerId.value = cRes.data[0].id
  }
  if (rRes?.ok && rRes.data) receipts.value = rRes.data
  if (customerId.value) {
    const oRes = await window.afErp?.receipts.listOutstandings(customerId.value)
    if (oRes?.ok && oRes.data) outstandings.value = oRes.data
  }
}

async function createDraft(): Promise<void> {
  const res = await window.afErp?.receipts.createDraft({
    customerId: customerId.value,
    receiptDate: receiptDate.value,
    paymentMethod: paymentMethod.value,
    amountPkr: amountPkr.value,
    referenceNo: referenceNo.value,
    notes: notes.value,
    allocations: [],
    chequeNo: paymentMethod.value === 'cheque' ? chequeNo.value : undefined,
    bankName: paymentMethod.value === 'cheque' ? bankName.value : undefined,
    chequeDate: paymentMethod.value === 'cheque' ? chequeDate.value : undefined
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Could not create receipt draft.' }
    return
  }
  amountPkr.value = 0
  referenceNo.value = ''
  notice.value = { type: 'success', text: `Draft receipt ${res.data?.receiptNo} saved.` }
  await loadAll()
}

async function approve(id: number): Promise<void> {
  const res = await window.afErp?.receipts.approve(id)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Approval failed.' }
    return
  }
  notice.value = { type: 'success', text: `Receipt updated: ${res.data?.status}` }
  await loadAll()
}

async function transitionCheque(chequeId: number, targetStatus: 'cleared' | 'bounced' | 'cancelled'): Promise<void> {
  const res = await window.afErp?.receipts.transitionCheque({
    chequeId,
    targetStatus,
    eventDate: new Date().toISOString().slice(0, 10),
    notes: `Cheque marked ${targetStatus}`
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Cheque transition failed.' }
    return
  }
  await loadAll()
}

async function reverseReceipt(id: number): Promise<void> {
  const res = await window.afErp?.receipts.reverse({ receiptId: id, reason: 'Owner authorized reversal' })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Reversal failed.' }
    return
  }
  await loadAll()
}

function buildReceiptDoc(r: CustomerReceiptRecord): GenericPrintDocumentInput {
  const meta: string[] = [
    `Customer: ${r.customerName}`,
    `Method: ${r.paymentMethod.replace(/_/g, ' ').toUpperCase()}`
  ]
  if (r.referenceNo) meta.push(`Reference: ${r.referenceNo}`)
  if (r.cheque) meta.push(`Cheque: ${r.cheque.chequeNo} (${r.cheque.bankName}) — ${r.cheque.status}`)
  if (r.notes) meta.push(`Notes: ${r.notes}`)
  return {
    title: 'Customer Payment Receipt',
    docRef: r.receiptNo,
    docDate: r.receiptDate,
    statusLabel: r.status.toUpperCase(),
    metaLines: meta,
    headers: ['Description', 'Method', 'Amount'],
    numericCols: [2],
    rows: [[`Payment received from ${r.customerName}`, r.paymentMethod, formatPaisaAsPkr(r.amountPaisa)]],
    totals: [
      { label: 'Receipt Amount', value: formatPaisaAsPkr(r.amountPaisa), emphasize: true },
      { label: 'Unallocated Advance', value: formatPaisaAsPkr(r.remainingAdvancePaisa) }
    ],
    footerNote: 'Thank you for your payment — شکریہ!',
    filename: `Receipt-${r.receiptNo}`
  }
}

async function exportReceiptPdf(r: CustomerReceiptRecord): Promise<void> {
  const out = await exportErpDocumentPdf(buildReceiptDoc(r))
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}

async function printReceipt(r: CustomerReceiptRecord): Promise<void> {
  const out = await printErpDocument(buildReceiptDoc(r))
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}

onMounted(() => {
  void loadAll()
})
</script>

<template>
  <div class="rc-root">
    <div v-if="notice" class="rc-notice" :class="notice.type">{{ notice.text }}</div>
    <div class="rc-card">
      <h3>Record Customer Receipt (Draft → Owner Approval)</h3>
      <div class="rc-grid">
        <label class="rc-field"><span>Customer</span><select v-model.number="customerId" class="rc-input" @change="loadAll"><option v-for="c in customers" :key="c.id" :value="c.id">{{ c.customerCode }} — {{ c.name }}</option></select></label>
        <label class="rc-field"><span>Date</span><input v-model="receiptDate" type="date" class="rc-input" /></label>
        <label class="rc-field"><span>Method</span><select v-model="paymentMethod" class="rc-input"><option value="cash">Cash</option><option value="bank_transfer">Bank Transfer</option><option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option><option value="cheque">Cheque</option></select></label>
        <label class="rc-field"><span>Amount (PKR)</span><input v-model.number="amountPkr" type="number" min="1" class="rc-input" /></label>
        <label class="rc-field"><span>Reference No</span><input v-model="referenceNo" class="rc-input" placeholder="Tx ID / Ref" /></label>
        <label class="rc-field"><span>Notes</span><input v-model="notes" class="rc-input" /></label>
      </div>
      <div v-if="paymentMethod === 'cheque'" class="rc-grid" style="margin-top:8px">
        <label class="rc-field"><span>Cheque No</span><input v-model="chequeNo" class="rc-input" /></label>
        <label class="rc-field"><span>Bank Name</span><input v-model="bankName" class="rc-input" /></label>
        <label class="rc-field"><span>Cheque Date</span><input v-model="chequeDate" type="date" class="rc-input" /></label>
      </div>
      <button type="button" class="rc-btn primary" style="margin-top:8px" @click="createDraft">Save Receipt Draft</button>
    </div>

    <div class="rc-card" style="margin-top:10px">
      <h3>Customer Receipts &amp; Cheque History</h3>
      <table class="rc-table">
        <thead><tr><th>Receipt</th><th>Date</th><th>Customer</th><th>Method</th><th>Amount</th><th>Unalloc. Adv</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          <tr v-for="r in receipts" :key="r.id">
            <td><strong>{{ r.receiptNo }}</strong></td>
            <td>{{ r.receiptDate }}</td>
            <td>{{ r.customerName }}</td>
            <td>{{ r.paymentMethod }}</td>
            <td>{{ formatPaisaAsPkr(r.amountPaisa) }}</td>
            <td>{{ formatPaisaAsPkr(r.remainingAdvancePaisa) }}</td>
            <td>{{ r.status }}</td>
            <td>
              <button type="button" class="rc-btn sm" @click="exportReceiptPdf(r)">PDF</button>
              <button type="button" class="rc-btn sm" @click="printReceipt(r)">Print</button>
              <button v-if="r.status === 'draft' && authStore.isOwner" type="button" class="rc-btn sm" @click="approve(r.id)">Approve</button>
              <button v-if="r.cheque?.status === 'issued_pending' && r.status === 'pending_clearance' && authStore.isOwner" type="button" class="rc-btn sm" @click="transitionCheque(r.cheque.id, 'cleared')">Clear</button>
              <button v-if="r.cheque?.status === 'issued_pending' && r.status === 'pending_clearance' && authStore.isOwner" type="button" class="rc-btn sm" @click="transitionCheque(r.cheque.id, 'bounced')">Bounce</button>
              <button v-if="r.status === 'posted' && authStore.isOwner" type="button" class="rc-btn sm danger" @click="reverseReceipt(r.id)">Reverse</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.rc-card { background:#fff; border:1px solid #d4dde8; border-radius:8px; padding:12px; }
.rc-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
.rc-field { display:flex; flex-direction:column; gap:3px; font-size:12px; font-weight:600; }
.rc-input { border:1px solid #cbd5e1; border-radius:5px; padding:6px 8px; font-size:12px; }
.rc-btn { border:1px solid #cbd5e1; background:#fff; padding:6px 12px; border-radius:5px; cursor:pointer; font-weight:600; font-size:12px; }
.rc-btn.primary { background:#2563eb; color:#fff; border-color:#2563eb; }
.rc-btn.danger { background:#dc2626; color:#fff; border-color:#dc2626; }
.rc-btn.sm { padding:3px 8px; font-size:11px; margin-right:4px; }
.rc-table { width:100%; border-collapse:collapse; font-size:12px; }
.rc-table th, .rc-table td { border-bottom:1px solid #e2e8f0; padding:7px; text-align:left; }
.rc-notice { padding:8px; border-radius:6px; margin-bottom:8px; font-size:12px; }
.rc-notice.success { background:#dcfce7; color:#166534; }
.rc-notice.error { background:#fee2e2; color:#991b1b; }
</style>
