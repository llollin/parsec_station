<template>
  <div class="rdp-view">
    <div class="rdp-toolbar">
      <div class="rdp-toolbar__left">
        <span class="rdp-dot" :class="`dot--${tab.status}`" />
        <span class="rdp-toolbar__name">{{ tab.title }}</span>
        <span class="rdp-toolbar__host mono">{{ tab.username ? tab.username + '@' : '' }}{{ tab.host }}</span>
        <span class="rdp-badge">RDP</span>
        <span v-if="desktop.width" class="rdp-toolbar__size mono">{{ desktop.width }} × {{ desktop.height }}</span>
      </div>
      <div class="rdp-toolbar__right">
        <button
          v-if="tab.status === 'connected'"
          class="rdp-btn rdp-btn--text"
          :title="t('rdp.sendCad')"
          @click="sendCtrlAltDel"
        >
          Ctrl+Alt+Del
        </button>
        <div class="rdp-toolbar__sep" />
        <button
          v-if="tab.status === 'connected' || tab.status === 'connecting'"
          class="rdp-btn rdp-btn--danger"
          :title="t('common.disconnect')"
          @click="disconnect"
        >
          <UnplugIcon :size="13" />
        </button>
        <button v-else class="rdp-btn" :title="t('common.reconnect')" @click="retryNow">
          <RefreshCwIcon :size="13" />
        </button>
        <button class="rdp-btn" :title="t('common.closeTab')" @click="tabs.close(tab.id)">
          <XIcon :size="13" />
        </button>
      </div>
    </div>

    <div ref="bodyEl" class="rdp-body">
      <canvas
        v-show="tab.status === 'connected'"
        ref="canvasEl"
        class="rdp-screen"
        tabindex="0"
        :style="{ cursor }"
        @mousemove="onMouseMove"
        @mousedown="onMouseButton($event, true)"
        @mouseup="onMouseButton($event, false)"
        @wheel.prevent="onWheel"
        @contextmenu.prevent
        @keydown="onKey($event, true)"
        @keyup="onKey($event, false)"
        @focus="syncClipboard"
        @blur="queueInput({ t: 'releaseAll' })"
      />

      <div v-if="tab.status === 'connecting'" class="rdp-state">
        <div class="rdp-spinner" />
        <p class="rdp-state__title">{{ t('rdp.connecting') }}</p>
        <p class="rdp-state__sub"><strong>{{ tab.host }}:{{ tab.port }}</strong></p>
      </div>

      <div v-else-if="tab.status === 'error'" class="rdp-state rdp-state--error">
        <AlertCircleIcon :size="40" />
        <p class="rdp-state__title">{{ t('terminal.connectionFailed') }}</p>
        <p class="rdp-state__sub rdp-error-msg">{{ errorMsg }}</p>
        <RetryCountdown :countdown="countdown" @cancel="cancel" />
        <button class="rdp-retry-btn" @click="retryNow">
          <RefreshCwIcon :size="13" /> {{ t('common.retry') }}
        </button>
      </div>

      <div v-else-if="tab.status === 'idle'" class="rdp-state rdp-state--idle">
        <MonitorIcon :size="48" />
        <p class="rdp-state__title">{{ t('rdp.sessionEnded') }}</p>
        <p class="rdp-state__sub">{{ endMsg || t('rdp.closedBy', { host: tab.host }) }}</p>
        <button class="rdp-retry-btn" @click="retryNow">
          <PlayIcon :size="13" /> {{ t('common.reconnect') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import RetryCountdown from '@/components/common/RetryCountdown.vue'
import { useReconnect } from '@/composables/useReconnect'
import { ref, reactive, onMounted, onUnmounted, nextTick } from 'vue'
import { Channel, invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { MonitorIcon, UnplugIcon, RefreshCwIcon, XIcon, AlertCircleIcon, PlayIcon } from 'lucide-vue-next'
import type { Tab } from '@/types'
import { useTabsStore } from '@/stores/tabs'
import { backendError } from '@/utils/backendError'
import { useI18n } from 'vue-i18n'
import { confirmDialog } from '@/utils/dialogs'
import { scancodeFor } from '@/utils/scancodes'

const props    = defineProps<{ tab: Tab }>()
const tabs     = useTabsStore()
const { t } = useI18n()

const isTauri  = '__TAURI_INTERNALS__' in window
const bodyEl   = ref<HTMLDivElement>()
const canvasEl = ref<HTMLCanvasElement>()
const errorMsg = ref('')
const endMsg   = ref('')
const cursor   = ref('default')
const desktop  = reactive({ width: 0, height: 0 })

let unlistenClosed: UnlistenFn | null = null

function setStatus(status: Tab['status']) {
  tabs.setStatus(props.tab.id, status)
}

// ── Screen ─────────────────────────────────────────────────────────────────
// Binary messages from the backend: a tag byte, then u16 LE fields

const MSG_FRAME = 1, MSG_POINTER = 2, MSG_POINTER_DEFAULT = 3, MSG_POINTER_HIDDEN = 4, MSG_RESIZE = 5

function onMessage(buf: ArrayBuffer) {
  const view = new DataView(buf)
  const u16 = (offset: number) => view.getUint16(offset, true)
  switch (view.getUint8(0)) {
    case MSG_FRAME: {
      const ctx = canvasEl.value?.getContext('2d')
      const w = u16(5), h = u16(7)
      ctx?.putImageData(new ImageData(new Uint8ClampedArray(buf, 9, w * h * 4), w, h), u16(1), u16(3))
      break
    }
    case MSG_RESIZE:
      desktop.width = u16(1)
      desktop.height = u16(3)
      if (canvasEl.value) {
        canvasEl.value.width = desktop.width
        canvasEl.value.height = desktop.height
      }
      break
    case MSG_POINTER:
      cursor.value = pointerCss(buf, u16(1), u16(3), u16(5), u16(7))
      break
    case MSG_POINTER_DEFAULT:
      cursor.value = 'default'
      break
    case MSG_POINTER_HIDDEN:
      cursor.value = 'none'
      break
  }
}

/** The remote pointer image as a CSS cursor */
function pointerCss(buf: ArrayBuffer, w: number, h: number, hx: number, hy: number): string {
  if (!w || !h) return 'none'
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(buf, 9, w * h * 4), w, h), 0, 0)
  return `url(${c.toDataURL()}) ${hx} ${hy}, default`
}

// ── Connect ────────────────────────────────────────────────────────────────

const { countdown, cancel, schedule, failed, retryNow } = useReconnect(connect)

// A handshake may finish after the user disconnects or closes the tab.
let generation = 0

async function connect(trustFingerprint?: string) {
  if (!isTauri) return
  const current = ++generation
  // Edits made to the session since the last attempt (password, host…) apply now
  tabs.syncFromSession(props.tab.id)
  setStatus('connecting')
  errorMsg.value = ''
  endMsg.value = ''
  unlistenClosed?.()
  const off = await listen<string | null>(`rdp_closed_${props.tab.id}`, (e) => {
    if (current !== generation) return
    generation++
    if (e.payload) {
      errorMsg.value = backendError(e.payload)
      setStatus('error')
      schedule()
    } else {
      cancel()
      setStatus('idle')
    }
  })

  await nextTick()
  const body = bodyEl.value
  if (current !== generation) { off(); return }
  unlistenClosed = off
  const frames = new Channel<ArrayBuffer>()
  frames.onmessage = onMessage
  const opts = props.tab.rdpOptions
  try {
    await invoke('rdp_open', {
      tabId: props.tab.id,
      config: {
        host: props.tab.host,
        port: props.tab.port,
        username: props.tab.username ?? '',
        password: props.tab.password ?? '',
        domain: opts?.domain || undefined,
        // Fill the tab; the server may round the size
        width: Math.floor((body?.clientWidth ?? 1280) / 2) * 2,
        height: Math.floor(body?.clientHeight ?? 800),
        colorDepth: opts?.colorDepth,
        ignoreCertificate: opts?.ignoreCertificate ?? false,
        redirectClipboard: opts?.redirectClipboard ?? true,
        trustFingerprint,
      },
      frames,
    })
    if (current !== generation) {
      if (props.tab.status === 'idle' || !tabs.tabs.includes(props.tab)) {
        await invoke('rdp_close', { tabId: props.tab.id }).catch(() => {})
      }
      return
    }
    cancel()
    setStatus('connected')
    if (props.tab.isActive) canvasEl.value?.focus()
  } catch (err) {
    if (current !== generation) return
    const msg = String(err)
    const [kind, fp] = [msg.split(':')[0], msg.slice(msg.indexOf(':') + 1)]
    if (kind === 'CERT_UNKNOWN' || kind === 'CERT_CHANGED') {
      const addr = `${props.tab.host}:${props.tab.port}`
      const question = t(kind === 'CERT_UNKNOWN' ? 'rdp.keyUnknown' : 'rdp.keyChanged', { addr, fp })
      if (await confirmDialog(question, { title: t('rdp.keyDialogTitle'), okLabel: t('rdp.trust') })) {
        if (current === generation) return connect(fp)
        return
      }
      if (current !== generation) return
      cancel()
      errorMsg.value = t('rdp.keyNotTrusted')
    } else {
      errorMsg.value = backendError(msg)
    }
    unlistenClosed?.()
    unlistenClosed = null
    setStatus('error')
    failed()
  }
}

async function disconnect() {
  generation++
  cancel()
  unlistenClosed?.()
  unlistenClosed = null
  setStatus('idle')
  await invoke('rdp_close', { tabId: props.tab.id }).catch(() => {})
}

// ── Input ──────────────────────────────────────────────────────────────────

type InputOp =
  | { t: 'key'; code: number; down: boolean }
  | { t: 'unicode'; ch: string; down: boolean }
  | { t: 'move'; x: number; y: number }
  | { t: 'button'; button: number; down: boolean }
  | { t: 'wheel'; vertical: boolean; units: number }
  | { t: 'releaseAll' }

let pending: InputOp[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null
// Batches go out one after another so the server sees input in order
let sending: Promise<unknown> = Promise.resolve()

function queueInput(op: InputOp) {
  if (props.tab.status !== 'connected') return
  // Only the latest position of a run of moves matters
  if (op.t === 'move' && pending.at(-1)?.t === 'move') pending[pending.length - 1] = op
  else pending.push(op)
  flushTimer ??= setTimeout(flushInput, op.t === 'move' ? 8 : 0)
}

function flushInput() {
  flushTimer = null
  const ops = pending
  pending = []
  sending = sending.then(() => invoke('rdp_input', { tabId: props.tab.id, ops }).catch(() => {}))
}

/** Pointer position in remote desktop pixels (the canvas may be scaled down) */
function remotePos(e: MouseEvent): { x: number; y: number } {
  const c = canvasEl.value!
  const r = c.getBoundingClientRect()
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.round(v)))
  return {
    x: clamp(((e.clientX - r.left) * c.width) / r.width, c.width),
    y: clamp(((e.clientY - r.top) * c.height) / r.height, c.height),
  }
}

function onMouseMove(e: MouseEvent) {
  queueInput({ t: 'move', ...remotePos(e) })
}

function onMouseButton(e: MouseEvent, down: boolean) {
  if (down) canvasEl.value?.focus()
  e.preventDefault()
  queueInput({ t: 'move', ...remotePos(e) })
  queueInput({ t: 'button', button: e.button, down })
}

function onWheel(e: WheelEvent) {
  // One notch is 120 units; the sign follows Windows (positive = up / right)
  if (e.deltaY) queueInput({ t: 'wheel', vertical: true, units: e.deltaY < 0 ? 120 : -120 })
  if (e.deltaX) queueInput({ t: 'wheel', vertical: false, units: e.deltaX > 0 ? 120 : -120 })
}

function onKey(e: KeyboardEvent, down: boolean) {
  // Ctrl+Tab switches Parsec tabs, F11 toggles full screen — leave them to the app
  if ((e.ctrlKey && e.code === 'Tab') || e.code === 'F11') return
  e.preventDefault()
  e.stopPropagation()
  const code = scancodeFor(e.code)
  if (code !== undefined) queueInput({ t: 'key', code, down })
  // No physical key (IME, auto-type of a password manager): send the character itself.
  // Its keyup carries no character, so the release goes out right with the press
  else if (down && [...e.key].length === 1) {
    queueInput({ t: 'unicode', ch: e.key, down: true })
    queueInput({ t: 'unicode', ch: e.key, down: false })
  }
}

/** Something may have been copied elsewhere in Parsec — offer it to the server */
function syncClipboard() {
  if (props.tab.status === 'connected') invoke('rdp_clipboard_sync', { tabId: props.tab.id }).catch(() => {})
}

function sendCtrlAltDel() {
  const keys = [0x1d, 0x38, 0xe053]
  for (const code of keys) queueInput({ t: 'key', code, down: true })
  for (const code of keys.reverse()) queueInput({ t: 'key', code, down: false })
  canvasEl.value?.focus()
}

// ── Lifecycle ──────────────────────────────────────────────────────────────

onMounted(() => { if (props.tab.status !== 'idle') connect() })

onUnmounted(() => {
  generation++
  unlistenClosed?.()
  if (flushTimer) clearTimeout(flushTimer)
  invoke('rdp_close', { tabId: props.tab.id }).catch(() => {})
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

.rdp-toolbar__host,
.rdp-toolbar__size {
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
  min-width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.rdp-btn--text { padding: 0 8px; font-size: 11px; }
.rdp-btn:hover         { color: var(--text-primary); background: var(--bg-hover); }
.rdp-btn--danger:hover { color: var(--color-danger); }

.rdp-body {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: #000;
}

/* Remote desktop: 1:1 when it fits, scaled down keeping the aspect otherwise */
.rdp-screen {
  max-width: 100%;
  max-height: 100%;
  outline: none;
  image-rendering: auto;
}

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

.rdp-spinner {
  width: 28px;
  height: 28px;
  border: 2px solid var(--border-default);
  border-top-color: var(--type-rdp-text, #a78bfa);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }

.rdp-state--error { color: var(--color-danger); }
.rdp-error-msg    { color: var(--text-secondary); font-size: 12px; white-space: pre-wrap; word-break: break-word; }
.rdp-state--idle  { color: var(--text-muted); }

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

.mono { font-family: var(--font-mono); }
</style>
