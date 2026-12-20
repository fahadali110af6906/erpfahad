<script setup lang="ts">
import { useAppStore } from '../stores/appStore'
import { useCatalogStore } from '../stores/catalogStore'

const store = useAppStore()
const catalogStore = useCatalogStore()
const todayLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: '2-digit',
  year: 'numeric'
}).format(new Date())
</script>

<template>
  <footer class="statusbar" aria-label="Application status bar">
    <div>
      <template v-if="catalogStore.dbConnected">
        Catalog DB: Local SQLite Connected ({{ catalogStore.stats?.activeCount ?? 0 }} Active /
        {{ catalogStore.stats?.archivedCount ?? 0 }} Archived Designs)
      </template>
      <template v-else>
        Catalog DB: Not Connected
      </template>
      &nbsp;|&nbsp;
      Dashboard: Synthetic Demo Data &nbsp;|&nbsp;
      Direction: {{ store.direction.toUpperCase() }} &nbsp;|&nbsp;
      Stock Ledger: Active (Phase 05)
    </div>
    <div>
      {{ todayLabel }} &nbsp;|&nbsp;
      AF Shoes Enterprise ERP v6.0 (Phase 05)
    </div>
  </footer>
</template>
