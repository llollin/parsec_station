import { invoke } from '@tauri-apps/api/core'
import { watch, type Ref } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { useTabsStore } from '@/stores/tabs'
import type { Tab } from '@/types'
import { backendError } from '@/utils/backendError'
import { isDeadSession } from '@/utils/deadSession'
import { hasJobs } from './transfers'
import { useReconnect } from './useReconnect'

export function useFileReconnect(tab: Tab, error: Ref<string>, connect: () => void) {
  const tabs = useTabsStore()
  const { settings } = useSettingsStore()
  const retry = useReconnect(connect)

  function checkConnection(err: unknown) {
    if (tab.status !== 'connected' || !isDeadSession(err)) return
    error.value = backendError(err)
    tabs.setStatus(tab.id, 'error')
    retry.schedule()
  }

  // Neither file protocol emits close events. Check the working directory
  // without changing it, serializing probes and ignoring stale replies.
  watch(() => [tab.status, settings.autoReconnect, settings.keepaliveSecs] as const,
    ([status, enabled, seconds], _, cleanup) => {
      if (status !== 'connected' || !enabled || !seconds || !('__TAURI_INTERNALS__' in window)) return
      let stopped = false
      const delay = Math.max(5, seconds) * 1000
      let timer = setTimeout(probe, delay)
      cleanup(() => { stopped = true; clearTimeout(timer) })
      async function probe() {
        if (!hasJobs(tab.id)) {
          try {
            await invoke(tab.type === 'ftp' ? 'ftp_home_dir' : 'sftp_home_dir', { tabId: tab.id })
          } catch (err) {
            if (!stopped) checkConnection(err)
          }
        }
        if (!stopped) timer = setTimeout(probe, delay)
      }
    }, { immediate: true })

  return { ...retry, checkConnection }
}
