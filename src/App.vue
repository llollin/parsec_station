<template>
  <AppShell />
  <NewSessionDialog v-if="ui.showNewSession" />
</template>

<script setup lang="ts">
import AppShell from '@/components/layout/AppShell.vue'
import NewSessionDialog from '@/components/sessions/NewSessionDialog.vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
</script>
