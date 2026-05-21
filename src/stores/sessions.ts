import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import type { Session, SessionGroup } from '@/types'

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

  const filteredGroups = computed(() => {
    const q = searchQuery.value.toLowerCase().trim()
    if (!q) return groups.value
    return groups.value
      .map(g => ({ ...g, sessions: g.sessions.filter(s =>
        s.name.toLowerCase().includes(q) ||
        s.host.toLowerCase().includes(q) ||
        s.type.includes(q) ||
        s.username?.toLowerCase().includes(q)
      )}))
      .filter(g => g.sessions.length > 0)
  })

  const allSessions    = computed(() => groups.value.flatMap(g => g.sessions))
  const connectedCount = computed(() => allSessions.value.filter(s => s.status === 'connected').length)
  const totalCount     = computed(() => allSessions.value.length)

  // ── Persistence ────────────────────────────────────────────────────────

  async function loadFromFile() {
    if (!window.parsec?.sessions) return
    try {
      const saved = await window.parsec.sessions.load()
      if (saved && Array.isArray(saved)) {
        // Reset all statuses — connections don't persist across app restarts
        saved.forEach(g => g.sessions.forEach(s => { s.status = 'idle' }))
        groups.value = saved
      }
    } catch (e) {
      console.warn('Failed to load sessions:', e)
    } finally {
      isLoaded.value = true
    }
  }

  let saveTimer: ReturnType<typeof setTimeout> | null = null

  function scheduleSave() {
    if (!isLoaded.value) return
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      // Strip transient status before saving
      const snapshot = groups.value.map(g => ({
        ...g,
        sessions: g.sessions.map(s => ({ ...s, status: 'idle' as const })),
      }))
      window.parsec?.sessions.save(snapshot).catch(console.warn)
    }, 500)
  }

  watch(groups, scheduleSave, { deep: true })

  // ── Mutations ──────────────────────────────────────────────────────────

  function toggleGroup(id: string) {
    const g = groups.value.find(g => g.id === id)
    if (g) g.expanded = !g.expanded
  }

  function toggleFavorite(sessionId: string) {
    const s = allSessions.value.find(s => s.id === sessionId)
    if (s) s.isFavorite = !s.isFavorite
  }

  function addSession(session: Omit<Session, 'id' | 'status'>) {
    let group = groups.value.find(g => g.id === session.group)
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

  function addGroup(name: string) {
    groups.value.push({
      id: `g${Date.now()}`,
      name,
      expanded: true,
      sessions: [],
    })
  }

  function removeSession(sessionId: string) {
    for (const g of groups.value) {
      const idx = g.sessions.findIndex(s => s.id === sessionId)
      if (idx !== -1) { g.sessions.splice(idx, 1); break }
    }
  }

  return {
    groups, filteredGroups, searchQuery, isLoaded,
    connectedCount, totalCount, allSessions,
    loadFromFile,
    toggleGroup, toggleFavorite, addSession, setSessionStatus, addGroup, removeSession,
  }
})
