import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Session, SessionGroup } from '@/types'

export const useSessionsStore = defineStore('sessions', () => {
  const groups = ref<SessionGroup[]>([
    {
      id: 'favorites',
      name: 'Favorites',
      expanded: true,
      sessions: [
        { id: 's1', name: 'prod-web-01', type: 'ssh',  host: '10.0.1.10',      port: 22,   username: 'ubuntu',        status: 'connected',  isFavorite: true, lastConnected: new Date().toISOString() },
        { id: 's2', name: 'prod-db',     type: 'ssh',  host: '10.0.1.20',      port: 22,   username: 'postgres',      status: 'connected',  isFavorite: true, lastConnected: new Date().toISOString() },
        { id: 's3', name: 'k8s-master',  type: 'ssh',  host: '10.0.1.30',      port: 22,   username: 'k8s',           status: 'connected',  isFavorite: true, lastConnected: new Date().toISOString() },
      ],
    },
    {
      id: 'production',
      name: 'Production',
      expanded: true,
      sessions: [
        { id: 's4',  name: 'prod-web-02',  type: 'ssh',  host: '10.0.1.11',  port: 22,   username: 'ubuntu',      status: 'idle' },
        { id: 's5',  name: 'prod-web-03',  type: 'ssh',  host: '10.0.1.12',  port: 22,   username: 'ubuntu',      status: 'idle' },
        { id: 's6',  name: 'prod-cache',   type: 'ssh',  host: '10.0.1.40',  port: 22,   username: 'redis',       status: 'idle' },
        { id: 's7',  name: 'prod-win-app', type: 'rdp',  host: '10.0.1.50',  port: 3389, username: 'admin',       status: 'idle' },
        { id: 's8',  name: 'prod-win-mgmt',type: 'rdp',  host: '10.0.1.51',  port: 3389, username: 'admin',       status: 'idle' },
        { id: 's9',  name: 'prod-sftp',    type: 'sftp', host: '10.0.1.60',  port: 22,   username: 'deploy',      status: 'idle' },
      ],
    },
    {
      id: 'staging',
      name: 'Staging',
      expanded: false,
      sessions: [
        { id: 's10', name: 'stg-web',     type: 'ssh',  host: '10.0.2.10',  port: 22,   username: 'ubuntu',   status: 'idle' },
        { id: 's11', name: 'stg-db',      type: 'ssh',  host: '10.0.2.20',  port: 22,   username: 'postgres', status: 'idle' },
        { id: 's12', name: 'stg-sftp',    type: 'sftp', host: '10.0.2.30',  port: 22,   username: 'deploy',   status: 'idle' },
      ],
    },
    {
      id: 'homelab',
      name: 'Home Lab',
      expanded: true,
      sessions: [
        { id: 's13', name: 'pi-4',          type: 'ssh',  host: '192.168.1.10', port: 22,   username: 'pi',      status: 'connected' },
        { id: 's14', name: 'proxmox',        type: 'ssh',  host: '192.168.1.30', port: 22,   username: 'root',    status: 'connected' },
        { id: 's15', name: 'truenas',        type: 'ssh',  host: '192.168.1.20', port: 22,   username: 'admin',   status: 'idle' },
        { id: 's16', name: 'nas-sftp',       type: 'sftp', host: '192.168.1.20', port: 22,   username: 'admin',   status: 'idle' },
        { id: 's17', name: 'desktop-vnc',    type: 'vnc',  host: '192.168.1.50', port: 5900,                      status: 'idle' },
        { id: 's18', name: 'router',         type: 'ssh',  host: '192.168.1.1',  port: 22,   username: 'admin',   status: 'error' },
      ],
    },
  ])

  const searchQuery = ref('')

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

  const allSessions = computed(() => groups.value.flatMap(g => g.sessions))
  const connectedCount = computed(() => allSessions.value.filter(s => s.status === 'connected').length)
  const totalCount = computed(() => allSessions.value.length)

  function toggleGroup(id: string) {
    const g = groups.value.find(g => g.id === id)
    if (g) g.expanded = !g.expanded
  }

  function toggleFavorite(sessionId: string) {
    const s = allSessions.value.find(s => s.id === sessionId)
    if (s) s.isFavorite = !s.isFavorite
  }

  function addSession(session: Omit<Session, 'id' | 'status'>) {
    const group = groups.value.find(g => g.id === session.group) ?? groups.value[0]
    group.sessions.push({ ...session, id: `s${Date.now()}`, status: 'idle' })
  }

  return {
    groups, filteredGroups, searchQuery,
    connectedCount, totalCount,
    toggleGroup, toggleFavorite, addSession,
  }
})
