<template>
  <AppShell />
  <NewSessionDialog v-if="ui.showNewSession" />
  <SettingsDialog v-if="ui.showSettings" />
  <HostKeyDialog />
  <Toasts />
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import AppShell from '@/components/layout/AppShell.vue'
import NewSessionDialog from '@/components/sessions/NewSessionDialog.vue'
import HostKeyDialog from '@/components/common/HostKeyDialog.vue'
import Toasts from '@/components/common/Toasts.vue'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'
import { useUiStore } from '@/stores/ui'
import { useSessionsStore } from '@/stores/sessions'
import { useHotkeys } from '@/composables/useHotkeys'
import { useMacrosStore } from '@/stores/macros'
import { useSettingsStore } from '@/stores/settings'

const ui       = useUiStore()
const sessions = useSessionsStore()
// Applies the saved interface language before anything else renders
useSettingsStore()

useHotkeys()

onMounted(async () => {
  if ('__TAURI_INTERNALS__' in window) {
    // After a webview reload the old tabs are gone — close their connections too
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('connections_reset').catch(console.warn)
  }
  sessions.loadFromFile()
  useMacrosStore().load()
})
</script>
