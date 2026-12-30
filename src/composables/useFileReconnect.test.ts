import { afterEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'
import { useFileReconnect } from './useFileReconnect'

vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(), invoke: vi.fn(),
}))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it.each(['ftp', 'sftp'] as const)('checks idle %s connections without retrying folder errors', async type => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  const tabs = useTabsStore()
  const tab = tabs.open(useSessionsStore().allSessions[0], type)
  tabs.setStatus(tab.id, 'connected')
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
  const connect = vi.fn()
  const scope = effectScope()
  const retry = scope.run(() => useFileReconnect(tab, ref(''), connect))!
  retry.checkConnection('Permission denied')
  expect(tab.status).toBe('connected')
  vi.mocked(invoke).mockRejectedValueOnce('Connection lost')
  await vi.advanceTimersByTimeAsync(30000)
  expect(invoke).toHaveBeenCalledWith(type + '_home_dir', { tabId: tab.id })
  expect(tab.status).toBe('error')
  expect(retry.countdown.value.secondsLeft).toBe(2)
  await vi.advanceTimersByTimeAsync(2000)
  expect(connect).toHaveBeenCalledTimes(1)
  scope.stop()
})
