<template>
  <div class="welcome">

    <!-- ── Hero ─────────────────────────────────────────────────────────── -->
    <div class="welcome__hero">
      <div class="welcome__logo-wrap">
        <svg class="welcome__logo" viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="22" stroke="#388bfd" stroke-width="2"/>
          <path d="M12 24 L24 12 L36 24 L24 36 Z" fill="#388bfd" fill-opacity=".35"/>
          <circle cx="24" cy="24" r="7" fill="#388bfd"/>
          <path d="M24 2 L24 12 M24 36 L24 46 M2 24 L12 24 M36 24 L46 24"
            stroke="#388bfd" stroke-width="2" stroke-opacity=".4" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="welcome__hero-text">
        <h1 class="welcome__title">Parsec</h1>
        <p class="welcome__subtitle">Remote Connection Manager</p>
      </div>
    </div>

    <!-- ── Stats ─────────────────────────────────────────────────────────── -->
    <div class="welcome__stats">
      <div class="welcome__stat welcome__stat--blue">
        <div class="welcome__stat-icon">
          <TerminalIcon :size="15" />
        </div>
        <div class="welcome__stat-body">
          <span class="welcome__stat-value">{{ sessions.totalCount }}</span>
          <span class="welcome__stat-label">Sessions</span>
        </div>
      </div>
      <div class="welcome__stat welcome__stat--green">
        <div class="welcome__stat-icon">
          <ActivityIcon :size="15" />
        </div>
        <div class="welcome__stat-body">
          <span class="welcome__stat-value">{{ sessions.connectedCount }}</span>
          <span class="welcome__stat-label">Connected</span>
        </div>
      </div>
      <div class="welcome__stat welcome__stat--teal">
        <div class="welcome__stat-icon">
          <FolderIcon :size="15" />
        </div>
        <div class="welcome__stat-body">
          <span class="welcome__stat-value">{{ sessions.groups.length }}</span>
          <span class="welcome__stat-label">Groups</span>
        </div>
      </div>
      <div class="welcome__stat welcome__stat--purple">
        <div class="welcome__stat-icon">
          <LayoutIcon :size="15" />
        </div>
        <div class="welcome__stat-body">
          <span class="welcome__stat-value">{{ tabs.tabs.length }}</span>
          <span class="welcome__stat-label">Open Tabs</span>
        </div>
      </div>
    </div>

    <!-- ── Active Connections ─────────────────────────────────────────────── -->
    <div v-if="tabs.tabs.length > 0" class="welcome__section">
      <h2 class="welcome__section-title">
        <span class="section-title__dot section-title__dot--live" />
        Active Connections
      </h2>
      <div class="conn-list">
        <div
          v-for="tab in tabs.tabs"
          :key="tab.id"
          class="conn-item"
          :class="{ 'conn-item--active': tab.isActive }"
        >
          <span class="conn-item__dot" :class="`dot--${tab.status}`" />
          <div class="conn-item__icon" :class="`type-icon--${tab.type}`">
            <component :is="typeIcon(tab.type)" :size="13" />
          </div>
          <div class="conn-item__info">
            <span class="conn-item__name truncate">{{ tab.title }}</span>
            <span class="conn-item__host truncate mono">
              {{ tab.username ? tab.username + '@' : '' }}{{ tab.host }}:{{ tab.port }}
            </span>
          </div>
          <span class="conn-item__badge" :class="`type--${tab.type}`">
            {{ SESSION_LABELS[tab.type] }}
          </span>
          <button class="conn-item__focus" @click="focusTab(tab.id)" :title="tab.isActive ? 'Active' : 'Focus tab'">
            <component :is="tab.isActive ? CheckIcon : ArrowRightIcon" :size="12" />
          </button>
        </div>
      </div>
    </div>

    <!-- ── Quick Connect ──────────────────────────────────────────────────── -->
    <div class="welcome__section">
      <h2 class="welcome__section-title">
        <ZapIcon :size="14" />
        Quick Connect
      </h2>
      <div class="welcome__card welcome__card--featured">
        <div class="qc-form">
          <div class="qc-type-group">
            <button
              v-for="t in qcTypes"
              :key="t.type"
              class="qc-type-btn"
              :class="{ 'qc-type-btn--active': qcType === t.type, [`qc-type-btn--${t.type}`]: true }"
              @click="qcType = t.type; qcPort = SESSION_DEFAULTS[t.type]"
            >{{ t.label }}</button>
          </div>
          <div class="qc-row">
            <div class="qc-field qc-field--host">
              <label class="qc-label">Host / IP</label>
              <input v-model="qcHost" class="qc-input" placeholder="192.168.1.1 or hostname" @keydown.enter="doQuickConnect" />
            </div>
            <div class="qc-field qc-field--port">
              <label class="qc-label">Port</label>
              <input v-model.number="qcPort" class="qc-input" type="number" />
            </div>
          </div>
          <div class="qc-row">
            <div class="qc-field qc-field--user">
              <label class="qc-label">Username</label>
              <input v-model="qcUser" class="qc-input" placeholder="root" />
            </div>
            <div class="qc-field qc-field--pass">
              <label class="qc-label">Password</label>
              <input v-model="qcPassword" class="qc-input" type="password" placeholder="leave empty to enter later" @keydown.enter="doQuickConnect" />
            </div>
          </div>
          <div class="qc-actions">
            <label class="qc-save-label">
              <input type="checkbox" v-model="qcSave" class="qc-save-check" />
              Save session
            </label>
            <button class="qc-connect-btn" :disabled="!qcHost" @click="doQuickConnect">
              <PlayIcon :size="13" />
              Connect
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- ── Recent Sessions ────────────────────────────────────────────────── -->
    <div class="welcome__section">
      <h2 class="welcome__section-title">
        <ClockIcon :size="14" />
        Recent Sessions
      </h2>

      <div v-if="recentSessions.length > 0" class="welcome__grid">
        <div
          v-for="s in recentSessions"
          :key="s.id"
          class="wsc"
          :class="{ 'wsc--connected': s.status === 'connected' }"
          @click="tabs.open(s)"
        >
          <div class="wsc__top">
            <div class="wsc__type-icon" :class="`type-icon--${s.type}`">
              <component :is="typeIcon(s.type)" :size="15" />
            </div>
            <div class="wsc__badges">
              <span v-if="s.isFavorite" class="wsc__fav"><StarIcon :size="10" fill="currentColor" /></span>
              <span class="wsc__status-dot" :class="`dot--${s.status}`" />
            </div>
          </div>
          <div class="wsc__name truncate">{{ s.name }}</div>
          <div class="wsc__host truncate mono">{{ s.username ? s.username + '@' : '' }}{{ s.host }}</div>
          <div class="wsc__footer">
            <span class="wsc__type-badge" :class="`type--${s.type}`">{{ SESSION_LABELS[s.type] }}</span>
            <span v-if="s.lastConnected" class="wsc__time">{{ timeAgo(s.lastConnected) }}</span>
            <span v-else-if="sessionGroupName(s.id)" class="wsc__group truncate">{{ sessionGroupName(s.id) }}</span>
          </div>
        </div>
      </div>

      <div v-else class="welcome__empty">
        <ServerIcon :size="28" />
        <p>No sessions yet.<br />Create one to get started.</p>
        <button class="welcome__empty-btn" @click="ui.showNewSession = true">
          <PlusIcon :size="13" />
          New Session
        </button>
      </div>
    </div>

    <!-- ── Keyboard Shortcuts ─────────────────────────────────────────────── -->
    <div class="welcome__section">
      <button class="welcome__section-title welcome__section-toggle" @click="shortcutsOpen = !shortcutsOpen">
        <KeyboardIcon :size="14" />
        Keyboard Shortcuts
        <component :is="shortcutsOpen ? ChevronUpIcon : ChevronDownIcon" :size="13" class="toggle-chevron" />
      </button>
      <div v-if="shortcutsOpen" class="welcome__shortcuts">
        <div v-for="sc in shortcuts" :key="sc.label" class="shortcut">
          <div class="shortcut__keys">
            <kbd v-for="k in sc.keys" :key="k">{{ k }}</kbd>
          </div>
          <span class="shortcut__label">{{ sc.label }}</span>
        </div>
      </div>
    </div>

  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import {
  ZapIcon, PlayIcon, ClockIcon, KeyboardIcon,
  TerminalIcon, MonitorIcon, FolderOpenIcon, RadioIcon, GlobeIcon,
  ActivityIcon, FolderIcon, LayoutIcon, ArrowRightIcon, CheckIcon,
  StarIcon, ServerIcon, PlusIcon, ChevronUpIcon, ChevronDownIcon,
} from 'lucide-vue-next'
import type { SessionType } from '@/types'
import { SESSION_LABELS, SESSION_DEFAULTS } from '@/types'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'

const sessions = useSessionsStore()
const tabs     = useTabsStore()
const ui       = useUiStore()

// ── Quick Connect ──────────────────────────────────────────────────────
const qcType     = ref<SessionType>('ssh')
const qcHost     = ref('')
const qcPort     = ref(22)
const qcUser     = ref('')
const qcPassword = ref('')
const qcSave     = ref(false)

const qcTypes = [
  { type: 'ssh'    as SessionType, label: 'SSH'    },
  { type: 'rdp'    as SessionType, label: 'RDP'    },
  { type: 'vnc'    as SessionType, label: 'VNC'    },
  { type: 'sftp'   as SessionType, label: 'SFTP'   },
  { type: 'ftp'    as SessionType, label: 'FTP'    },
  { type: 'telnet' as SessionType, label: 'Telnet' },
  { type: 'serial' as SessionType, label: 'Serial' },
]

function doQuickConnect() {
  if (!qcHost.value) return
  if (qcSave.value) {
    sessions.addSession({
      name:     qcHost.value,
      type:     qcType.value,
      host:     qcHost.value,
      port:     qcPort.value || SESSION_DEFAULTS[qcType.value],
      username: qcUser.value     || undefined,
      password: qcPassword.value || undefined,
      authMode: qcPassword.value ? 'password' : undefined,
      group:    sessions.groups[0]?.id,
    })
  }
  tabs.openQuick({
    name:     qcHost.value,
    type:     qcType.value,
    host:     qcHost.value,
    port:     qcPort.value || SESSION_DEFAULTS[qcType.value],
    username: qcUser.value     || undefined,
    password: qcPassword.value || undefined,
    authMode: qcPassword.value ? 'password' : undefined,
  })
}

// ── Active connections ─────────────────────────────────────────────────
function focusTab(tabId: string) {
  tabs.activate(tabId)
}

// ── Recent sessions ────────────────────────────────────────────────────
const sessionGroupMap = computed(() => {
  const map = new Map<string, string>()
  for (const group of sessions.groups) {
    for (const s of group.sessions) map.set(s.id, group.name)
  }
  return map
})

function sessionGroupName(id: string) {
  return sessionGroupMap.value.get(id) ?? ''
}

const recentSessions = computed(() =>
  sessions.allSessions
    .slice()
    .sort((a, b) => {
      if (a.lastConnected && b.lastConnected) return b.lastConnected.localeCompare(a.lastConnected)
      if (a.lastConnected) return -1
      if (b.lastConnected) return 1
      if (a.isFavorite && !b.isFavorite) return -1
      if (!a.isFavorite && b.isFavorite) return 1
      return a.name.localeCompare(b.name)
    })
    .slice(0, 8)
)

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const h = Math.floor(mins / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  return d === 1 ? 'yesterday' : `${d}d ago`
}

// ── Helpers ────────────────────────────────────────────────────────────
function typeIcon(type: SessionType) {
  const map: Record<string, any> = {
    ssh: TerminalIcon, rdp: MonitorIcon, vnc: MonitorIcon,
    sftp: FolderOpenIcon, ftp: GlobeIcon, telnet: RadioIcon, serial: RadioIcon,
  }
  return map[type] ?? TerminalIcon
}

// ── Shortcuts ──────────────────────────────────────────────────────────
const shortcutsOpen = ref(false)

const shortcuts = [
  { keys: ['Ctrl', 'T'],          label: 'New session tab'   },
  { keys: ['Ctrl', 'W'],          label: 'Close active tab'  },
  { keys: ['Ctrl', 'Tab'],        label: 'Next tab'          },
  { keys: ['Ctrl', '\\'],         label: 'Split terminal'    },
  { keys: ['Ctrl', 'Shift', 'F'], label: 'Find in terminal'  },
  { keys: ['Ctrl', 'K'],          label: 'Quick connect'     },
  { keys: ['F11'],                label: 'Fullscreen'        },
  { keys: ['Ctrl', 'B'],          label: 'Toggle sidebar'    },
]
</script>

<style scoped>
.welcome {
  height: 100%;
  overflow-y: auto;
  padding: 28px 36px 40px;
  display: flex;
  flex-direction: column;
  gap: 24px;
  animation: fade-in var(--ease-slow);
}

/* ── Hero ───────────────────────────────────────────────────────────── */
.welcome__hero {
  display: flex;
  align-items: center;
  gap: 16px;
}

.welcome__logo-wrap {
  width: 52px;
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 0 28px rgba(56,139,253,.12);
  flex-shrink: 0;
}
.welcome__logo { width: 32px; height: 32px; }

.welcome__hero-text { display: flex; flex-direction: column; gap: 1px; }

.welcome__title {
  font-size: 22px;
  font-weight: 700;
  color: var(--text-primary);
  letter-spacing: -.025em;
}

.welcome__subtitle {
  font-size: 12px;
  color: var(--text-muted);
}

/* ── Stats ──────────────────────────────────────────────────────────── */
.welcome__stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}

.welcome__stat {
  background: var(--bg-sidebar);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-md);
  padding: 14px 14px 12px;
  display: flex;
  align-items: center;
  gap: 12px;
  border-left-width: 3px;
}

.welcome__stat--blue   { border-left-color: var(--accent-blue); }
.welcome__stat--green  { border-left-color: var(--status-connected); }
.welcome__stat--teal   { border-left-color: var(--type-sftp-text, #3fb950); }
.welcome__stat--purple { border-left-color: #a371f7; }

.welcome__stat-icon {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  flex-shrink: 0;
}
.welcome__stat--blue   .welcome__stat-icon { background: var(--bg-active);  color: var(--accent-blue);        }
.welcome__stat--green  .welcome__stat-icon { background: rgba(63,185,80,.1); color: var(--status-connected);  }
.welcome__stat--teal   .welcome__stat-icon { background: rgba(56,189,163,.1); color: var(--type-sftp-text, #3fb950); }
.welcome__stat--purple .welcome__stat-icon { background: rgba(163,113,247,.1); color: #a371f7;                }

.welcome__stat-body { display: flex; flex-direction: column; gap: 1px; }

.welcome__stat-value {
  font-size: 22px;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1;
}

.welcome__stat-label {
  font-size: 11px;
  color: var(--text-muted);
  font-weight: 500;
}

/* ── Sections ───────────────────────────────────────────────────────── */
.welcome__section { display: flex; flex-direction: column; gap: 10px; }

.welcome__section-title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
  letter-spacing: .07em;
  text-transform: uppercase;
}

.welcome__section-toggle {
  background: none;
  width: 100%;
  text-align: left;
  padding: 2px 0;
  border-radius: var(--r-xs);
  transition: color var(--ease-fast);
}
.welcome__section-toggle:hover { color: var(--text-primary); }

.toggle-chevron { margin-left: auto; color: var(--text-muted); }

/* Live dot */
.section-title__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.section-title__dot--live {
  background: var(--status-connected);
  box-shadow: 0 0 6px var(--status-connected);
  animation: pulse-dot 2s infinite;
}

/* ── Active Connections ─────────────────────────────────────────────── */
.conn-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.conn-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 10px;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-sm);
  transition: border-color var(--ease-fast), background var(--ease-fast);
}
.conn-item:hover { background: var(--bg-hover); border-color: var(--border-default); }
.conn-item--active { border-color: var(--accent-blue-dim); background: var(--bg-active); }

.conn-item__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.conn-item__icon {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  flex-shrink: 0;
}

.conn-item__info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.conn-item__name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
}

.conn-item__host {
  font-size: 10px;
  color: var(--text-muted);
}

.conn-item__badge {
  font-size: 9px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  letter-spacing: .04em;
  flex-shrink: 0;
}

.conn-item__focus {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  flex-shrink: 0;
  transition: background var(--ease-fast), color var(--ease-fast);
}
.conn-item__focus:hover { background: var(--bg-elevated); color: var(--accent-blue); }

/* ── Quick Connect ──────────────────────────────────────────────────── */
.welcome__card {
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  padding: 16px 18px;
}

.welcome__card--featured {
  border-color: var(--accent-blue-dim);
  background: linear-gradient(135deg, var(--bg-sidebar) 0%, #1a2540 100%);
}

.qc-form { display: flex; flex-direction: column; gap: 10px; }

.qc-type-group { display: flex; gap: 4px; flex-wrap: wrap; }

.qc-type-btn {
  height: 26px;
  padding: 0 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-default);
  background: var(--bg-elevated);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .05em;
  color: var(--text-secondary);
  transition: all var(--ease-fast);
}
.qc-type-btn:hover { border-color: var(--border-emphasis); color: var(--text-primary); }
.qc-type-btn--ssh.qc-type-btn--active    { border-color: var(--type-ssh-text);  color: var(--type-ssh-text);  background: var(--type-ssh-bg);  }
.qc-type-btn--rdp.qc-type-btn--active    { border-color: var(--type-rdp-text);  color: var(--type-rdp-text);  background: var(--type-rdp-bg);  }
.qc-type-btn--vnc.qc-type-btn--active    { border-color: var(--type-vnc-text);  color: var(--type-vnc-text);  background: var(--type-vnc-bg);  }
.qc-type-btn--sftp.qc-type-btn--active   { border-color: var(--type-sftp-text); color: var(--type-sftp-text); background: var(--type-sftp-bg); }
.qc-type-btn--ftp.qc-type-btn--active    { border-color: var(--type-ftp-text);  color: var(--type-ftp-text);  background: var(--type-ftp-bg);  }
.qc-type-btn--telnet.qc-type-btn--active { border-color: var(--type-tel-text);  color: var(--type-tel-text);  background: var(--type-tel-bg);  }
.qc-type-btn--serial.qc-type-btn--active { border-color: var(--type-ser-text);  color: var(--type-ser-text);  background: var(--type-ser-bg);  }

.qc-row { display: flex; gap: 8px; }

.qc-field { display: flex; flex-direction: column; gap: 4px; }
.qc-field--host { flex: 3; }
.qc-field--port { flex: 1; }
.qc-field--user { flex: 1; }
.qc-field--pass { flex: 2; }

.qc-label { font-size: 11px; color: var(--text-muted); font-weight: 500; }

.qc-input {
  height: 30px;
  padding: 0 10px;
  border-radius: var(--r-sm);
  font-size: 12px;
  width: 100%;
}

.qc-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.qc-save-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
  user-select: none;
}

.qc-save-check {
  accent-color: var(--accent-blue);
  width: 13px;
  height: 13px;
  cursor: pointer;
}

.qc-connect-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  height: 32px;
  padding: 0 18px;
  background: var(--accent-blue);
  color: #fff;
  border-radius: var(--r-sm);
  font-size: 13px;
  font-weight: 600;
  transition: opacity var(--ease-fast);
}
.qc-connect-btn:hover:not(:disabled) { opacity: .85; }
.qc-connect-btn:disabled { opacity: .4; cursor: not-allowed; }

/* ── Recent Sessions Grid ───────────────────────────────────────────── */
.welcome__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(152px, 1fr));
  gap: 8px;
}

.wsc {
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-md);
  padding: 11px;
  cursor: pointer;
  transition: border-color var(--ease-fast), background var(--ease-fast), transform var(--ease-fast);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.wsc:hover {
  border-color: var(--accent-blue);
  background: var(--bg-hover);
  transform: translateY(-1px);
}
.wsc--connected { border-color: var(--accent-blue-dim); }

.wsc__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 3px;
}

.wsc__type-icon {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
}

.wsc__badges {
  display: flex;
  align-items: center;
  gap: 5px;
}

.wsc__fav { color: var(--color-warning); display: flex; }

.wsc__status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.wsc__name { font-size: 12px; font-weight: 600; color: var(--text-primary); }
.wsc__host { font-size: 10px; color: var(--text-muted); }

.wsc__footer {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
}

.wsc__type-badge {
  font-size: 9px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  letter-spacing: .05em;
}

.wsc__time {
  font-size: 10px;
  color: var(--text-muted);
  margin-left: auto;
  font-family: var(--font-mono);
}

.wsc__group {
  font-size: 10px;
  color: var(--text-muted);
  margin-left: auto;
  max-width: 80px;
}

/* Empty state */
.welcome__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 32px 20px;
  background: var(--bg-sidebar);
  border: 1px dashed var(--border-default);
  border-radius: var(--r-lg);
  color: var(--text-muted);
  font-size: 12px;
  text-align: center;
  line-height: 1.6;
}

.welcome__empty-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 4px;
  height: 28px;
  padding: 0 14px;
  background: var(--bg-active);
  color: var(--accent-blue);
  border: 1px solid var(--accent-blue-dim);
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: background var(--ease-fast);
}
.welcome__empty-btn:hover { background: var(--bg-hover); }

/* ── Shortcuts ──────────────────────────────────────────────────────── */
.welcome__shortcuts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 2px;
  padding: 4px 0;
  animation: fade-in var(--ease-fast);
}

.shortcut {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 8px;
  border-radius: var(--r-xs);
}
.shortcut:hover { background: var(--bg-hover); }

.shortcut__keys { display: flex; gap: 3px; flex-shrink: 0; }

kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 20px;
  padding: 0 5px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-emphasis);
  border-bottom-width: 2px;
  border-radius: var(--r-xs);
  font-family: var(--font-ui);
  font-size: 10px;
  color: var(--text-secondary);
}

.shortcut__label { font-size: 12px; color: var(--text-secondary); }

/* ── Shared type colors (repeated for icons/badges) ─────────────────── */
.type-icon--ssh    { background: var(--type-ssh-bg);  color: var(--type-ssh-text); }
.type-icon--rdp    { background: var(--type-rdp-bg);  color: var(--type-rdp-text); }
.type-icon--vnc    { background: var(--type-vnc-bg);  color: var(--type-vnc-text); }
.type-icon--sftp   { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.type-icon--ftp    { background: var(--type-ftp-bg);  color: var(--type-ftp-text); }
.type-icon--telnet { background: var(--type-tel-bg);  color: var(--type-tel-text); }
.type-icon--serial { background: var(--type-ser-bg);  color: var(--type-ser-text); }

.type--ssh    { background: var(--type-ssh-bg);  color: var(--type-ssh-text); }
.type--rdp    { background: var(--type-rdp-bg);  color: var(--type-rdp-text); }
.type--vnc    { background: var(--type-vnc-bg);  color: var(--type-vnc-text); }
.type--sftp   { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.type--ftp    { background: var(--type-ftp-bg);  color: var(--type-ftp-text); }
.type--telnet { background: var(--type-tel-bg);  color: var(--type-tel-text); }
.type--serial { background: var(--type-ser-bg);  color: var(--type-ser-text); }

.dot--connected   { background: var(--status-connected); box-shadow: 0 0 5px var(--status-connected); }
.dot--connecting  { background: var(--status-connecting); animation: pulse-dot 1.4s infinite; }
.dot--idle        { background: var(--status-idle); }
.dot--error       { background: var(--status-error); }
</style>
