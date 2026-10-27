<template>
  <AppShell />
  <NewSessionDialog v-if="ui.showNewSession" />
  <HostKeyDialog />
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import AppShell from '@/components/layout/AppShell.vue'
import NewSessionDialog from '@/components/sessions/NewSessionDialog.vue'
import HostKeyDialog from '@/components/common/HostKeyDialog.vue'
import { useUiStore } from '@/stores/ui'
import { useSessionsStore } from '@/stores/sessions'
import { useHotkeys } from '@/composables/useHotkeys'

const ui       = useUiStore()
const sessions = useSessionsStore()

useHotkeys()

onMounted(() => {
  sessions.loadFromFile()
})
</script>
