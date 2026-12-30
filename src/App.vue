<template>
  <AppShell />
  <NewSessionDialog v-if="ui.showNewSession" />
  <SettingsDialog v-if="ui.showSettings" />
  <KeysDialog v-if="ui.showKeys" />
  <HelpDialog v-if="ui.showHelp" />
  <WhatsNewDialog v-if="ui.showWhatsNew" />
  <MacroPreview v-if="pendingRun" />
  <RemoteDocument v-if="currentDocument" :target="currentDocument" />
  <HostKeyDialog />
  <Toasts />
</template>

<script setup lang="ts">
import { defineAsyncComponent, onMounted } from 'vue'
import { currentDocument, documentDirty, documentSaving } from '@/composables/remoteDocument'
import { startBackups, backupFailed, backupLoaded } from '@/composables/backups'
import AppShell from '@/components/layout/AppShell.vue'
import NewSessionDialog from '@/components/sessions/NewSessionDialog.vue'
import { pendingRun } from '@/composables/macroRunner'
import MacroPreview from '@/components/macros/MacroPreview.vue'
import HostKeyDialog from '@/components/common/HostKeyDialog.vue'
import Toasts from '@/components/common/Toasts.vue'
import KeysDialog from '@/components/keys/KeysDialog.vue'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'
import HelpDialog from '@/components/help/HelpDialog.vue'
import WhatsNewDialog from '@/components/help/WhatsNewDialog.vue'
import { useUiStore } from '@/stores/ui'
import { useSessionsStore } from '@/stores/sessions'
import { useHotkeys } from '@/composables/useHotkeys'
import { useMacrosStore } from '@/stores/macros'
import { useSettingsStore } from '@/stores/settings'
import { useTabsStore } from '@/stores/tabs'
import { useThemeStore } from '@/stores/theme'
import { useUpdaterStore } from '@/stores/updater'
import { APP_VERSION } from '@/appVersion'
import { confirmDialog } from '@/utils/dialogs'
import { t } from '@/i18n'

const RemoteDocument = defineAsyncComponent(() => import('@/components/sftp/RemoteDocument.vue'))
const ui       = useUiStore()
const sessions = useSessionsStore()
// Applies the saved interface language and color scheme before anything else renders
useSettingsStore()
useThemeStore()

const SEEN_VERSION_KEY = 'parsec.seenVersion'

/** "What's new" once after an update; a fresh install just remembers its version. */
function showWhatsNewOnce() {
  try {
    const seen = localStorage.getItem(SEEN_VERSION_KEY)
    localStorage.setItem(SEEN_VERSION_KEY, APP_VERSION)
    if (seen && seen !== APP_VERSION) ui.showWhatsNew = true
  } catch { /* storage unavailable — skip the notice */ }
}

useHotkeys()

/** Closing the window (title bar, Alt+F4, taskbar) drops every connection — ask first. */
async function guardClose() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const tabs = useTabsStore()
  await getCurrentWindow().onCloseRequested(async (event) => {
    if (documentSaving.value || (documentDirty.value && !await confirmDialog(t('editor.discard')))) {
      event.preventDefault()
      return
    }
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
  // Keep the previous workspace intact if session storage couldn't be read.
  const loaded = await sessions.loadFromFile()
  if (loaded) await useTabsStore().restoreWorkspace()
  const macrosLoaded = await useMacrosStore().load()
  if ('__TAURI_INTERNALS__' in window) {
    if (loaded && macrosLoaded) startBackups()
    else {
      backupFailed.value = true
      backupLoaded.value = true
    }
  }
  showWhatsNewOnce()
  useUpdaterStore().startAutoCheck()
})
</script>
