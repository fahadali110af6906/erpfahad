<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Edit3, Eye, Plus, Power, Save, Search } from 'lucide-vue-next'
import type { FactoryRecord } from '@shared/purchase'
import { useAppStore } from '../../stores/appStore'
import { usePurchaseStore } from '../../stores/purchaseStore'

const appStore = useAppStore()
const purchaseStore = usePurchaseStore()

const search = ref('')
const statusFilter = ref<'all' | 'active' | 'inactive'>('all')
const editingId = ref<number | null>(null)
const formOpen = ref(false)
const detailFactory = ref<FactoryRecord | null>(null)
const errorMsg = ref<string | null>(null)

const code = ref('')
const name = ref('')
const contactPerson = ref('')
const phone = ref('')
const address = ref('')
const notes = ref('')

onMounted(() => void reload())

async function reload(): Promise<void> {
  await Promise.all([
    purchaseStore.loadFactories(search.value, statusFilter.value),
    purchaseStore.loadPurchases()
  ])
}

const factoryPurchases = computed(() => {
  if (!detailFactory.value) return []
  return purchaseStore.purchases.filter((p) => p.factoryId === detailFactory.value!.id)
})

function openNew(): void {
  editingId.value = null
  code.value = `FAC-${String(purchaseStore.factories.length + 1).padStart(3, '0')}`
  name.value = ''
  contactPerson.value = ''
  phone.value = ''
  address.value = ''
  notes.value = ''
  errorMsg.value = null
  formOpen.value = true
}

function openEdit(f: FactoryRecord): void {
  editingId.value = f.id
  code.value = f.code
  name.value = f.name
  contactPerson.value = f.contactPerson
  phone.value = f.phone
  address.value = f.address
  notes.value = f.notes
  errorMsg.value = null
  formOpen.value = true
}

async function saveFactory(): Promise<void> {
  if (!window.afErp?.purchase) return
  errorMsg.value = null
  const payload = {
    code: code.value.trim(),
    name: name.value.trim(),
    contactPerson: contactPerson.value.trim(),
    phone: phone.value.trim(),
    address: address.value.trim(),
    notes: notes.value.trim(),
    status: 'active' as const
  }
  const res = editingId.value
    ? await window.afErp.purchase.updateFactory(editingId.value, payload)
    : await window.afErp.purchase.createFactory(payload)
  if (!res.ok) {
    errorMsg.value = res.error ?? 'Failed to save factory.'
    return
  }
  formOpen.value = false
  appStore.showNotice(editingId.value ? 'Factory updated.' : `Factory "${res.data?.name}" created.`)
  await reload()
}

async function toggleStatus(f: FactoryRecord): Promise<void> {
  if (!window.afErp?.purchase) return
  const next = f.status === 'active' ? 'inactive' : 'active'
  const res = await window.afErp.purchase.setFactoryStatus(f.id, next)
  if (res.ok) {
    appStore.showNotice(`Factory "${f.name}" marked ${next}.`)
    await reload()
  }
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Factory Master Records</h2>
        <div style="font-size: 11px; color: #64748b">
          Supplier directory only — financial ledgers, labor accounts, and settlements are deferred to a future phase.
        </div>
      </div>
      <button type="button" class="btn-primary-blue" @click="openNew">
        <Plus :size="14" /> Add Factory
      </button>
    </div>

    <div class="catalog-toolbar">
      <div class="catalog-search-wrap">
        <Search :size="13" class="search-icon" />
        <input v-model="search" type="search" class="erp-input" style="padding-inline-start: 28px" placeholder="Search factory name, code, or phone..." @input="reload" />
      </div>
      <select v-model="statusFilter" class="erp-input catalog-filter-select" @change="reload">
        <option value="all">All Statuses</option>
        <option value="active">Active Only</option>
        <option value="inactive">Inactive Only</option>
      </select>
    </div>

    <div v-if="formOpen" class="sub-box" style="margin-bottom: 10px">
      <div class="sub-box-title">{{ editingId ? 'Edit Factory' : 'Register New Factory' }}</div>
      <div v-if="errorMsg" class="form-alert-error">{{ errorMsg }}</div>
      <div class="form-row-3">
        <label class="form-field"><span>Factory Code *</span><input v-model="code" class="erp-input" /></label>
        <label class="form-field"><span>Factory Name *</span><input v-model="name" class="erp-input" /></label>
        <label class="form-field"><span>Phone Number *</span><input v-model="phone" class="erp-input" /></label>
      </div>
      <div class="form-row-3">
        <label class="form-field"><span>Contact Person</span><input v-model="contactPerson" class="erp-input" /></label>
        <label class="form-field"><span>Address</span><input v-model="address" class="erp-input" /></label>
        <label class="form-field"><span>Notes</span><input v-model="notes" class="erp-input" /></label>
      </div>
      <div style="display: flex; gap: 6px; justify-content: flex-end">
        <button type="button" class="btn-secondary" @click="formOpen = false">Cancel</button>
        <button type="button" class="btn-primary-blue" @click="saveFactory"><Save :size="13" /> Save Factory</button>
      </div>
    </div>

    <div class="table-scroll">
      <table class="erp-table">
        <thead>
          <tr><th>Code</th><th>Factory Name</th><th>Contact</th><th>Phone</th><th>Address</th><th>Status</th><th>Actions</th></tr>
        </thead>
        <tbody>
          <tr v-if="purchaseStore.factories.length === 0">
            <td colspan="7" class="table-empty-cell">No factories registered yet. Click <strong>Add Factory</strong> to add one.</td>
          </tr>
          <tr v-for="f in purchaseStore.factories" :key="f.id">
            <td class="num-cell"><strong>{{ f.code }}</strong></td>
            <td>{{ f.name }}</td>
            <td>{{ f.contactPerson || '—' }}</td>
            <td class="num-cell">{{ f.phone }}</td>
            <td>{{ f.address || '—' }}</td>
            <td>
              <span class="status-badge" :class="f.status === 'active' ? 'status-transit' : 'status-draft'">
                {{ f.status === 'active' ? 'Active' : 'Inactive' }}
              </span>
            </td>
            <td>
              <div class="row-actions-group">
                <button type="button" class="row-action-btn" @click="detailFactory = f">
                  <Eye :size="11" /> View
                </button>
                <button type="button" class="row-action-btn row-btn-amber" @click="openEdit(f)">
                  <Edit3 :size="11" /> Edit
                </button>
                <button type="button" class="row-action-btn row-btn-slate" @click="toggleStatus(f)">
                  <Power :size="11" /> {{ f.status === 'active' ? 'Deactivate' : 'Activate' }}
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Factory Details & Historical Purchases Modal -->
    <div v-if="detailFactory" class="modal-backdrop" @click.self="detailFactory = null">
      <div class="modal-card" style="width: 680px; max-width: 94vw" role="dialog" aria-modal="true">
        <h3>{{ detailFactory.code }} — {{ detailFactory.name }}</h3>
        <p>
          Status: <strong>{{ detailFactory.status }}</strong> &nbsp;|&nbsp;
          Contact: {{ detailFactory.contactPerson || '—' }} &nbsp;|&nbsp;
          Phone: {{ detailFactory.phone }}<br />
          Address: {{ detailFactory.address || '—' }}
        </p>
        <div style="font-size: 12px; font-weight: 700; margin-bottom: 6px">
          Historical Purchases ({{ factoryPurchases.length }})
        </div>
        <div class="table-scroll">
          <table class="erp-table">
            <thead>
              <tr><th>Purchase No.</th><th>Date</th><th>Ordered</th><th>Received</th><th>Pending</th><th>Status</th></tr>
            </thead>
            <tbody>
              <tr v-if="factoryPurchases.length === 0">
                <td colspan="6" class="table-empty-cell">No historical purchases for this factory.</td>
              </tr>
              <tr v-for="p in factoryPurchases" :key="p.id">
                <td><strong>{{ p.purchaseNo }}</strong></td>
                <td class="num-cell">{{ p.purchaseDate }}</td>
                <td class="num-cell">{{ p.totalOrderedPairs }} pr</td>
                <td class="num-cell">{{ p.totalReceivedPairs }} pr</td>
                <td class="num-cell">{{ p.totalPendingPairs }} pr</td>
                <td>{{ p.status }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="detailFactory = null">Close</button>
        </div>
      </div>
    </div>
  </div>
</template>
