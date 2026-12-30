import { expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { invoke } from '@tauri-apps/api/core'
import { useSessionsStore } from './sessions'
import { useSettingsStore } from './settings'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

it('opens a v0.2.0 profile and preserves nested sessions, linked macros and preferences across restart', async () => {
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
  vi.useFakeTimers()
  try {
    const { useMacrosStore } = await import('./macros')
    const session = { id: 'legacy', name: 'Lab', host: 'lab.invalid', username: 'test', type: 'ssh', port: 22, group: 'lab', status: 'idle' }
    const macro = { id: 'task', name: 'Status', text: 'uptime', sessionId: session.id, sendEnter: true }
    const prefs = { language: 'en', fontSize: 17, autoReconnect: false, colorScheme: 'light', keepaliveSecs: 54 }
    localStorage.setItem('parsec.settings', JSON.stringify(prefs))
    const files: Record<string, unknown> = {
      sessions: [{ id: 'root', name: 'Root', sessions: [], children: [{ id: 'lab', name: 'Lab', sessions: [session] }] }],
      macros: { version: 1, macros: [macro] },
    }
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      const key = cmd.startsWith('sessions_') ? 'sessions' : 'macros'
      if (cmd.endsWith('_load')) return structuredClone(files[key])
      files[key] = JSON.parse(JSON.stringify((args as {data: unknown}).data))
    })
    for (let i = 0; i < 2; i++) {
      setActivePinia(createPinia())
      const sessions = useSessionsStore(), macros = useMacrosStore()
      expect(await sessions.loadFromFile()).toBe(true)
      expect(await macros.load()).toBe(true)
      expect(sessions.allSessions).toEqual([session])
      expect(macros.macros).toEqual([macro])
      expect(useSettingsStore().settings).toMatchObject({ ...prefs, restoreTabs: true })
      await vi.advanceTimersByTimeAsync(600)
    }
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    localStorage.clear()
  }
})
