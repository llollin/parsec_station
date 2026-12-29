import { defineStore } from 'pinia'
import { ref, computed, watch, toRaw } from 'vue'
import type { Session, SessionGroup } from '@/types'
import { t } from '@/i18n'

const MOCK_GROUPS: SessionGroup[] = [
  {
    id: 'favorites', name: 'Favorites', expanded: true,
    sessions: [
      { id: 's1', name: 'prod-web-01', type: 'ssh', host: '10.0.1.10',      port: 22,   username: 'ubuntu',   status: 'idle', isFavorite: true },
      { id: 's2', name: 'prod-db',     type: 'ssh', host: '10.0.1.20',      port: 22,   username: 'postgres', status: 'idle', isFavorite: true },
    ],
  },
  {
    id: 'homelab', name: 'Home Lab', expanded: true,
    sessions: [
      { id: 's3', name: 'pi-4',     type: 'ssh',  host: '192.168.1.10', port: 22,   username: 'pi',    status: 'idle' },
      { id: 's4', name: 'proxmox',  type: 'ssh',  host: '192.168.1.30', port: 22,   username: 'root',  status: 'idle' },
      { id: 's5', name: 'truenas',  type: 'ssh',  host: '192.168.1.20', port: 22,   username: 'admin', status: 'idle' },
      { id: 's6', name: 'nas-sftp', type: 'sftp', host: '192.168.1.20', port: 22,   username: 'admin', status: 'idle' },
    ],
  },
  {
    id: 'production', name: 'Production', expanded: false,
    sessions: [
      { id: 's7',  name: 'prod-web-02',  type: 'ssh',  host: '10.0.1.11', port: 22,   username: 'ubuntu', status: 'idle' },
      { id: 's8',  name: 'prod-cache',   type: 'ssh',  host: '10.0.1.40', port: 22,   username: 'redis',  status: 'idle' },
      { id: 's9',  name: 'prod-win-app', type: 'rdp',  host: '10.0.1.50', port: 3389, username: 'admin',  status: 'idle' },
      { id: 's10', name: 'prod-sftp',    type: 'sftp', host: '10.0.1.60', port: 22,   username: 'deploy', status: 'idle' },
    ],
  },
]

export const useSessionsStore = defineStore('sessions', () => {
  const groups      = ref<SessionGroup[]>(structuredClone(MOCK_GROUPS))
  const searchQuery = ref('')
  const isLoaded    = ref(false)

  function matchesQuery(s: Session, q: string): boolean {
    return s.name.toLowerCase().includes(q) ||
      s.host.toLowerCase().includes(q) ||
      s.type.includes(q) ||
      !!s.username?.toLowerCase().includes(q)
  }

  function filterGroup(g: SessionGroup, q: string): SessionGroup | null {
    const sessions = g.sessions.filter(s => matchesQuery(s, q))
    const children = (g.children ?? [])
      .map(c => filterGroup(c, q))
      .filter((c): c is SessionGroup => c !== null)
    if (sessions.length === 0 && children.length === 0) return null
    return { ...g, sessions, children, expanded: true }
  }

  const filteredGroups = computed(() => {
    const q = searchQuery.value.toLowerCase().trim()
    if (!q) return groups.value
    return groups.value
      .map(g => filterGroup(g, q))
      .filter((g): g is SessionGroup => g !== null)
  })

  function flattenSessions(list: SessionGroup[]): Session[] {
    return list.flatMap(g => [...g.sessions, ...flattenSessions(g.children ?? [])])
  }

  function flattenGroups(list: SessionGroup[]): SessionGroup[] {
    return list.flatMap(g => [g, ...flattenGroups(g.children ?? [])])
  }

  function findGroup(id: string, list: SessionGroup[] = groups.value): SessionGroup | undefined {
    for (const g of list) {
      if (g.id === id) return g
      const found = findGroup(id, g.children ?? [])
      if (found) return found
    }
    return undefined
  }

  function removeGroupFromList(id: string, list: SessionGroup[]): boolean {
    const idx = list.findIndex(g => g.id === id)
    if (idx !== -1) { list.splice(idx, 1); return true }
    for (const g of list) {
      if (g.children && removeGroupFromList(id, g.children)) return true
    }
    return false
  }

  const allSessions    = computed(() => flattenSessions(groups.value))
  const allGroups      = computed(() => flattenGroups(groups.value))
  const connectedCount = computed(() => allSessions.value.filter(s => s.status === 'connected').length)
  const totalCount     = computed(() => allSessions.value.length)

  // ── Persistence ────────────────────────────────────────────────────────

  async function loadFromFile() {
    if (!('__TAURI_INTERNALS__' in window)) return
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const saved = await invoke<SessionGroup[] | null>('sessions_load')
      if (saved && Array.isArray(saved)) {
        flattenGroups(saved).forEach(g => g.sessions.forEach(s => {
          s.status = 'idle'
          // Sessions kept in the Favorites folder count as starred
          if (g.id === 'favorites') s.isFavorite ??= true
        }))
        // Older versions changed `group` on edit without moving the session
        const all = flattenGroups(saved)
        for (const g of all) {
          for (let i = g.sessions.length - 1; i >= 0; i--) moveToOwnGroup(g, i, all)
        }
        groups.value = saved
      }
    } catch (e) {
      console.warn('Failed to load sessions:', e)
    } finally {
      isLoaded.value = true
    }
  }

  let saveTimer: ReturnType<typeof setTimeout> | null = null

  function snapshotGroup(g: SessionGroup): SessionGroup {
    return {
      ...g,
      sessions: g.sessions.map(s => ({ ...s, status: 'idle' as const })),
      children: (g.children ?? []).map(snapshotGroup),
    }
  }

  function scheduleSave() {
    if (!isLoaded.value || !('__TAURI_INTERNALS__' in window)) return
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(async () => {
      const snapshot = groups.value.map(snapshotGroup)
      const { invoke } = await import('@tauri-apps/api/core')
      invoke('sessions_save', { data: snapshot }).catch(console.warn)
    }, 500)
  }

  watch(groups, scheduleSave, { deep: true })

  // ── Mutations ──────────────────────────────────────────────────────────

  function toggleGroup(id: string) {
    const g = findGroup(id)
    if (g) g.expanded = !g.expanded
  }

  function toggleFavorite(sessionId: string) {
    const s = allSessions.value.find(s => s.id === sessionId)
    if (s) s.isFavorite = !s.isFavorite
  }

  function addSession(session: Omit<Session, 'id' | 'status'>) {
    let group = session.group ? findGroup(session.group) : undefined
    if (!group) {
      // Create group on the fly if it doesn't exist yet
      group = groups.value[0]
    }
    group.sessions.push({ ...session, id: `s${Date.now()}`, status: 'idle' })
  }

  function setSessionStatus(sessionId: string, status: Session['status']) {
    const s = allSessions.value.find(s => s.id === sessionId)
    if (s) s.status = status
  }

  function addGroup(name: string, parentId?: string): string {
    const id = `g${Date.now()}`
    const newGroup: SessionGroup = { id, name, expanded: true, sessions: [], children: [] }
    if (parentId) {
      const parent = findGroup(parentId)
      if (parent) {
        if (!parent.children) parent.children = []
        parent.children.push(newGroup)
        return id
      }
    }
    groups.value.push(newGroup)
    return id
  }

  function renameGroup(id: string, name: string) {
    const g = findGroup(id)
    if (g && name.trim()) g.name = name.trim()
  }

  function moveSessions(ids: string[], targetId: string, anchor?: string, after = false) {
    const target = findGroup(targetId)
    const selected = new Set(ids)
    if (!target || (anchor && (selected.has(anchor) || !target.sessions.some(s => s.id === anchor)))) return
    const items = allSessions.value.filter(s => selected.has(s.id))
    if (!items.length) return
    for (const g of allGroups.value) {
      if (g.sessions.some(s => selected.has(s.id))) g.sessions = g.sessions.filter(s => !selected.has(s.id))
    }
    for (const item of items) {
      item.group = target.id
      if (target.id === 'favorites') item.isFavorite = true
    }
    const index = anchor ? target.sessions.findIndex(s => s.id === anchor) + Number(after) : target.sessions.length
    target.sessions.splice(index, 0, ...items)
    target.expanded = true
  }

  function reorderGroup(id: string, anchor: string, after: boolean) {
    if (id === anchor || id === 'favorites' || anchor === 'favorites') return
    const siblings = [groups.value, ...allGroups.value.map(g => g.children ?? [])]
      .find(list => list.some(g => g.id === id) && list.some(g => g.id === anchor))
    if (!siblings) return
    const [item] = siblings.splice(siblings.findIndex(g => g.id === id), 1)
    siblings.splice(siblings.findIndex(g => g.id === anchor) + Number(after), 0, item)
  }

  function moveGroup(id: string, parentId?: string) {
    const group = findGroup(id)
    const parent = parentId ? findGroup(parentId) : undefined
    if (!group || id === 'favorites' || (parentId && !parent)) return
    if (parent && findGroup(parent.id, [group])) return
    const list = parent ? (parent.children ??= []) : groups.value
    if (list.includes(group)) return
    removeGroupFromList(id, groups.value)
    list.push(group)
    if (parent) parent.expanded = true
  }

  function removeGroup(id: string) {
    removeGroupFromList(id, groups.value)
  }

  function removeSession(sessionId: string) {
    for (const g of flattenGroups(groups.value)) {
      const idx = g.sessions.findIndex(s => s.id === sessionId)
      if (idx !== -1) { g.sessions.splice(idx, 1); break }
    }
  }

  /**
   * Copies a session right after the original, in the same folder. The copy is
   * never a favorite and has never been used — it's a new entry.
   */
  function duplicateSession(sessionId: string): Session | null {
    for (const g of flattenGroups(groups.value)) {
      const idx = g.sessions.findIndex(s => s.id === sessionId)
      if (idx === -1) continue
      const original = g.sessions[idx]
      const copy: Session = {
        ...structuredClone(toRaw(original)),
        id: `s${Date.now().toString(36)}d`,
        name: t('sessionItem.copyName', { name: original.name }),
        status: 'idle',
        isFavorite: false,
        lastConnected: undefined,
      }
      g.sessions.splice(idx + 1, 0, copy)
      return g.sessions[idx + 1] // the reactive proxy, not the raw object
    }
    return null
  }

  /**
   * The tree is what the sidebar shows, `session.group` is only a field, so
   * changing the folder means moving the session between `sessions` arrays.
   */
  function moveToOwnGroup(from: SessionGroup, idx: number, all: SessionGroup[]) {
    const s = from.sessions[idx]
    if (!s.group || s.group === from.id) return
    const target = all.find(g => g.id === s.group)
    if (!target) { s.group = from.id; return }
    from.sessions.splice(idx, 1)
    target.sessions.push(s)
  }

  function updateSession(sessionId: string, updates: Partial<Omit<Session, 'id' | 'status'>>) {
    const all = flattenGroups(groups.value)
    for (const g of all) {
      const idx = g.sessions.findIndex(s => s.id === sessionId)
      if (idx === -1) continue
      Object.assign(g.sessions[idx], updates)
      moveToOwnGroup(g, idx, all)
      return
    }
  }

  function sessionKey(s: Session): string {
    return [s.type, s.host.trim().toLowerCase(), s.port, s.username ?? ''].join('|')
  }

  /**
   * Merges imported groups into the tree. Folders with the same name at the same
   * level are merged; sessions that already exist (same type, host, port and
   * user) are skipped, so importing the same file twice adds nothing.
   */
  function importGroups(imported: SessionGroup[]): { added: number; duplicates: number; passwords: number } {
    const known = new Map(allSessions.value.map(s => [sessionKey(s), s.id]))
    // Taken before merging: reading allSessions mid-merge would cache it without
    // the sessions still being added to new folders
    const existingById = new Map(allSessions.value.map(s => [s.id, s]))
    // Imported id → id of the session it ended up as (itself, or an existing duplicate)
    const resolved = new Map<string, string>()
    const addedSessions: Session[] = []
    let added = 0
    let duplicates = 0
    let passwords = 0
    let seq = 0

    function mergeInto(target: SessionGroup[], incoming: SessionGroup) {
      let group = target.find(g => g.name === incoming.name)
      const created = !group
      if (!group) {
        const id = findGroup(incoming.id) ? `g${Date.now().toString(36)}i${seq++}` : incoming.id
        group = { id, name: incoming.name, icon: incoming.icon, color: incoming.color, expanded: incoming.expanded, sessions: [], children: [] }
        target.push(group)
      }
      for (const s of incoming.sessions) {
        const key = sessionKey(s)
        const existing = known.get(key)
        if (existing) {
          resolved.set(s.id, existing)
          duplicates++
          // The same server already here, but without its password (an earlier
          // MobaXterm import, a file without passwords): take the imported one
          const current = existingById.get(existing)
          if (current && !current.password && s.password) {
            current.password = s.password
            passwords++
          }
          continue
        }
        known.set(key, s.id)
        resolved.set(s.id, s.id)
        const session: Session = { ...s, group: group.id, status: 'idle' }
        group.sessions.push(session)
        addedSessions.push(session)
        added++
      }
      if (!group.children) group.children = []
      for (const child of incoming.children ?? []) mergeInto(group.children, child)

      if (created && !group.sessions.length && !group.children.length) {
        target.splice(target.indexOf(group), 1)
      }
    }

    for (const g of imported) mergeInto(groups.value, g)
    for (const s of addedSessions) {
      if (s.jumpSessionId) s.jumpSessionId = resolved.get(s.jumpSessionId)
    }
    return { added, duplicates, passwords }
  }

  function touchLastConnected(sessionId: string) {
    const s = allSessions.value.find(s => s.id === sessionId)
    if (s) s.lastConnected = new Date().toISOString()
  }

  return {
    groups, filteredGroups, searchQuery, isLoaded,
    connectedCount, totalCount, allSessions, allGroups,
    loadFromFile,
    toggleGroup, toggleFavorite, addSession, setSessionStatus, addGroup, renameGroup, removeGroup, removeSession, updateSession, touchLastConnected,
    importGroups, duplicateSession, moveGroup, moveSessions, reorderGroup,
  }
})
