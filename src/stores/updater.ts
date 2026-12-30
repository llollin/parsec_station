import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Update } from '@tauri-apps/plugin-updater'
import { useSettingsStore } from '@/stores/settings'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'
import { documentDirty, documentSaving } from '@/composables/remoteDocument'
import { confirmDialog } from '@/utils/dialogs'
import { t } from '@/i18n'

const isTauri = '__TAURI_INTERNALS__' in window

const FIRST_CHECK_MS = 15_000
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

export type UpdateStatus = 'idle' | 'checking' | 'upToDate' | 'available' | 'downloading' | 'ready' | 'error'

/**
 * Application updates from GitHub Releases (latest.json, signed
 * installers). Like in Tentacle, nothing is downloaded on its own: a found
 * version shows a button in the title bar, the download starts on click, and
 * the installer runs after "Restart".
 */
export const useUpdaterStore = defineStore('updater', () => {
  const status   = ref<UpdateStatus>('idle')
  const version  = ref('')
  const notes    = ref('')
  /** Download progress 0–100; null while the size is unknown */
  const progress = ref<number | null>(null)
  const error    = ref('')

  let pending: Update | null = null

  /** manual — asked from Help/Settings: report "up to date" and errors too. */
  async function checkNow(manual = false) {
    const ui = useUiStore()
    if (!isTauri) {
      if (manual) ui.toast(t('updates.unavailable'), 'error')
      return
    }
    if (status.value === 'checking' || status.value === 'downloading' || status.value === 'ready') return
    status.value = 'checking'
    error.value = ''
    try {
      const { check } = await import('@tauri-apps/plugin-updater')
      const update = await check()
      if (update) {
        pending = update
        version.value = update.version
        notes.value = update.body ?? ''
        status.value = 'available'
        if (manual) ui.toast(t('updates.found', { version: update.version }), 'success')
      } else {
        status.value = 'upToDate'
        if (manual) ui.toast(t('updates.upToDate'), 'success')
      }
    } catch (e) {
      status.value = 'error'
      error.value = String(e)
      console.warn('[updater]', e)
      if (manual) ui.toast(t('updates.checkFailed', { error: error.value }), 'error')
    }
  }

  async function download() {
    if (!pending || status.value !== 'available') return
    status.value = 'downloading'
    progress.value = 0
    let total = 0
    let received = 0
    try {
      await pending.download((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? 0
          progress.value = total ? 0 : null
        } else if (event.event === 'Progress') {
          received += event.data.chunkLength
          if (total) progress.value = Math.min(100, Math.round(received * 100 / total))
        }
      })
      progress.value = null
      status.value = 'ready'
    } catch (e) {
      progress.value = null
      status.value = 'available'
      useUiStore().toast(t('updates.downloadFailed', { error: String(e) }), 'error')
    }
  }

  /** Runs the installer: open connections are dropped, so ask first. */
  async function install() {
    if (!pending || status.value !== 'ready') return
    if (documentDirty.value || documentSaving.value) {
      useUiStore().toast(t('editor.finishEditing'), 'error')
      return
    }
    const live = useTabsStore().tabs.filter(tab => tab.status === 'connected' || tab.status === 'connecting')
    if (live.length && !(await confirmDialog(t('updates.confirmRestart', live.length), { okLabel: t('updates.restart') }))) return
    try {
      await pending.install()
      // Windows quits by itself to run the installer; elsewhere start the new version
      const { relaunch } = await import('@tauri-apps/plugin-process')
      await relaunch()
    } catch (e) {
      useUiStore().toast(t('updates.installFailed', { error: String(e) }), 'error')
    }
  }

  /** Background checks — only in an installed build, and only while the setting is on. */
  function startAutoCheck() {
    if (!isTauri || import.meta.env.DEV) return
    const settings = useSettingsStore().settings
    const tick = () => { if (settings.checkUpdates) checkNow().catch(console.warn) }
    setTimeout(tick, FIRST_CHECK_MS)
    setInterval(tick, CHECK_EVERY_MS)
  }

  return { status, version, notes, progress, error, checkNow, download, install, startAutoCheck }
})
