import { expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { useSessionsStore } from '@/stores/sessions'
import { useSettingsStore } from '@/stores/settings'

vi.mock('@/stores/theme', () => ({ useThemeStore: () => ({ customSchemes: [] }) }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

it('saves a consistent history, rejects invalid snapshots and rolls back failed restores', async () => {
  vi.useFakeTimers()
  const reload = vi.fn()
  vi.stubGlobal('window', { location: { reload }, addEventListener: vi.fn() })
  setActivePinia(createPinia())
  const { invoke } = await import('@tauri-apps/api/core')
  const { startBackups, restoreBackup, historyIds } = await import('./backups')
  const sessions = useSessionsStore()
  sessions.allSessions[0].status = 'connected'
  localStorage.setItem('parsec.tabs.v1', 'unrelated')
  const history: unknown[] = []
  let fail = false
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    const { data, id } = args as {data: unknown, id: number} ?? {}
    if (command === 'backup_save') return history.push(data)
    if (command === 'backups_list') return history.map((_, i) => i)
    if (command === 'backup_read') return history[id]
    if (command === 'sessions_save' && fail) {
      fail = false
      throw new Error('disk error')
    }
  })
  try {
    startBackups()
    await vi.advanceTimersByTimeAsync(0)
    expect(historyIds.value).toEqual([0])
    expect(JSON.stringify(history[0])).not.toMatch(/connected|unrelated/)
    useSettingsStore().settings.fontSize = 17
    await nextTick()
    await vi.advanceTimersByTimeAsync(1600)
    expect(history).toHaveLength(2)
    await expect(restoreBackup(99)).rejects.toThrow('Invalid configuration')
    expect(history).toHaveLength(2)
    fail = true
    await expect(restoreBackup(0)).rejects.toThrow('disk error')
    expect(JSON.parse(localStorage.getItem('parsec.settings')!).fontSize).toBe(17)
    expect(reload).not.toHaveBeenCalled()
    await restoreBackup(0)
    expect(history[history.length - 1]).toEqual(history[1])
    expect(localStorage.getItem('parsec.settings')).toBeNull()
    expect(localStorage.getItem('parsec.tabs.v1')).toBe('unrelated')
    expect(reload).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
