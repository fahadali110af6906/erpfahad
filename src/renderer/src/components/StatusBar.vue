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
        Local SQLite Connected ({{ catalogStore.stats?.activeCount ?? 0 }} Active /
        {{ catalogStore.stats?.archivedCount ?? 0 }} Archived Designs)
      </template>
      <template v-else>
        Database: Not Connected
      </template>
      &nbsp;|&nbsp;
      Packing Rule: 6-Pair &amp; 12-Pair Complete Only
      &nbsp;|&nbsp;
      Direction: {{ store.direction.toUpperCase() }}
      <template v-if="store.activeModuleId === 'dashboard'">
        &nbsp;|&nbsp; Dashboard Preview Cards: Demo
      </template>
    </div>
    <div>
      {{ todayLabel }} &nbsp;|&nbsp;
      AF Shoes Enterprise ERP v6.0
    </div>
  </footer>
</template>
