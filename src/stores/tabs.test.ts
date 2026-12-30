import { beforeEach, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { useSessionsStore } from './sessions'
import { useSettingsStore } from './settings'
import { useTabsStore } from './tabs'
import { loadSessionFolders, rememberSessionFolder } from '@/utils/sessionFolders'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

it('keeps duplicates independent and reports the best remaining connection', () => {
  const session = useSessionsStore().allSessions[0]
  session.forwards = [{ kind: 'dynamic', bindPort: 1080 }]
  const tabs = useTabsStore()
  const original = tabs.open(session)
  original.password = 'temporary'
  tabs.setStatus(original.id, 'connected')
  session.host = 'edited.example'
  tabs.duplicate(original.id)
  const copy = tabs.activeTab!
  expect(copy.id).not.toBe(original.id)
  tabs.syncFromSession(copy.id)
  expect(copy.host).toBe(original.host)
  expect(copy.password).toBe('temporary')
  tabs.syncFromSession(copy.id)
  expect(copy.host).toBe('edited.example')
  copy.forwards![0].bindPort = 9999
  expect(original.forwards![0].bindPort).toBe(1080)
  tabs.setStatus(copy.id, 'error')
  expect(session.status).toBe('connected')
  tabs.close(original.id)
  expect(session.status).toBe('error')
  tabs.close(copy.id)
  expect(session.status).toBe('idle')
})

it('restores modes, order, active tab and separate folders without storing credentials', async () => {
  const tabs = useTabsStore()
  await tabs.restoreWorkspace()
  const session = useSessionsStore().allSessions[0]
  const files = tabs.open(session, 'sftp')
  files.password = 'private'
  rememberSessionFolder(files.id, 'remote', '/one')
  rememberSessionFolder(files.id, 'local', '/home')
  tabs.duplicate(files.id)
  const copy = tabs.activeTab!
  rememberSessionFolder(copy.id, 'remote', '/two')
  tabs.open(session)
  tabs.activate(copy.id)
  await nextTick()
  expect(localStorage.getItem('parsec.tabs.v1')).not.toContain('private')
  setActivePinia(createPinia())
  const restored = useTabsStore()
  await restored.restoreWorkspace()
  expect(restored.tabs.map(tab => tab.type)).toEqual(['sftp', 'sftp', 'ssh'])
  expect(restored.activeTab?.id).toBe(copy.id)
  expect(loadSessionFolders(restored.tabs[0].id).remote).toBe('/one')
  expect(loadSessionFolders(restored.tabs[1].id)).toEqual({ local: '/home', remote: '/two' })
  restored.close(copy.id)
  expect(loadSessionFolders(copy.id)).toEqual({})
  expect(loadSessionFolders(files.id).remote).toBe('/one')
})

it('skips missing or incompatible sessions and keeps a disconnected desktop idle', async () => {
  const desktop = useSessionsStore().allSessions.find(s => s.type === 'rdp')!
  const row = { id: 't' + crypto.randomUUID(), sessionId: desktop.id, type: 'rdp', idle: true }
  localStorage.setItem('parsec.tabs.v1', JSON.stringify([
    null, { ...row, sessionId: 'gone' }, { ...row, type: 'local' }, row, row,
  ]))
  const tabs = useTabsStore()
  await tabs.restoreWorkspace()
  expect(tabs.tabs).toHaveLength(1)
  expect(tabs.activeTab?.status).toBe('idle')
  useSettingsStore().settings.restoreTabs = false
  await nextTick()
  expect(localStorage.getItem('parsec.tabs.v1')).toBeNull()
})
