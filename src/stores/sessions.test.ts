import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import type { Session, SessionGroup } from '@/types'
import { useSessionsStore } from './sessions'

const s = (id: string, over: Partial<Session> = {}): Session => ({
  id, name: id, type: 'ssh', host: `${id}.lan`, port: 22, username: 'root', status: 'idle', ...over,
})

describe('sessions store — importGroups', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('merges folders by name and skips sessions that already exist', () => {
    const store = useSessionsStore()
    const existing = store.allSessions[0]
    const imported: SessionGroup[] = [{
      id: 'x1', name: 'Home Lab', expanded: true, children: [],
      sessions: [
        s('dup', { host: existing.host, port: existing.port, username: existing.username, type: existing.type }),
        s('fresh'),
      ],
    }]
    const before = store.allSessions.length
    const groupsBefore = store.groups.length

    const result = store.importGroups(imported)

    expect(result).toEqual({ added: 1, duplicates: 1 })
    expect(store.allSessions).toHaveLength(before + 1)
    expect(store.groups).toHaveLength(groupsBefore) // merged into the existing "Home Lab"
    const homeLab = store.groups.find(g => g.name === 'Home Lab')!
    expect(homeLab.sessions.some(x => x.id === 'fresh')).toBe(true)
  })

  it('importing the same file twice adds nothing the second time', () => {
    const store = useSessionsStore()
    const file = (): SessionGroup[] => [{ id: 'n', name: 'New', expanded: true, children: [], sessions: [s('a'), s('b')] }]
    expect(store.importGroups(file()).added).toBe(2)
    expect(store.importGroups(file())).toEqual({ added: 0, duplicates: 2 })
    expect(store.groups.filter(g => g.name === 'New')).toHaveLength(1)
  })

  it('points jump hosts at the existing session when the jump host was a duplicate', () => {
    const store = useSessionsStore()
    const existing = store.allSessions[0]
    store.importGroups([{
      id: 'n', name: 'Imported', expanded: true, children: [],
      sessions: [
        s('jump-copy', { host: existing.host, port: existing.port, username: existing.username }),
        s('behind', { jumpSessionId: 'jump-copy' }),
      ],
    }])
    const behind = store.allSessions.find(x => x.id === 'behind')!
    expect(behind.jumpSessionId).toBe(existing.id)
  })

  it('does not leave empty new folders when everything was a duplicate', () => {
    const store = useSessionsStore()
    const existing = store.allSessions[0]
    const groupsBefore = store.groups.length
    store.importGroups([{
      id: 'n', name: 'Only Dupes', expanded: true, children: [],
      sessions: [s('d', { host: existing.host, port: existing.port, username: existing.username })],
    }])
    expect(store.groups).toHaveLength(groupsBefore)
  })
})
