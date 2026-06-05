<template>
  <div class="welcome">
    <!-- Hero header -->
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
      <div>
        <h1 class="welcome__title">Parsec</h1>
        <p class="welcome__subtitle">Remote Connection Manager</p>
      </div>
    </div>

    <!-- Quick connect card -->
    <div class="welcome__quick">
      <div class="welcome__card welcome__card--featured">
        <h3 class="welcome__card-title">
          <ZapIcon :size="15" />
          Quick Connect
        </h3>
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
              <input v-model.number="qcPort" class="qc-input" type="number" :placeholder="String(SESSION_DEFAULTS[qcType])" />
            </div>
          </div>
          <div class="qc-row">
            <div class="qc-field qc-field--user">
              <label class="qc-label">Username</label>
              <input v-model="qcUser" class="qc-input" placeholder="root" />
            </div>
            <div class="qc-field qc-field--pass">
              <label class="qc-label">Password</label>
              <input
                v-model="qcPassword"
                class="qc-input"
                type="password"
                placeholder="leave empty to enter later"
                @keydown.enter="doQuickConnect"
              />
            </div>
          </div>
          <button class="qc-connect-btn" :disabled="!qcHost" @click="doQuickConnect">
            <PlayIcon :size="14" />
            Connect
          </button>
        </div>
      </div>
    </div>

    <!-- Stats row -->
    <div class="welcome__stats">
      <div class="welcome__stat">
        <span class="welcome__stat-value">{{ sessions.totalCount }}</span>
        <span class="welcome__stat-label">Total Sessions</span>
      </div>
      <div class="welcome__stat welcome__stat--accent">
        <span class="welcome__stat-value">{{ sessions.connectedCount }}</span>
        <span class="welcome__stat-label">Connected</span>
      </div>
      <div class="welcome__stat">
        <span class="welcome__stat-value">{{ sessions.groups.length }}</span>
        <span class="welcome__stat-label">Groups</span>
      </div>
      <div class="welcome__stat">
        <span class="welcome__stat-value">{{ tabs.tabs.length }}</span>
        <span class="welcome__stat-label">Open Tabs</span>
      </div>
    </div>

    <!-- Recent sessions -->
    <div class="welcome__section">
      <h2 class="welcome__section-title">
        <ClockIcon :size="14" />
        Recent Sessions
      </h2>
      <div class="welcome__grid">
        <div
          v-for="s in recentSessions"
          :key="s.id"
          class="welcome__session-card"
          :class="{ 'welcome__session-card--connected': s.status === 'connected' }"
          @click="tabs.open(s)"
        >
          <div class="wsc__header">
            <div class="wsc__type-icon" :class="`type-icon--${s.type}`">
              <component :is="typeIcon(s.type)" :size="16" />
            </div>
            <span class="wsc__status-dot" :class="`dot--${s.status}`" />
          </div>
          <div class="wsc__name truncate">{{ s.name }}</div>
          <div class="wsc__host truncate mono">{{ s.username ? s.username + '@' : '' }}{{ s.host }}</div>
          <div class="wsc__type-badge" :class="`type--${s.type}`">{{ SESSION_LABELS[s.type] }}</div>
        </div>
      </div>
    </div>

    <!-- Keyboard shortcuts -->
    <div class="welcome__section">
      <h2 class="welcome__section-title">
        <KeyboardIcon :size="14" />
        Keyboard Shortcuts
      </h2>
      <div class="welcome__shortcuts">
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
  TerminalIcon, MonitorIcon, FolderOpenIcon, RadioIcon,
} from 'lucide-vue-next'
import type { SessionType } from '@/types'
import { SESSION_LABELS, SESSION_DEFAULTS } from '@/types'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'

const sessions = useSessionsStore()
const tabs = useTabsStore()

const qcType     = ref<SessionType>('ssh')
const qcHost     = ref('')
const qcPort     = ref(22)
const qcUser     = ref('')
const qcPassword = ref('')

const qcTypes = [
  { type: 'ssh' as SessionType,    label: 'SSH' },
  { type: 'rdp' as SessionType,    label: 'RDP' },
  { type: 'vnc' as SessionType,    label: 'VNC' },
  { type: 'sftp' as SessionType,   label: 'SFTP' },
  { type: 'telnet' as SessionType, label: 'Telnet' },
]

const recentSessions = computed(() =>
  sessions.groups
    .flatMap(g => g.sessions)
    .filter(s => s.isFavorite || s.status === 'connected')
    .slice(0, 8)
)

function typeIcon(type: SessionType) {
  return { ssh: TerminalIcon, rdp: MonitorIcon, vnc: MonitorIcon, sftp: FolderOpenIcon, telnet: RadioIcon, serial: RadioIcon }[type]
}

function doQuickConnect() {
  if (!qcHost.value) return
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

const shortcuts = [
  { keys: ['Ctrl', 'T'],        label: 'New session tab' },
  { keys: ['Ctrl', 'W'],        label: 'Close active tab' },
  { keys: ['Ctrl', 'Tab'],      label: 'Next tab' },
  { keys: ['Ctrl', '\\'],       label: 'Split terminal' },
  { keys: ['Ctrl', 'Shift', 'F'], label: 'Find in terminal' },
  { keys: ['Ctrl', 'K'],        label: 'Quick connect' },
  { keys: ['F11'],              label: 'Fullscreen' },
  { keys: ['Ctrl', 'B'],        label: 'Toggle sidebar' },
]
</script>

<style scoped>
.welcome {
  height: 100%;
  overflow-y: auto;
  padding: 32px 40px 40px;
  display: flex;
  flex-direction: column;
  gap: 28px;
  animation: fade-in var(--ease-slow);
}

/* Hero */
.welcome__hero {
  display: flex;
  align-items: center;
  gap: 18px;
}

.welcome__logo-wrap {
  width: 56px;
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
}
.welcome__logo { width: 36px; height: 36px; }

.welcome__title {
  font-size: 24px;
  font-weight: 700;
  color: var(--text-primary);
  letter-spacing: -.02em;
}

.welcome__subtitle {
  font-size: 13px;
  color: var(--text-muted);
  margin-top: 2px;
}

/* Quick connect */
.welcome__quick { }

.welcome__card {
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  padding: 18px 20px;
}

.welcome__card--featured {
  border-color: var(--accent-blue-dim);
  background: linear-gradient(135deg, var(--bg-sidebar) 0%, #1a2540 100%);
}

.welcome__card-title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 14px;
}

/* Quick connect form */
.qc-form { display: flex; flex-direction: column; gap: 10px; }

.qc-type-group {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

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
.qc-type-btn--ssh.qc-type-btn--active    { border-color: var(--type-ssh-text); color: var(--type-ssh-text); background: var(--type-ssh-bg); }
.qc-type-btn--rdp.qc-type-btn--active    { border-color: var(--type-rdp-text); color: var(--type-rdp-text); background: var(--type-rdp-bg); }
.qc-type-btn--vnc.qc-type-btn--active    { border-color: var(--type-vnc-text); color: var(--type-vnc-text); background: var(--type-vnc-bg); }
.qc-type-btn--sftp.qc-type-btn--active   { border-color: var(--type-sftp-text); color: var(--type-sftp-text); background: var(--type-sftp-bg); }
.qc-type-btn--telnet.qc-type-btn--active { border-color: var(--type-tel-text); color: var(--type-tel-text); background: var(--type-tel-bg); }

.qc-row {
  display: flex;
  gap: 8px;
}

.qc-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.qc-field--host  { flex: 3; }
.qc-field--port  { flex: 1; }
.qc-field--user  { flex: 1; }
.qc-field--pass  { flex: 2; }

.qc-label { font-size: 11px; color: var(--text-muted); font-weight: 500; }

.qc-input {
  height: 30px;
  padding: 0 10px;
  border-radius: var(--r-sm);
  font-size: 13px;
  width: 100%;
}

.qc-connect-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 34px;
  background: var(--accent-blue);
  color: #fff;
  border-radius: var(--r-sm);
  font-size: 13px;
  font-weight: 600;
  transition: opacity var(--ease-fast);
}
.qc-connect-btn:hover:not(:disabled) { opacity: .85; }
.qc-connect-btn:disabled { opacity: .4; cursor: not-allowed; }

/* Stats */
.welcome__stats {
  display: flex;
  gap: 12px;
}

.welcome__stat {
  flex: 1;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-md);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.welcome__stat--accent { border-color: var(--accent-blue-dim); }

.welcome__stat-value {
  font-size: 28px;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1;
}
.welcome__stat--accent .welcome__stat-value { color: var(--accent-blue); }

.welcome__stat-label {
  font-size: 11px;
  color: var(--text-muted);
  font-weight: 500;
}

/* Section */
.welcome__section { display: flex; flex-direction: column; gap: 12px; }

.welcome__section-title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  letter-spacing: .06em;
  text-transform: uppercase;
}

/* Session cards grid */
.welcome__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 8px;
}

.welcome__session-card {
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-md);
  padding: 12px;
  cursor: pointer;
  transition: border-color var(--ease-fast), background var(--ease-fast), transform var(--ease-fast);
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.welcome__session-card:hover {
  border-color: var(--accent-blue);
  background: var(--bg-hover);
  transform: translateY(-1px);
}
.welcome__session-card--connected { border-color: var(--accent-blue-dim); }

.wsc__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.wsc__type-icon {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
}
.type-icon--ssh    { background: var(--type-ssh-bg);  color: var(--type-ssh-text); }
.type-icon--rdp    { background: var(--type-rdp-bg);  color: var(--type-rdp-text); }
.type-icon--vnc    { background: var(--type-vnc-bg);  color: var(--type-vnc-text); }
.type-icon--sftp   { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.type-icon--telnet { background: var(--type-tel-bg);  color: var(--type-tel-text); }
.type-icon--serial { background: var(--type-ser-bg);  color: var(--type-ser-text); }

.wsc__status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot--connected  { background: var(--status-connected); box-shadow: 0 0 5px var(--status-connected); }
.dot--idle       { background: var(--status-idle); }
.dot--error      { background: var(--status-error); }

.wsc__name { font-size: 12px; font-weight: 600; color: var(--text-primary); }
.wsc__host { font-size: 10px; color: var(--text-muted); }

.wsc__type-badge {
  font-size: 9px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  align-self: flex-start;
  letter-spacing: .05em;
}
.type--ssh  { background: var(--type-ssh-bg);  color: var(--type-ssh-text); }
.type--rdp  { background: var(--type-rdp-bg);  color: var(--type-rdp-text); }
.type--vnc  { background: var(--type-vnc-bg);  color: var(--type-vnc-text); }
.type--sftp { background: var(--type-sftp-bg); color: var(--type-sftp-text); }

/* Shortcuts */
.welcome__shortcuts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 4px;
}

.shortcut {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: var(--r-xs);
}
.shortcut:hover { background: var(--bg-hover); }

.shortcut__keys {
  display: flex;
  gap: 3px;
  flex-shrink: 0;
}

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

.shortcut__label {
  font-size: 12px;
  color: var(--text-secondary);
}
</style>
