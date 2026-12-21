<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  AUTH_POLICY,
  type AuditOutcome,
  type AuditQueryFilter,
  type AuthAuditLogRow,
  type UserWithPermissionsDto
} from '../../../../shared/auth'

const props = defineProps<{
  users: UserWithPermissionsDto[]
}>()

const EVENT_TYPE_OPTIONS = [
  'auth.setup.completed',
  'auth.setup.rejected',
  'auth.login.success',
  'auth.login.failure',
  'auth.login.locked',
  'auth.logout',
  'auth.session.lock',
  'auth.session.unlock',
  'auth.recovery.regenerated',
  'auth.recovery.regeneration_failed',
  'auth.recovery.used',
  'user.created',
  'user.updated',
  'user.deactivated',
  'user.reactivated',
  'password.changed',
  'password.change_failed',
  'password.reset',
  'permission.updated',
  'security.settings.updated',
  'authz.denied'
] as const

const dateFrom = ref('')
const dateTo = ref('')
const actorUserId = ref('')
const eventType = ref('')
const outcome = ref<'' | AuditOutcome>('')
const search = ref('')

const rows = ref<AuthAuditLogRow[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = AUTH_POLICY.DEFAULT_AUDIT_PAGE_SIZE

const loading = ref(false)
const errorMsg = ref<string | null>(null)
let latestRequestSeq = 0

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const rangeStart = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize + 1))
const rangeEnd = computed(() => Math.min(total.value, page.value * pageSize))

function formatDetails(details: Record<string, unknown> | null): string {
  if (!details) return '—'
  const entries = Object.entries(details)
  if (entries.length === 0) return '—'
  return entries
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ')
}

function formatTs(iso: string): string {
  return iso.replace('T', ' ').slice(0, 19)
}

async function fetchAudit(targetPage = page.value): Promise<void> {
  if (!window.afErp?.audit) {
    errorMsg.value = 'Audit service is unavailable.'
    return
  }

  const reqSeq = ++latestRequestSeq
  loading.value = true
  errorMsg.value = null

  const filter: Partial<AuditQueryFilter> = {
    page: targetPage,
    pageSize
  }
  if (dateFrom.value) filter.dateFrom = dateFrom.value
  if (dateTo.value) filter.dateTo = dateTo.value
  if (actorUserId.value) filter.actorUserId = actorUserId.value
  if (eventType.value) filter.eventType = eventType.value
  if (outcome.value) filter.outcome = outcome.value
  if (search.value.trim()) filter.search = search.value.trim()

  try {
    const res = await window.afErp.audit.list(filter)
    // Ignore stale responses from superseded filter/page requests
    if (reqSeq !== latestRequestSeq) return

    if (!res.ok || !res.data) {
      errorMsg.value = res.error ?? 'Failed to load audit trail.'
      rows.value = []
      total.value = 0
      return
    }

    rows.value = res.data.rows
    total.value = res.data.total
    page.value = res.data.page
  } catch {
    if (reqSeq !== latestRequestSeq) return
    errorMsg.value = 'Unable to load audit trail. Please try again.'
    rows.value = []
    total.value = 0
  } finally {
    if (reqSeq === latestRequestSeq) {
      loading.value = false
    }
  }
}

function applyFilters(): void {
  page.value = 1
  fetchAudit(1)
}

function clearFilters(): void {
  dateFrom.value = ''
  dateTo.value = ''
  actorUserId.value = ''
  eventType.value = ''
  outcome.value = ''
  search.value = ''
  page.value = 1
  fetchAudit(1)
}

function goPrev(): void {
  if (page.value <= 1 || loading.value) return
  fetchAudit(page.value - 1)
}

function goNext(): void {
  if (page.value >= totalPages.value || loading.value) return
  fetchAudit(page.value + 1)
}

onMounted(() => {
  fetchAudit(1)
})
</script>

<template>
  <section class="aud-card" aria-label="Security Audit Trail">
    <div class="aud-info">
      <strong>Append-Only Security Audit Trail</strong> — Records cannot be edited or deleted.
      Passwords, password hashes, recovery codes, and session secrets are never recorded.
    </div>

    <form class="aud-filters" @submit.prevent="applyFilters">
      <div class="aud-field">
        <label for="aud-from">Date From</label>
        <input id="aud-from" v-model="dateFrom" type="date" class="aud-input" />
      </div>
      <div class="aud-field">
        <label for="aud-to">Date To</label>
        <input id="aud-to" v-model="dateTo" type="date" class="aud-input" />
      </div>
      <div class="aud-field">
        <label for="aud-actor">Actor</label>
        <select id="aud-actor" v-model="actorUserId" class="aud-select">
          <option value="">All Users</option>
          <option v-for="u in props.users" :key="u.id" :value="u.id">
            {{ u.displayName }} ({{ u.username }})
          </option>
        </select>
      </div>
      <div class="aud-field">
        <label for="aud-event">Event Type</label>
        <select id="aud-event" v-model="eventType" class="aud-select">
          <option value="">All Events</option>
          <option v-for="ev in EVENT_TYPE_OPTIONS" :key="ev" :value="ev">{{ ev }}</option>
        </select>
      </div>
      <div class="aud-field">
        <label for="aud-outcome">Result</label>
        <select id="aud-outcome" v-model="outcome" class="aud-select">
          <option value="">All</option>
          <option value="success">Success</option>
          <option value="failure">Failure</option>
        </select>
      </div>
      <div class="aud-field aud-field-search">
        <label for="aud-search">Search</label>
        <input
          id="aud-search"
          v-model="search"
          type="search"
          class="aud-input"
          placeholder="Actor, event, target, details..."
        />
      </div>
      <div class="aud-filter-btns">
        <button type="submit" class="aud-btn aud-btn-primary" :disabled="loading">Apply</button>
        <button type="button" class="aud-btn" :disabled="loading" @click="clearFilters">
          Clear
        </button>
        <button type="button" class="aud-btn" :disabled="loading" @click="fetchAudit(page)">
          Refresh
        </button>
      </div>
    </form>

    <div v-if="errorMsg" class="aud-err" role="alert">{{ errorMsg }}</div>

    <div class="aud-table-wrap">
      <table class="aud-table">
        <thead>
          <tr>
            <th>Timestamp (UTC)</th>
            <th>Actor</th>
            <th>Role</th>
            <th>Event Type</th>
            <th>Target</th>
            <th>Result</th>
            <th>Safe Details</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="loading">
            <td colspan="7" class="aud-state">Loading audit events...</td>
          </tr>
          <tr v-else-if="rows.length === 0">
            <td colspan="7" class="aud-state">No audit events match the selected filters.</td>
          </tr>
          <tr v-for="row in rows" v-else :key="row.id">
            <td class="aud-nowrap"><code>{{ formatTs(row.occurredAt) }}</code></td>
            <td><strong>{{ row.actorUsername ?? 'anonymous' }}</strong></td>
            <td>{{ row.actorRole ?? '—' }}</td>
            <td><code>{{ row.eventType }}</code></td>
            <td>{{ row.targetId ?? row.targetType ?? '—' }}</td>
            <td>
              <span :class="['aud-badge', row.outcome === 'success' ? 'aud-ok' : 'aud-fail']">
                {{ row.outcome }}
              </span>
            </td>
            <td class="aud-details">{{ formatDetails(row.details) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="aud-pager">
      <span>Showing {{ rangeStart }}–{{ rangeEnd }} of {{ total }} events (page size: {{ pageSize }})</span>
      <div class="aud-pager-btns">
        <button type="button" class="aud-btn" :disabled="page <= 1 || loading" @click="goPrev">
          Previous
        </button>
        <span class="aud-page-num">Page {{ page }} of {{ totalPages }}</span>
        <button
          type="button"
          class="aud-btn"
          :disabled="page >= totalPages || loading"
          @click="goNext"
        >
          Next
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.aud-card {
  background: #fff;
  border: 1px solid #dde3ea;
  border-radius: 10px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}
.aud-info {
  padding: 8px 11px;
  border-radius: 7px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1e40af;
  font-size: 11.5px;
}
.aud-err {
  padding: 8px 11px;
  border-radius: 7px;
  background: #fef2f2;
  border: 1px solid #fca5a5;
  color: #991b1b;
  font-size: 11.5px;
}
.aud-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: flex-end;
}
.aud-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 130px;
  flex: 1 1 130px;
}
.aud-field-search {
  flex: 2 1 180px;
}
.aud-field label {
  font-size: 11.5px;
  font-weight: 700;
  color: #374151;
}
.aud-input,
.aud-select {
  height: 32px;
  padding: 0 8px;
  border: 1px solid #c8d1dc;
  border-radius: 7px;
  font-family: inherit;
  font-size: 12px;
  background: #fff;
}
.aud-filter-btns {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
.aud-btn {
  height: 32px;
  padding: 0 11px;
  border-radius: 7px;
  border: 1px solid #c8d1dc;
  background: #fff;
  color: #1f2937;
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.aud-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.aud-btn-primary {
  background: #3a6cdd;
  border-color: #2c57be;
  color: #fff;
}
.aud-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid #dde3ea;
  border-radius: 8px;
}
.aud-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.aud-table th {
  background: #f3f4f8;
  color: #526071;
  font-weight: 700;
  text-align: start;
  padding: 8px 10px;
  border-bottom: 1px solid #c8d1dc;
  white-space: nowrap;
}
.aud-table td {
  padding: 7px 10px;
  border-bottom: 1px solid #dde3ea;
  vertical-align: top;
}
.aud-table tr:last-child td {
  border-bottom: none;
}
.aud-nowrap {
  white-space: nowrap;
}
.aud-details {
  font-size: 11px;
  color: #4b5563;
  word-break: break-word;
}
.aud-state {
  text-align: center;
  padding: 20px;
  color: #6b7280;
}
.aud-badge {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
}
.aud-ok {
  background: #d1fae5;
  color: #065f46;
  border: 1px solid #6ee7b7;
}
.aud-fail {
  background: #fee2e2;
  color: #991b1b;
  border: 1px solid #fca5a5;
}
.aud-pager {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11.5px;
  color: #526071;
}
.aud-pager-btns {
  display: flex;
  align-items: center;
  gap: 8px;
}
.aud-page-num {
  font-weight: 700;
  color: #1f2937;
}
</style>
