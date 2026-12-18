<script setup lang="ts">
import { useAppStore } from '../stores/appStore'

const store = useAppStore()
const todayLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: '2-digit',
  year: 'numeric'
}).format(new Date())
</script>

<template>
  <footer class="statusbar" aria-label="Application status bar">
    <div>
      Database: Not Connected (Phase 03 Shell) &nbsp;|&nbsp;
      Mode: Synthetic Demo Data &nbsp;|&nbsp;
      Direction: {{ store.direction.toUpperCase() }} &nbsp;|&nbsp;
      Register: Not Initialized
    </div>
    <div>
      {{ todayLabel }} &nbsp;|&nbsp;
      AF Shoes Enterprise ERP v6.0 (Shell v0.3.0)
    </div>
  </footer>
</template>
