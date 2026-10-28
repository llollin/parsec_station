import { describe, it, expect } from 'vitest'
import type { Session, SessionGroup } from '@/types'
import { arrangeSessions, sortSessions } from './sessionView'

const s = (name: string, over: Partial<Session> = {}): Session => ({
  id: name, name, type: 'ssh', host: `${name}.lan`, port: 22, status: 'idle', ...over,
})

const tree: SessionGroup[] = [
  { id: 'favorites', name: 'Favorites', expanded: true, sessions: [s('zeta')], children: [] },
  {
    id: 'g2', name: 'Alpha', expanded: true, sessions: [s('web-10'), s('web-2')],
    children: [{ id: 'g3', name: 'Nested', expanded: false, sessions: [s('ftp', { type: 'ftp' })], children: [] }],
  },
]

describe('sortSessions', () => {
  it('keeps manual order and sorts names naturally', () => {
    const list = [s('web-10'), s('web-2'), s('Alpha')]
    expect(sortSessions(list, 'manual').map(x => x.name)).toEqual(['web-10', 'web-2', 'Alpha'])
    expect(sortSessions(list, 'name').map(x => x.name)).toEqual(['Alpha', 'web-2', 'web-10'])
  })

  it('puts recently used first and never-used last', () => {
    const list = [s('old', { lastConnected: '2026-01-01T00:00:00Z' }), s('never'), s('new', { lastConnected: '2026-10-01T00:00:00Z' })]
    expect(sortSessions(list, 'recent').map(x => x.name)).toEqual(['new', 'old', 'never'])
  })

  it('does not reorder the input array', () => {
    const list = [s('b'), s('a')]
    sortSessions(list, 'name')
    expect(list.map(x => x.name)).toEqual(['b', 'a'])
  })
})

describe('favorites', () => {
  const withStar: SessionGroup[] = [
    { id: 'favorites', name: 'Favorites', expanded: true, sessions: [s('kept')], children: [] },
    {
      id: 'g', name: 'Work', expanded: true, sessions: [s('starred', { isFavorite: true }), s('plain')],
      children: [{ id: 'n', name: 'Deep', expanded: true, sessions: [s('deep-star', { isFavorite: true })], children: [] }],
    },
  ]

  it('shows starred sessions from any folder in Favorites and keeps them in place', () => {
    const { groups } = arrangeSessions(withStar, 'manual', 'folders', [])
    expect(groups[0].sessions.map(x => x.name)).toEqual(['kept', 'starred', 'deep-star'])
    expect(groups[1].sessions.map(x => x.name)).toEqual(['starred', 'plain'])
  })

  it('creates a Favorites group when there is none but something is starred', () => {
    const { groups } = arrangeSessions(withStar.slice(1), 'manual', 'folders', [])
    expect(groups[0].id).toBe('favorites')
    expect(groups[0].sessions.map(x => x.name)).toEqual(['starred', 'deep-star'])
  })

  it('leaves the tree alone when nothing is starred', () => {
    const plain: SessionGroup[] = [{ id: 'g', name: 'Work', expanded: true, sessions: [s('a')], children: [] }]
    expect(arrangeSessions(plain, 'manual', 'folders', []).groups.map(g => g.id)).toEqual(['g'])
  })
})

describe('arrangeSessions', () => {
  it('folders + name sort keeps Favorites on top and sorts inside folders', () => {
    const { groups, flat } = arrangeSessions(tree, 'name', 'folders', [])
    expect(flat).toBeNull()
    expect(groups.map(g => g.name)).toEqual(['Favorites', 'Alpha'])
    expect(groups[1].sessions.map(x => x.name)).toEqual(['web-2', 'web-10'])
  })

  it('groups by type into virtual groups that remember collapsing', () => {
    const { groups } = arrangeSessions(tree, 'manual', 'type', ['type:ftp'])
    expect(groups.map(g => [g.id, g.sessions.length, g.virtual, g.expanded]))
      .toEqual([['type:ssh', 3, true, true], ['type:ftp', 1, true, false]])
  })

  it('flattens without grouping', () => {
    const { flat } = arrangeSessions(tree, 'name', 'none', [])
    expect(flat!.map(x => x.name)).toEqual(['ftp', 'web-2', 'web-10', 'zeta'])
  })

  it('never mutates the stored tree', () => {
    const before = JSON.stringify(tree)
    arrangeSessions(tree, 'name', 'folders', [])
    expect(JSON.stringify(tree)).toBe(before)
  })
})
