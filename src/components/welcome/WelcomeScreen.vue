<template>
  <div class="welcome">

    <!-- ── Hero ─────────────────────────────────────────────────────────── -->
    <div class="welcome__hero">
      <div class="welcome__logo-wrap">
        <img class="welcome__logo" :src="logoUrl" alt="" draggable="false" />
      </div>
      <div class="welcome__hero-text">
        <h1 class="welcome__title">Parsec</h1>
        <p class="welcome__subtitle">{{ t('welcome.subtitle') }}</p>
      </div>
    </div>

    <!-- ── New Connection ─────────────────────────────────────────────────── -->
    <div class="welcome__section">
      <h2 class="welcome__section-title">
        <ZapIcon :size="14" />
        {{ t('welcome.newConnection') }}
      </h2>
      <div class="welcome__card welcome__card--featured qc-launch">
        <div class="qc-tiles">
          <button
            v-for="ct in connectTypes"
            :key="ct.type"
            class="qc-tile"
            :class="`qc-tile--${ct.type}`"
            :title="ct.type === 'local' ? t('tabBar.localTerminal') : undefined"
            @click="ct.type === 'local' ? openLocalTerminal() : ui.openNewSession(ct.type)"
          >
            <component :is="ct.icon" :size="18" />
            <span class="qc-tile__label">{{ ct.label }}</span>
          </button>
        </div>
        <button class="qc-tile qc-tile--new" @click="ui.openNewSession()">
          <PlusIcon :size="16" />
          <span class="qc-tile__label">{{ t('welcome.custom') }}</span>
        </button>
      </div>
    </div>

    <!-- ── Recent Sessions ────────────────────────────────────────────────── -->
    <div class="welcome__section">
      <h2 class="welcome__section-title">
        <ClockIcon :size="14" />
        {{ t('welcome.recent') }}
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
        <i18n-t keypath="welcome.empty" tag="p" scope="global"><template #br><br /></template></i18n-t>
        <button class="welcome__empty-btn" @click="ui.showNewSession = true">
          <PlusIcon :size="13" />
          {{ t('welcome.newSession') }}
        </button>
      </div>
    </div>

    <!-- ── Keyboard Shortcuts ─────────────────────────────────────────────── -->
    <div class="welcome__section">
      <button class="welcome__section-title welcome__section-toggle" @click="shortcutsOpen = !shortcutsOpen">
        <KeyboardIcon :size="14" />
        {{ t('welcome.shortcuts') }}
        <component :is="shortcutsOpen ? ChevronUpIcon : ChevronDownIcon" :size="13" class="toggle-chevron" />
      </button>
      <div v-if="shortcutsOpen" class="welcome__shortcuts">
        <div v-for="sc in shortcuts" :key="sc.labelKey" class="shortcut">
          <div class="shortcut__keys">
            <kbd v-for="k in sc.keys" :key="k">{{ k }}</kbd>
          </div>
          <span class="shortcut__label">{{ t(sc.labelKey) }}</span>
        </div>
        <p class="welcome__shortcuts-hint">{{ t('welcome.shortcutsHint') }}</p>
      </div>
    </div>

  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import {
  ZapIcon, ClockIcon, KeyboardIcon,
  TerminalIcon, MonitorIcon, FolderOpenIcon, RadioIcon, GlobeIcon, SquareTerminalIcon,
  StarIcon, ServerIcon, PlusIcon, ChevronUpIcon, ChevronDownIcon,
} from 'lucide-vue-next'
import { openLocalTerminal } from '@/composables/localShell'
import type { SessionType } from '@/types'
import { SESSION_LABELS } from '@/types'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'
import { HOTKEYS } from '@/composables/useHotkeys'
import { groupDisplayName } from '@/utils/sessionView'
import { useI18n } from 'vue-i18n'
import logoUrl from '@/assets/logo.png'

const sessions = useSessionsStore()
const tabs     = useTabsStore()
const ui       = useUiStore()
const { t, locale } = useI18n()

// ── New connection tiles (open the full dialog preset to a type) ─────────
const connectTypes = [
  { type: 'ssh'    as SessionType, label: 'SSH',    icon: TerminalIcon   },
  { type: 'rdp'    as SessionType, label: 'RDP',    icon: MonitorIcon    },
  { type: 'vnc'    as SessionType, label: 'VNC',    icon: MonitorIcon    },
  { type: 'sftp'   as SessionType, label: 'SFTP',   icon: FolderOpenIcon },
  { type: 'ftp'    as SessionType, label: 'FTP',    icon: GlobeIcon      },
  { type: 'telnet' as SessionType, label: 'Telnet', icon: RadioIcon      },
  { type: 'serial' as SessionType, label: SESSION_LABELS.serial, icon: RadioIcon },
  { type: 'local'  as SessionType, label: SESSION_LABELS.local, icon: SquareTerminalIcon },
]

// ── Recent sessions ────────────────────────────────────────────────────
const sessionGroupMap = computed(() => {
  const map = new Map<string, string>()
  for (const group of sessions.groups) {
    for (const s of group.sessions) map.set(s.id, groupDisplayName(group))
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
  if (mins < 1)  return t('welcome.justNow')
  // "5 min. ago" / "5 мин. назад", "yesterday" / "вчера"
  const rtf = new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto', style: 'short' })
  if (mins < 60) return rtf.format(-mins, 'minute')
  const h = Math.floor(mins / 60)
  if (h < 24) return rtf.format(-h, 'hour')
  return rtf.format(-Math.floor(h / 24), 'day')
}

// ── Helpers ────────────────────────────────────────────────────────────
function typeIcon(type: SessionType) {
  const map: Record<string, any> = {
    ssh: TerminalIcon, rdp: MonitorIcon, vnc: MonitorIcon,
    sftp: FolderOpenIcon, ftp: GlobeIcon, telnet: RadioIcon, serial: RadioIcon, local: SquareTerminalIcon,
  }
  return map[type] ?? TerminalIcon
}

// ── Shortcuts ──────────────────────────────────────────────────────────
const shortcutsOpen = ref(false)

const shortcuts = HOTKEYS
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
  box-shadow: 0 0 28px var(--accent-blue-glow);
  flex-shrink: 0;
}
.welcome__logo { width: 42px; height: 42px; }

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

/* ── New Connection ─────────────────────────────────────────────────── */
.welcome__card {
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  padding: 16px 18px;
}

.welcome__card--featured {
  border-color: var(--accent-blue-dim);
  background: linear-gradient(135deg, var(--bg-sidebar) 0%, color-mix(in srgb, var(--accent-blue) 12%, var(--bg-sidebar)) 100%);
}

.qc-launch { display: flex; flex-direction: column; gap: 10px; }

.qc-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(86px, 1fr));
  gap: 8px;
}

.qc-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 64px;
  border: 1px solid var(--border-default);
  background: var(--bg-elevated);
  border-radius: var(--r-md);
  color: var(--text-secondary);
  transition: all var(--ease-fast);
}
.qc-tile:hover { transform: translateY(-1px); }

.qc-tile__label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .04em;
}

.qc-tile--ssh:hover    { border-color: var(--type-ssh-text);  color: var(--type-ssh-text);  background: var(--type-ssh-bg);  }
.qc-tile--rdp:hover    { border-color: var(--type-rdp-text);  color: var(--type-rdp-text);  background: var(--type-rdp-bg);  }
.qc-tile--vnc:hover    { border-color: var(--type-vnc-text);  color: var(--type-vnc-text);  background: var(--type-vnc-bg);  }
.qc-tile--sftp:hover   { border-color: var(--type-sftp-text); color: var(--type-sftp-text); background: var(--type-sftp-bg); }
.qc-tile--ftp:hover    { border-color: var(--type-ftp-text);  color: var(--type-ftp-text);  background: var(--type-ftp-bg);  }
.qc-tile--local:hover  { border-color: var(--type-local-text); color: var(--type-local-text); background: var(--type-local-bg); }
.qc-tile--telnet:hover { border-color: var(--type-tel-text);  color: var(--type-tel-text);  background: var(--type-tel-bg);  }
.qc-tile--serial:hover { border-color: var(--type-ser-text);  color: var(--type-ser-text);  background: var(--type-ser-bg);  }

.qc-tile--new {
  flex-direction: row;
  height: 36px;
  border-style: dashed;
  color: var(--accent-blue);
  border-color: var(--accent-blue-dim);
  background: var(--bg-active);
}
.qc-tile--new:hover { transform: none; background: var(--bg-hover); }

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

.welcome__shortcuts-hint {
  grid-column: 1 / -1;
  padding: 6px 8px 0;
  font-size: 11px;
  color: var(--text-muted);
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

.shortcut__label { font-size: 12px; color: var(--text-secondary); }

/* ── Shared type colors (repeated for icons/badges) ─────────────────── */
.type-icon--ssh    { background: var(--type-ssh-bg);  color: var(--type-ssh-text); }
.type-icon--rdp    { background: var(--type-rdp-bg);  color: var(--type-rdp-text); }
.type-icon--vnc    { background: var(--type-vnc-bg);  color: var(--type-vnc-text); }
.type-icon--sftp   { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.type-icon--ftp    { background: var(--type-ftp-bg);  color: var(--type-ftp-text); }
.type-icon--telnet { background: var(--type-tel-bg);  color: var(--type-tel-text); }
.type-icon--serial { background: var(--type-ser-bg);  color: var(--type-ser-text); }
.type-icon--local { background: var(--type-local-bg); color: var(--type-local-text); }

.type--ssh    { background: var(--type-ssh-bg);  color: var(--type-ssh-text); }
.type--rdp    { background: var(--type-rdp-bg);  color: var(--type-rdp-text); }
.type--vnc    { background: var(--type-vnc-bg);  color: var(--type-vnc-text); }
.type--sftp   { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.type--ftp    { background: var(--type-ftp-bg);  color: var(--type-ftp-text); }
.type--telnet { background: var(--type-tel-bg);  color: var(--type-tel-text); }
.type--serial { background: var(--type-ser-bg);  color: var(--type-ser-text); }
.type--local { background: var(--type-local-bg); color: var(--type-local-text); }

.dot--connected   { background: var(--status-connected); box-shadow: 0 0 5px var(--status-connected); }
.dot--connecting  { background: var(--status-connecting); animation: pulse-dot 1.4s infinite; }
.dot--idle        { background: var(--status-idle); }
.dot--error       { background: var(--status-error); }
</style>
