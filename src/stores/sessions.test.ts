import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import type { Session, SessionGroup } from '@/types'
import { useSessionsStore } from './sessions'

const s = (id: string, over: Partial<Session> = {}): Session => ({
  id, name: id, type: 'ssh', host: `${id}.lan`, port: 22, username: 'root', status: 'idle', ...over,
})

describe('sessions store — duplicateSession', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('copies a session right after the original as an independent entry', () => {
    const store = useSessionsStore()
    const group = store.groups[0]
    const original = group.sessions[0]
    original.forwards = [{ kind: 'local', bindPort: 8080, destHost: 'db', destPort: 5432 }]
    original.lastConnected = '2026-10-01T00:00:00Z'

    const copy = store.duplicateSession(original.id)!

    expect(group.sessions[1]).toBe(copy)
    expect(copy.id).not.toBe(original.id)
    expect(copy.name).toBe(`${original.name} (copy)`)
    expect(copy.host).toBe(original.host)
    expect(copy.isFavorite).toBe(false)
    expect(copy.lastConnected).toBeUndefined()
    // Deep copy: editing the copy's forwards must not touch the original
    copy.forwards![0].bindPort = 9090
    expect(original.forwards![0].bindPort).toBe(8080)
  })

  it('returns null for an unknown session', () => {
    expect(useSessionsStore().duplicateSession('nope')).toBeNull()
  })
})

describe('sessions store — updateSession', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('moves the session when its folder changes', () => {
    const store = useSessionsStore()
    const from = store.groups[0]
    const to = store.allGroups.find(g => g.id !== from.id)!
    const session = from.sessions[0]

    store.updateSession(session.id, { group: to.id, name: 'renamed' })

    expect(from.sessions.some(x => x.id === session.id)).toBe(false)
    const moved = to.sessions.find(x => x.id === session.id)!
    expect(moved.name).toBe('renamed')
    expect(moved.group).toBe(to.id)
  })

  it('keeps the session in place when the target folder is gone', () => {
    const store = useSessionsStore()
    const from = store.groups[0]
    const session = from.sessions[0]

    store.updateSession(session.id, { group: 'missing' })

    expect(from.sessions[0].id).toBe(session.id)
    expect(from.sessions[0].group).toBe(from.id)
  })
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

    expect(result).toEqual({ added: 1, duplicates: 1, passwords: 0 })
    expect(store.allSessions).toHaveLength(before + 1)
    expect(store.groups).toHaveLength(groupsBefore) // merged into the existing "Home Lab"
    const homeLab = store.groups.find(g => g.name === 'Home Lab')!
    expect(homeLab.sessions.some(x => x.id === 'fresh')).toBe(true)
  })

  it('importing the same file twice adds nothing the second time', () => {
    const store = useSessionsStore()
    const file = (): SessionGroup[] => [{ id: 'n', name: 'New', expanded: true, children: [], sessions: [s('a'), s('b')] }]
    expect(store.importGroups(file()).added).toBe(2)
    expect(store.importGroups(file())).toEqual({ added: 0, duplicates: 2, passwords: 0 })
    expect(store.groups.filter(g => g.name === 'New')).toHaveLength(1)
  })

  it('gives an existing session without a password the imported one', () => {
    const store = useSessionsStore()
    const existing = store.allSessions[0]
    existing.password = undefined
    const dup = () => [{
      id: 'n', name: 'Imported', expanded: true, children: [],
      sessions: [s('copy', { host: existing.host, port: existing.port, username: existing.username, type: existing.type, password: 'pw' })],
    }]
    expect(store.importGroups(dup()).passwords).toBe(1)
    expect(existing.password).toBe('pw')
    // a password that is already there is never replaced
    expect(store.importGroups(dup()).passwords).toBe(0)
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

describe('moving folders', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('moves a whole subtree and restores it to the root', () => {
    const store = useSessionsStore()
    const child = store.addGroup('Nested', 'homelab')
    store.moveGroup('homelab', 'production')
    expect(store.groups.find(g => g.id === 'production')?.children?.[0].children?.[0].id).toBe(child)
    store.moveGroup('homelab')
    expect(store.groups.find(g => g.id === 'homelab')?.sessions.length).toBe(4)
  })

  it('rejects cycles and missing destinations', () => {
    const store = useSessionsStore()
    const child = store.addGroup('Nested', 'homelab')
    for (const id of ['homelab', child, 'missing']) store.moveGroup('homelab', id)
    expect(store.groups.find(g => g.id === 'homelab')?.children?.[0].id).toBe(child)
  })
})

describe('manual order and batch moves', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('moves a selection in tree order and keeps session ownership', () => {
    const store = useSessionsStore()
    store.moveSessions(['s4', 's3'], 'production', 's7', true)
    expect(store.groups[2].sessions.slice(0, 4).map(s => s.id)).toEqual(['s7', 's3', 's4', 's8'])
    expect(store.groups[2].sessions[1].group).toBe('production')
    expect(store.groups[1].sessions).toHaveLength(2)
    store.moveSessions(['s3'], 'production', 's7')
    expect(store.groups[2].sessions[0].id).toBe('s3')
  })

  it('orders sibling folders and protects favorites', () => {
    const store = useSessionsStore()
    store.reorderGroup('production', 'homelab', false)
    store.reorderGroup('homelab', 'favorites', false)
    expect(store.groups.map(g => g.id)).toEqual(['favorites', 'production', 'homelab'])
  })
})
