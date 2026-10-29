import type { Session, SessionGroup, SessionType } from '@/types'
import { SESSION_LABELS } from '@/types'
import { t } from '@/i18n'

export type SessionSort    = 'manual' | 'name' | 'recent' | 'host'
export type SessionGroupBy = 'folders' | 'type' | 'none'

export type SessionViewLabelKey = `sessionView.${'sortManual' | 'sortName' | 'sortRecent' | 'sortHost' | 'groupFolders' | 'groupType' | 'groupNone'}`

export const SORT_OPTIONS: { value: SessionSort; labelKey: SessionViewLabelKey }[] = [
  { value: 'manual', labelKey: 'sessionView.sortManual' },
  { value: 'name',   labelKey: 'sessionView.sortName' },
  { value: 'recent', labelKey: 'sessionView.sortRecent' },
  { value: 'host',   labelKey: 'sessionView.sortHost' },
]

export const GROUP_OPTIONS: { value: SessionGroupBy; labelKey: SessionViewLabelKey }[] = [
  { value: 'folders', labelKey: 'sessionView.groupFolders' },
  { value: 'type',    labelKey: 'sessionView.groupType' },
  { value: 'none',    labelKey: 'sessionView.groupNone' },
]

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function sortSessions(list: Session[], mode: SessionSort): Session[] {
  if (mode === 'manual') return list
  const sorted = [...list]
  if (mode === 'name') sorted.sort((a, b) => collator.compare(a.name, b.name))
  if (mode === 'host') sorted.sort((a, b) => collator.compare(a.host, b.host) || a.port - b.port)
  if (mode === 'recent') {
    // Never-used sessions go last, alphabetically
    sorted.sort((a, b) =>
      (b.lastConnected ?? '').localeCompare(a.lastConnected ?? '') || collator.compare(a.name, b.name))
  }
  return sorted
}

function sortFolders(groups: SessionGroup[], mode: SessionSort): SessionGroup[] {
  const mapped = groups.map(g => ({
    ...g,
    sessions: sortSessions(g.sessions, mode),
    children: sortFolders(g.children ?? [], mode),
  }))
  if (mode !== 'name') return mapped
  // Favorites stays on top
  return mapped.sort((a, b) =>
    Number(b.id === 'favorites') - Number(a.id === 'favorites') || collator.compare(a.name, b.name))
}

function flatten(groups: SessionGroup[]): Session[] {
  return groups.flatMap(g => [...g.sessions, ...flatten(g.children ?? [])])
}

export const FAVORITES_ID = 'favorites'

/** The built-in Favorites folder follows the interface language until the user renames it */
export function groupDisplayName(g: Pick<SessionGroup, 'id' | 'name'>): string {
  return g.id === FAVORITES_ID && g.name === 'Favorites' ? t('sessionView.favorites') : g.name
}

/**
 * The Favorites folder shows what is stored in it plus every starred session
 * from other folders (as a shortcut — the session stays where it is). Without a
 * Favorites folder (e.g. after an import) one is shown when anything is starred.
 */
function withFavorites(groups: SessionGroup[], collapsedVirtual: string[]): SessionGroup[] {
  const fav = groups.find(g => g.id === FAVORITES_ID)
  const stored = new Set(fav?.sessions.map(s => s.id) ?? [])
  const starred = flatten(groups.filter(g => g.id !== FAVORITES_ID)).filter(s => s.isFavorite && !stored.has(s.id))
  if (!starred.length) return groups
  if (!fav) {
    // Not in the store, so read-only like the other virtual groups
    return [{ id: FAVORITES_ID, name: t('sessionView.favorites'), expanded: !collapsedVirtual.includes(FAVORITES_ID), sessions: starred, children: [], virtual: true }, ...groups]
  }
  return groups.map(g => (g === fav ? { ...g, sessions: [...g.sessions, ...starred] } : g))
}

/**
 * Shapes the (already search-filtered) session tree for display. The stored
 * tree is never changed: "type" grouping builds virtual read-only groups.
 */
export function arrangeSessions(
  groups: SessionGroup[],
  sort: SessionSort,
  groupBy: SessionGroupBy,
  collapsedVirtual: string[],
): { groups: SessionGroup[]; flat: Session[] | null } {
  if (groupBy === 'none') return { groups: [], flat: sortSessions(flatten(groups), sort) }
  if (groupBy === 'folders') return { groups: sortFolders(withFavorites(groups, collapsedVirtual), sort), flat: null }

  const byType = new Map<SessionType, Session[]>()
  for (const s of flatten(groups)) {
    if (!byType.has(s.type)) byType.set(s.type, [])
    byType.get(s.type)!.push(s)
  }
  const virtual = (Object.keys(SESSION_LABELS) as SessionType[])
    .filter(t => byType.has(t))
    .map((t): SessionGroup => ({
      id: `type:${t}`,
      name: SESSION_LABELS[t],
      expanded: !collapsedVirtual.includes(`type:${t}`),
      sessions: sortSessions(byType.get(t)!, sort),
      children: [],
      virtual: true,
    }))
  return { groups: virtual, flat: null }
}
