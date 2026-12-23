<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { buildUtf8Csv, type ErpExecutiveAnalytics } from '../../../../shared/reports'

const dateFrom = ref('')
const dateTo = ref('')
const data = ref<ErpExecutiveAnalytics | null>(null)
const error = ref<string | null>(null)
const section = ref<'overview' | 'sales' | 'aging' | 'factories' | 'margin'>('overview')

function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function load(): Promise<void> {
  error.value = null
  const res = await window.afErp?.reports.getExecutiveAnalytics({
    dateFrom: dateFrom.value || undefined,
    dateTo: dateTo.value || undefined
  })
  if (!res?.ok || !res.data) {
    error.value = res?.error || 'Reports require Owner authorization.'
    return
  }
  data.value = res.data
}

function printReport(): void {
  window.print()
}

function exportAgingCsv(): void {
  if (!data.value) return
  const csv = buildUtf8Csv(
    ['Code', 'Customer', 'Side', 'Net Balance (PKR)', '0-30 Days', '31-60 Days', '61-90 Days', '90+ Days'],
    data.value.customerAging.map((r) => [
      r.customerCode,
      r.customerName,
      r.balanceSide,
      (r.netBalancePaisa / 100).toFixed(2),
      (r.bucket0To30Paisa / 100).toFixed(2),
      (r.bucket31To60Paisa / 100).toFixed(2),
      (r.bucket61To90Paisa / 100).toFixed(2),
      (r.bucketOver90Paisa / 100).toFixed(2)
    ])
  )
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `af-shoes-customer-aging-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

onMounted(() => {
  void load()
})
</script>

<template>
  <section class="rp-bi">
    <header class="rp-header">
      <div>
        <h2>Reports &amp; Business Analytics — رپورٹس اور تجزیات</h2>
        <p class="muted">Reconciled directly from approved invoices, immutable ledgers, stock movements &amp; cash/bank accounts</p>
      </div>
      <div class="rp-controls">
        <input v-model="dateFrom" type="date" aria-label="From date" />
        <input v-model="dateTo" type="date" aria-label="To date" />
        <button type="button" class="btn-primary" @click="load">Apply Filter</button>
        <button type="button" @click="exportAgingCsv">Export Aging CSV</button>
        <button type="button" @click="printReport">Print / PDF</button>
      </div>
    </header>

    <div v-if="error" class="rp-error">{{ error }}</div>

    <template v-if="data">
      <nav class="rp-tabs">
        <button v-for="t in ([
          ['overview', 'Executive KPIs'],
          ['sales', 'Sales Breakdown'],
          ['aging', 'Customer Aging (DR/CR)'],
          ['factories', 'Factories & Recovery'],
          ['margin', 'Documented Margin']
        ] as const)" :key="t[0]" type="button" :class="{ active: section === t[0] }" @click="section = t[0]">
          {{ t[1] }}
        </button>
      </nav>

      <div v-if="section === 'overview'" class="rp-grid">
        <div class="card"><span>Approved Sales (فروخت)</span><strong>{{ fmtPkr(data.sales.netSalesPaisa) }}</strong><small>{{ data.sales.invoiceCount }} invoices / {{ data.sales.totalPairs }} pairs</small></div>
        <div class="card"><span>Customer Receipts</span><strong>{{ fmtPkr(data.totalCustomerReceiptsPostedPaisa) }}</strong><small>Posted funds</small></div>
        <div class="card"><span>Customer Receivable (DR)</span><strong>{{ fmtPkr(data.totalCustomerReceivablePaisa) }}</strong><small>قابلِ وصول رقم</small></div>
        <div class="card"><span>Customer Credit (CR)</span><strong>{{ fmtPkr(data.totalCustomerCreditPaisa) }}</strong><small>کسٹمر کے کھاتے میں کریڈٹ</small></div>
        <div class="card"><span>Factory Payable</span><strong>{{ fmtPkr(data.totalFactoryPayablePaisa) }}</strong><small>Payable to unified factories</small></div>
        <div class="card"><span>Factory Advance</span><strong>{{ fmtPkr(data.totalFactoryAdvancePaisa) }}</strong><small>Unadjusted advance</small></div>
        <div class="card"><span>Liquid Cash / Bank / Wallets</span><strong>{{ fmtPkr(data.liquid.grandTotalLiquidPaisa) }}</strong><small>Cash {{ fmtPkr(data.liquid.totalCashPaisa) }} | Bank {{ fmtPkr(data.liquid.totalBankPaisa) }}</small></div>
        <div class="card"><span>Stock on Hand</span><strong>{{ data.totalStockOnHandPairs }} pairs</strong><small>Raw mat. value {{ fmtPkr(data.rawMaterialValuePaisa) }}</small></div>
        <div class="card"><span>Claims Deducted</span><strong>{{ fmtPkr(data.claimsDeductedPaisa) }}</strong><small>{{ data.claimsCount }} approved claim(s)</small></div>
        <div class="card"><span>Repair Costs (Factory Paid)</span><strong>{{ fmtPkr(data.repairApprovedCostPaisa) }}</strong><small>{{ data.repairCasesCount }} case(s)</small></div>
        <div class="card"><span>Clearance Recovery</span><strong>{{ fmtPkr(data.clearanceRecoveryPaisa) }}</strong><small>{{ data.clearancePairs }} cleared pairs</small></div>
        <div class="card"><span>Deliveries Completed</span><strong>{{ data.deliveryDeliveredJobs }} / {{ data.deliveryTotalJobs }}</strong><small>Approved invoice jobs</small></div>
      </div>

      <div v-else-if="section === 'sales'" class="rp-split">
        <table class="rp-table">
          <thead><tr><th>Customer</th><th>Invoices</th><th>Net Sales</th></tr></thead>
          <tbody>
            <tr v-for="c in data.sales.byCustomer" :key="c.customerId">
              <td>{{ c.customerName }}</td><td class="num">{{ c.invoiceCount }}</td><td class="num">{{ fmtPkr(c.netSalesPaisa) }}</td>
            </tr>
          </tbody>
        </table>
        <table class="rp-table">
          <thead><tr><th>Design</th><th>Pairs</th><th>Net Sales</th></tr></thead>
          <tbody>
            <tr v-for="d in data.sales.byDesign" :key="d.designCode">
              <td><code>{{ d.designCode }}</code> {{ d.designName }}</td><td class="num">{{ d.totalPairs }}</td><td class="num">{{ fmtPkr(d.netSalesPaisa) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-else-if="section === 'aging'">
        <p class="muted"><strong>DR</strong> — قابلِ وصول رقم (Customer owes the business) &nbsp;|&nbsp; <strong>CR</strong> — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer's account)</p>
        <table class="rp-table">
          <thead><tr><th>Code</th><th>Customer</th><th>Side</th><th>Net Balance</th><th>0–30d</th><th>31–60d</th><th>61–90d</th><th>90+d</th></tr></thead>
          <tbody>
            <tr v-for="r in data.customerAging" :key="r.customerId">
              <td><code>{{ r.customerCode }}</code></td><td>{{ r.customerName }}</td>
              <td><strong>{{ r.balanceSide }}</strong></td>
              <td class="num"><strong>{{ fmtPkr(Math.abs(r.netBalancePaisa)) }}</strong></td>
              <td class="num">{{ fmtPkr(r.bucket0To30Paisa) }}</td>
              <td class="num">{{ fmtPkr(r.bucket31To60Paisa) }}</td>
              <td class="num">{{ fmtPkr(r.bucket61To90Paisa) }}</td>
              <td class="num">{{ fmtPkr(r.bucketOver90Paisa) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <table v-else-if="section === 'factories'" class="rp-table">
        <thead><tr><th>Factory</th><th>Payable</th><th>Advance</th><th>Claim Ded.</th><th>Repair Cost</th><th>Clearance Rec.</th></tr></thead>
        <tbody>
          <tr v-for="f in data.factorySummary" :key="f.factoryId">
            <td>{{ f.factoryName }}</td>
            <td class="num">{{ fmtPkr(f.payableBalancePaisa) }}</td>
            <td class="num">{{ fmtPkr(f.advanceBalancePaisa) }}</td>
            <td class="num">{{ fmtPkr(f.claimDeductionsPaisa) }}</td>
            <td class="num">{{ fmtPkr(f.repairCostsPaisa) }}</td>
            <td class="num">{{ fmtPkr(f.clearanceRecoveriesPaisa) }}</td>
          </tr>
        </tbody>
      </table>

      <div v-else class="rp-margin">
        <div class="m-row"><span>Approved Sales Revenue</span><strong>{{ fmtPkr(data.sales.netSalesPaisa) }}</strong></div>
        <div class="m-row"><span>− Recorded Production Costs</span><strong>{{ fmtPkr(data.productionTotalCostPaisa) }}</strong></div>
        <div class="m-row"><span>− Posted Business Expenses</span><strong>{{ fmtPkr(data.liquid.postedExpensesPaisa) }}</strong></div>
        <div class="m-row total"><span>Documented Operational Margin</span><strong>{{ fmtPkr(data.documentedMarginPaisa) }}</strong></div>
        <p class="muted">{{ data.marginDisclaimer }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.rp-bi { padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; height: 100%; overflow: auto; }
.rp-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
.rp-header h2 { margin: 0; font-size: 17px; color: #1e293b; }
.muted { margin: 2px 0 0; font-size: 12px; color: #64748b; }
.rp-controls { display: flex; gap: 6px; flex-wrap: wrap; }
.rp-controls input, .rp-controls button { padding: 4px 8px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.btn-primary { background: #0f172a; color: #fff; border-color: #0f172a; cursor: pointer; }
.rp-error { padding: 8px 12px; background: #fee2e2; color: #991b1b; border-radius: 6px; font-size: 12px; }
.rp-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.rp-tabs button { padding: 5px 10px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 5px; font-size: 12px; cursor: pointer; }
.rp-tabs button.active { background: #0f172a; color: #fff; border-color: #0f172a; }
.rp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 4px; }
.card span { font-size: 11px; color: #64748b; }
.card strong { font-size: 15px; color: #0f172a; }
.card small { font-size: 11px; color: #475569; }
.rp-split { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
.rp-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.rp-table th, .rp-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.rp-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.rp-margin { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; max-width: 520px; display: flex; flex-direction: column; gap: 8px; }
.m-row { display: flex; justify-content: space-between; font-size: 13px; }
.m-row.total { border-top: 2px solid #0f172a; padding-top: 8px; font-size: 15px; }
</style>
