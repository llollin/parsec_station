<template>
  <AppShell />
  <NewSessionDialog v-if="ui.showNewSession" />
  <SettingsDialog v-if="ui.showSettings" />
  <KeysDialog v-if="ui.showKeys" />
  <HostKeyDialog />
  <Toasts />
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import AppShell from '@/components/layout/AppShell.vue'
import NewSessionDialog from '@/components/sessions/NewSessionDialog.vue'
import HostKeyDialog from '@/components/common/HostKeyDialog.vue'
import Toasts from '@/components/common/Toasts.vue'
import KeysDialog from '@/components/keys/KeysDialog.vue'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'
import { useUiStore } from '@/stores/ui'
import { useSessionsStore } from '@/stores/sessions'
import { useHotkeys } from '@/composables/useHotkeys'
import { useMacrosStore } from '@/stores/macros'
import { useSettingsStore } from '@/stores/settings'
import { useTabsStore } from '@/stores/tabs'
import { confirmDialog } from '@/utils/dialogs'
import { t } from '@/i18n'

const ui       = useUiStore()
const sessions = useSessionsStore()
// Applies the saved interface language before anything else renders
useSettingsStore()

useHotkeys()

/** Closing the window (title bar, Alt+F4, taskbar) drops every connection — ask first. */
async function guardClose() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const tabs = useTabsStore()
  await getCurrentWindow().onCloseRequested(async (event) => {
    const live = tabs.tabs.filter(tab => tab.status === 'connected' || tab.status === 'connecting')
    if (!live.length) return
    const names = live.map(tab => tab.title).join(', ')
    const ok = await confirmDialog(`${t('app.confirmClose', live.length)}\n${names}`, { okLabel: t('app.closeAnyway') })
    if (!ok) event.preventDefault()
  })
}

onMounted(async () => {
  if ('__TAURI_INTERNALS__' in window) {
    // After a webview reload the old tabs are gone — close their connections too
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('connections_reset').catch(console.warn)
    guardClose()
  }
  sessions.loadFromFile()
  useMacrosStore().load()
})
</script>
