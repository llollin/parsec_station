<template>
  <div class="rdp-view">
    <!-- Toolbar -->
    <div class="rdp-toolbar">
      <div class="rdp-toolbar__left">
        <span class="rdp-dot" :class="`dot--${tab.status}`" />
        <span class="rdp-toolbar__name">{{ tab.title }}</span>
        <span class="rdp-toolbar__host mono">{{ tab.username ? tab.username + '@' : '' }}{{ tab.host }}</span>
        <span class="rdp-badge">RDP</span>
      </div>
      <div class="rdp-toolbar__right">
        <button class="rdp-btn" :title="t('rdp.copyHost')" @click="copyHost">
          <CopyIcon :size="13" />
        </button>
        <div class="rdp-toolbar__sep" />
        <button
          v-if="tab.status === 'connected'"
          class="rdp-btn rdp-btn--danger"
          :title="t('common.disconnect')"
          @click="disconnect"
        >
          <UnplugIcon :size="13" />
        </button>
        <button
          v-if="tab.status === 'error' || tab.status === 'idle'"
          class="rdp-btn"
          :title="t('common.reconnect')"
          @click="connect"
        >
          <RefreshCwIcon :size="13" />
        </button>
        <button class="rdp-btn" :title="t('common.closeTab')" @click="tabs.close(tab.id)">
          <XIcon :size="13" />
        </button>
      </div>
    </div>

    <!-- Body -->
    <div class="rdp-body">

      <!-- Connecting / launching -->
      <div v-if="tab.status === 'connecting'" class="rdp-state">
        <div class="rdp-spinner" />
        <div class="rdp-state__text">
          <p class="rdp-state__title">{{ t('rdp.launching') }}</p>
          <i18n-t keypath="rdp.openingTo" tag="p" class="rdp-state__sub" scope="global"><template #addr><strong>{{ tab.host }}:{{ tab.port }}</strong></template></i18n-t>
        </div>
      </div>

      <!-- Connected — mstsc is running externally -->
      <div v-else-if="tab.status === 'connected'" class="rdp-state rdp-state--running">
        <div class="rdp-monitor-icon">
          <MonitorIcon :size="52" />
          <span class="rdp-monitor-dot" />
        </div>
        <div class="rdp-state__text">
          <p class="rdp-state__title">{{ t('rdp.active') }}</p>
          <p class="rdp-state__sub">
            <strong>{{ tab.host }}</strong> · {{ t('rdp.portN', { n: tab.port }) }}
            <span v-if="tab.username"> · {{ tab.username }}</span>
          </p>
          <p class="rdp-uptime">{{ t('rdp.connectedFor', { time: uptime }) }}</p>
        </div>

        <div class="rdp-info-grid">
          <div class="rdp-info-row">
            <span class="rdp-info-label">{{ t('common.host') }}</span>
            <span class="rdp-info-value mono">{{ tab.host }}</span>
          </div>
          <div class="rdp-info-row">
            <span class="rdp-info-label">{{ t('common.port') }}</span>
            <span class="rdp-info-value mono">{{ tab.port }}</span>
          </div>
          <div class="rdp-info-row" v-if="tab.username">
            <span class="rdp-info-label">{{ t('rdp.user') }}</span>
            <span class="rdp-info-value mono">{{ tab.username }}</span>
          </div>
          <div class="rdp-info-row">
            <span class="rdp-info-label">{{ t('rdp.resolution') }}</span>
            <span class="rdp-info-value mono">1280 × 800</span>
          </div>
          <div class="rdp-info-row">
            <span class="rdp-info-label">{{ t('rdp.colorDepth') }}</span>
            <span class="rdp-info-value mono">{{ t('sessionDialog.bits', { n: 32 }) }}</span>
          </div>
          <div class="rdp-info-row">
            <span class="rdp-info-label">{{ t('rdp.client') }}</span>
            <span class="rdp-info-value mono">{{ clientLabel }}</span>
          </div>
        </div>

        <p class="rdp-hint">
          <InfoIcon :size="13" />
          {{ t('rdp.externalHint') }}
        </p>
      </div>

      <!-- Error -->
      <div v-else-if="tab.status === 'error'" class="rdp-state rdp-state--error">
        <AlertCircleIcon :size="40" />
        <p class="rdp-state__title">{{ t('terminal.connectionFailed') }}</p>
        <p class="rdp-state__sub rdp-error-msg">{{ errorMsg }}</p>
        <button class="rdp-retry-btn" @click="connect">
          <RefreshCwIcon :size="13" /> {{ t('common.retry') }}
        </button>
      </div>

      <!-- Idle (session ended normally) -->
      <div v-else class="rdp-state rdp-state--idle">
        <MonitorIcon :size="48" />
        <p class="rdp-state__title">{{ t('rdp.sessionEnded') }}</p>
        <i18n-t keypath="rdp.closedBy" tag="p" class="rdp-state__sub" scope="global"><template #host><strong>{{ tab.host }}</strong></template></i18n-t>
        <button class="rdp-retry-btn" @click="connect">
          <PlayIcon :size="13" /> {{ t('common.reconnect') }}
        </button>
      </div>

    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import {
  MonitorIcon, UnplugIcon, RefreshCwIcon, XIcon,
  CopyIcon, AlertCircleIcon, InfoIcon, PlayIcon,
} from 'lucide-vue-next'
import type { Tab } from '@/types'
import { useTabsStore } from '@/stores/tabs'
import { useSessionsStore } from '@/stores/sessions'
import { backendError } from '@/utils/backendError'
import { useI18n } from 'vue-i18n'

const props    = defineProps<{ tab: Tab }>()
const tabs     = useTabsStore()
const { t } = useI18n()
const sessions = useSessionsStore()

const errorMsg    = ref('')
const connectedAt = ref<Date | null>(null)
const uptime      = ref(t('rdp.uptimeS', { s: 0 }))
const clientLabel = ref('mstsc.exe')

const hasRdp = '__TAURI_INTERNALS__' in window

let unlistenLaunched: UnlistenFn | null = null
let unlistenClosed: UnlistenFn | null = null
let unlistenError: UnlistenFn | null = null

function cleanupRdpListeners() {
  unlistenLaunched?.(); unlistenLaunched = null
  unlistenClosed?.(); unlistenClosed = null
  unlistenError?.(); unlistenError = null
}

// ── Uptime ticker ──────────────────────────────────────────────────────────
let uptimeTimer: ReturnType<typeof setInterval> | null = null

function startUptimeTicker() {
  connectedAt.value = new Date()
  uptimeTimer = setInterval(() => {
    if (!connectedAt.value) return
    const secs = Math.floor((Date.now() - connectedAt.value.getTime()) / 1000)
    if (secs < 60)   { uptime.value = t('rdp.uptimeS', { s: secs }); return }
    const mins = Math.floor(secs / 60)
    if (mins < 60)   { uptime.value = t('rdp.uptimeMS', { m: mins, s: secs % 60 }); return }
    const hrs = Math.floor(mins / 60)
    uptime.value = t('rdp.uptimeHM', { h: hrs, m: mins % 60 })
  }, 1000)
}

function stopUptimeTicker() {
  if (uptimeTimer) { clearInterval(uptimeTimer); uptimeTimer = null }
  connectedAt.value = null
  uptime.value = t('rdp.uptimeS', { s: 0 })
}

// ── Connect ────────────────────────────────────────────────────────────────

async function connect() {
  // Edits made to the session since the last attempt (password, host…) apply now
  tabs.syncFromSession(props.tab.id)
  if (!hasRdp) {
    tabs.setStatus(props.tab.id, 'connecting')
    setTimeout(() => {
      tabs.setStatus(props.tab.id, 'connected')
      sessions.setSessionStatus(props.tab.sessionId, 'connected')
      startUptimeTicker()
    }, 1200)
    return
  }

  tabs.setStatus(props.tab.id, 'connecting')
  sessions.setSessionStatus(props.tab.sessionId, 'connecting')
  errorMsg.value = ''
  cleanupRdpListeners()

  unlistenLaunched = await listen(`rdp_launched_${props.tab.id}`, () => {
    tabs.setStatus(props.tab.id, 'connected')
    sessions.setSessionStatus(props.tab.sessionId, 'connected')
    startUptimeTicker()
  })

  unlistenClosed = await listen<number>(`rdp_closed_${props.tab.id}`, (e) => {
    stopUptimeTicker()
    if (e.payload === 0) {
      tabs.setStatus(props.tab.id, 'idle')
    } else {
      tabs.setStatus(props.tab.id, 'error')
      errorMsg.value = t('rdp.exitedWithCode', { client: clientLabel.value, code: e.payload })
    }
    sessions.setSessionStatus(props.tab.sessionId, 'idle')
  })

  unlistenError = await listen<string>(`rdp_error_${props.tab.id}`, (e) => {
    stopUptimeTicker()
    tabs.setStatus(props.tab.id, 'error')
    sessions.setSessionStatus(props.tab.sessionId, 'error')
    errorMsg.value = backendError(e.payload)
  })

  try {
    const opts = props.tab.rdpOptions
    await invoke('rdp_connect', {
      tabId: props.tab.id,
      config: {
        host:              props.tab.host,
        port:              props.tab.port,
        username:          props.tab.username,
        password:          props.tab.password,
        domain:            opts?.domain || undefined,
        fullScreen:        opts?.fullScreen,
        colorDepth:        opts?.colorDepth,
        adminSession:      opts?.adminSession,
        ignoreCertificate: opts?.ignoreCertificate,
        redirectClipboard: opts?.redirectClipboard,
        redirectDrives:    opts?.redirectDrives,
        redirectPrinters:  opts?.redirectPrinters,
        redirectAudio:     opts?.redirectAudio,
        gatewayHost:       opts?.gatewayHost,
        gatewayPort:       opts?.gatewayPort,
        gatewayUsername:   opts?.gatewayUsername,
        gatewayPassword:   opts?.gatewayPassword,
      },
    })
  } catch (err) {
    cleanupRdpListeners()
    stopUptimeTicker()
    tabs.setStatus(props.tab.id, 'error')
    sessions.setSessionStatus(props.tab.sessionId, 'error')
    errorMsg.value = backendError(err) || t('rdp.launchFailed')
  }
}

async function disconnect() {
  cleanupRdpListeners()
  await invoke('rdp_disconnect', { tabId: props.tab.id }).catch(() => {})
  stopUptimeTicker()
  tabs.setStatus(props.tab.id, 'idle')
  sessions.setSessionStatus(props.tab.sessionId, 'idle')
}

function copyHost() {
  navigator.clipboard.writeText(props.tab.host)
}

// ── Lifecycle ──────────────────────────────────────────────────────────────

onMounted(async () => {
  if (hasRdp) {
    const { platform } = await import('@tauri-apps/plugin-os')
    const p = await platform()
    clientLabel.value = p === 'windows' ? 'mstsc.exe' : 'xfreerdp'
  }
  connect()
})

onUnmounted(() => {
  cleanupRdpListeners()
  invoke('rdp_disconnect', { tabId: props.tab.id }).catch(() => {})
  stopUptimeTicker()
})
</script>

<style scoped>
.rdp-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-terminal);
  position: absolute;
  inset: 0;
}

/* Toolbar */
.rdp-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 34px;
  padding: 0 10px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.rdp-toolbar__left,
.rdp-toolbar__right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.rdp-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot--connected  { background: var(--status-connected); box-shadow: 0 0 5px var(--status-connected); }
.dot--connecting { background: var(--status-connecting); animation: pulse-dot 1.2s infinite; }
.dot--error      { background: var(--status-error); }
.dot--idle       { background: var(--status-idle); }

.rdp-toolbar__name {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}

.rdp-toolbar__host {
  font-size: 11px;
  color: var(--text-muted);
}

.rdp-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  letter-spacing: .04em;
  background: var(--type-rdp-bg);
  color: var(--type-rdp-text);
}

.rdp-toolbar__sep {
  width: 1px;
  height: 16px;
  background: var(--border-default);
  margin: 0 2px;
}

.rdp-btn {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.rdp-btn:hover        { color: var(--text-primary); background: var(--bg-hover); }
.rdp-btn--danger:hover { color: var(--color-danger); }

/* Body */
.rdp-body {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

/* Generic state wrapper */
.rdp-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  text-align: center;
  padding: 40px 24px;
  max-width: 520px;
  width: 100%;
  animation: fade-in var(--ease-slow);
}

.rdp-state__title {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
}

.rdp-state__sub {
  font-size: 13px;
  color: var(--text-muted);
  margin-top: -6px;
}

/* Connecting spinner */
.rdp-spinner {
  width: 28px;
  height: 28px;
  border: 2px solid var(--border-default);
  border-top-color: var(--type-rdp-text, #a78bfa);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  flex-shrink: 0;
}

@keyframes spin { to { transform: rotate(360deg); } }

/* Connected state */
.rdp-state--running { color: var(--text-primary); }

.rdp-monitor-icon {
  position: relative;
  color: var(--type-rdp-text, #a78bfa);
}

.rdp-monitor-dot {
  position: absolute;
  bottom: 2px;
  right: -2px;
  width: 12px;
  height: 12px;
  background: var(--status-connected);
  border: 2px solid var(--bg-terminal);
  border-radius: 50%;
  box-shadow: 0 0 6px var(--status-connected);
}

.rdp-uptime {
  font-size: 12px;
  color: var(--status-connected);
  font-family: var(--font-mono);
  margin-top: -6px;
}

/* Info grid */
.rdp-info-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background: var(--border-subtle);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-md);
  overflow: hidden;
  width: 100%;
  margin-top: 4px;
}

.rdp-info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background: var(--bg-panel);
  gap: 12px;
}

.rdp-info-label {
  font-size: 11px;
  color: var(--text-muted);
  font-weight: 500;
  flex-shrink: 0;
}

.rdp-info-value {
  font-size: 12px;
  color: var(--text-primary);
  font-family: var(--font-mono);
  text-align: right;
}

/* Hint */
.rdp-hint {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  font-size: 12px;
  color: var(--text-muted);
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-md);
  padding: 10px 14px;
  text-align: left;
  line-height: 1.5;
}

/* Error state */
.rdp-state--error { color: var(--color-danger); }
.rdp-error-msg    { color: var(--text-secondary); font-size: 12px; }

/* Idle state */
.rdp-state--idle { color: var(--text-muted); }

/* Retry / reconnect button */
.rdp-retry-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 18px;
  background: var(--accent-blue);
  color: var(--accent-fg);
  border-radius: var(--r-sm);
  font-size: 13px;
  font-weight: 500;
  transition: opacity var(--ease-fast);
}
.rdp-retry-btn:hover { opacity: 0.85; }

.mono { font-family: var(--font-mono); font-size: 11px; }
</style>
