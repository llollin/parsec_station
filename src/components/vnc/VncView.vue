<template>
  <div class="vnc-view">
    <div class="vnc-toolbar">
      <div class="vnc-toolbar__left">
        <span class="vnc-dot" :class="`dot--${tab.status}`" />
        <span class="vnc-toolbar__name">{{ tab.title }}</span>
        <span class="vnc-toolbar__host mono">{{ tab.host }}:{{ tab.port }}</span>
        <span class="vnc-badge">VNC</span>
        <span v-if="desktop.width" class="vnc-toolbar__size mono">{{ desktop.width }} × {{ desktop.height }}</span>
      </div>
      <div class="vnc-toolbar__right">
        <button
          v-if="tab.status === 'connected'"
          class="vnc-btn vnc-btn--text"
          :title="t('rdp.sendCad')"
          @click="sendCtrlAltDel"
        >
          Ctrl+Alt+Del
        </button>
        <button
          v-if="tab.status === 'connected'"
          class="vnc-btn"
          :class="{ 'vnc-btn--on': viewOnly }"
          :title="t('vnc.viewOnly')"
          @click="toggleViewOnly"
        >
          <EyeIcon :size="13" />
        </button>
        <div class="vnc-toolbar__sep" />
        <button
          v-if="tab.status === 'connected' || tab.status === 'connecting'"
          class="vnc-btn vnc-btn--danger"
          :title="t('common.disconnect')"
          @click="disconnect"
        >
          <UnplugIcon :size="13" />
        </button>
        <button v-else class="vnc-btn" :title="t('common.reconnect')" @click="retryNow">
          <RefreshCwIcon :size="13" />
        </button>
        <button class="vnc-btn" :title="t('common.closeTab')" @click="tabs.close(tab.id)">
          <XIcon :size="13" />
        </button>
      </div>
    </div>

    <div ref="bodyEl" class="vnc-body">
      <canvas
        v-show="tab.status === 'connected'"
        ref="canvasEl"
        class="vnc-screen"
        tabindex="0"
        :style="{ cursor }"
        @mousemove="onPointer"
        @mousedown="onButton($event, true)"
        @mouseup="onButton($event, false)"
        @wheel.prevent="onWheel"
        @contextmenu.prevent
        @keydown="onKey($event, true)"
        @keyup="onKey($event, false)"
        @blur="releaseKeys"
      />

      <div v-if="tab.status === 'connecting' && !askPassword" class="vnc-state">
        <div class="vnc-spinner" />
        <p class="vnc-state__title">{{ t('rdp.connecting') }}</p>
        <p class="vnc-state__sub"><strong>{{ tab.host }}:{{ tab.port }}</strong></p>
      </div>

      <form v-else-if="askPassword" class="vnc-state vnc-auth" @submit.prevent="submitPassword">
        <KeyIcon :size="28" />
        <p class="vnc-state__title">{{ wrongPassword ? t('vnc.wrongPassword') : t('vnc.passwordNeeded', { host: tab.host }) }}</p>
        <input
          ref="passwordEl"
          v-model="passwordInput"
          class="vnc-auth__input"
          type="password"
          autocomplete="off"
          :placeholder="t('common.password')"
        />
        <label v-if="canSavePassword" class="vnc-save-password">
          <input v-model="savePassword" type="checkbox" />
          {{ t('common.savePassword') }}
        </label>
        <div class="vnc-auth__actions">
          <button type="button" class="vnc-auth__cancel" @click="cancelPassword">{{ t('common.cancel') }}</button>
          <button type="submit" class="vnc-retry-btn" :disabled="!passwordInput">
            <LogInIcon :size="13" /> {{ t('common.connect') }}
          </button>
        </div>
      </form>

      <div v-else-if="tab.status === 'error'" class="vnc-state vnc-state--error">
        <AlertCircleIcon :size="40" />
        <p class="vnc-state__title">{{ t('terminal.connectionFailed') }}</p>
        <p class="vnc-state__sub vnc-error-msg">{{ errorMsg }}</p>
        <RetryCountdown :countdown="countdown" @cancel="cancel" />
        <button class="vnc-retry-btn" @click="retryNow">
          <RefreshCwIcon :size="13" /> {{ t('common.retry') }}
        </button>
      </div>

      <div v-else-if="tab.status === 'idle'" class="vnc-state vnc-state--idle">
        <MonitorIcon :size="48" />
        <p class="vnc-state__title">{{ t('rdp.sessionEnded') }}</p>
        <p class="vnc-state__sub">{{ t('rdp.closedBy', { host: tab.host }) }}</p>
        <button class="vnc-retry-btn" @click="retryNow">
          <PlayIcon :size="13" /> {{ t('common.reconnect') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import RetryCountdown from '@/components/common/RetryCountdown.vue'
import { useReconnect } from '@/composables/useReconnect'
import { computed, ref, reactive, onMounted, onUnmounted, nextTick } from 'vue'
import { Channel, invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import {
  MonitorIcon, UnplugIcon, RefreshCwIcon, XIcon, AlertCircleIcon, PlayIcon, KeyIcon, LogInIcon, EyeIcon,
} from 'lucide-vue-next'
import type { Tab } from '@/types'
import { useTabsStore } from '@/stores/tabs'
import { useSessionsStore } from '@/stores/sessions'
import { backendError } from '@/utils/backendError'
import { keysymFor } from '@/utils/keysym'
import { useI18n } from 'vue-i18n'

const props    = defineProps<{ tab: Tab }>()
const tabs     = useTabsStore()
const sessions = useSessionsStore()
const { t } = useI18n()

const isTauri  = '__TAURI_INTERNALS__' in window
const bodyEl   = ref<HTMLDivElement>()
const canvasEl = ref<HTMLCanvasElement>()
const errorMsg = ref('')
const cursor   = ref('default')
const desktop  = reactive({ width: 0, height: 0 })
const viewOnly = ref(false)

const askPassword   = ref(false)
const wrongPassword = ref(false)
const passwordInput = ref('')
const savePassword = ref(false)
const canSavePassword = computed(() => sessions.allSessions.some(s => s.id === props.tab.sessionId))
const passwordEl    = ref<HTMLInputElement>()

let unlistenClosed: UnlistenFn | null = null

function setStatus(status: Tab['status']) {
  tabs.setStatus(props.tab.id, status)
}

// ── Screen ─────────────────────────────────────────────────────────────────
// Binary messages from the backend: a tag byte, then u16 LE fields

const MSG_FRAME = 1, MSG_POINTER = 2, MSG_RESIZE = 5, MSG_COPY = 6

function onMessage(buf: ArrayBuffer) {
  const view = new DataView(buf)
  const u16 = (offset: number) => view.getUint16(offset, true)
  const canvas = canvasEl.value
  const ctx = canvas?.getContext('2d')
  switch (view.getUint8(0)) {
    case MSG_FRAME: {
      const w = u16(5), h = u16(7)
      if (w && h) ctx?.putImageData(new ImageData(new Uint8ClampedArray(buf, 9, w * h * 4), w, h), u16(1), u16(3))
      break
    }
    case MSG_COPY: {
      const [dx, dy, w, h, sx, sy] = [1, 3, 5, 7, 9, 11].map(u16)
      if (canvas && w && h) ctx?.drawImage(canvas, sx, sy, w, h, dx, dy, w, h)
      break
    }
    case MSG_RESIZE:
      desktop.width = u16(1)
      desktop.height = u16(3)
      if (canvas) {
        canvas.width = desktop.width
        canvas.height = desktop.height
      }
      break
    case MSG_POINTER:
      cursor.value = pointerCss(buf, u16(1), u16(3), u16(5), u16(7))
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

async function connect(attempt?: { password: string; save: boolean }) {
  if (!isTauri) return
  const current = ++generation
  // Edits made to the session since the last attempt (password, host…) apply now
  tabs.syncFromSession(props.tab.id)
  setStatus('connecting')
  errorMsg.value = ''
  unlistenClosed?.()
  const off = await listen<string | null>(`vnc_closed_${props.tab.id}`, (e) => {
    if (current !== generation) return
    generation++
    releaseKeys()
    if (e.payload) {
      errorMsg.value = backendError(e.payload)
      setStatus('error')
      schedule()
    } else {
      cancel()
      setStatus('idle')
    }
  })

  if (current !== generation) { off(); return }
  unlistenClosed = off
  const frames = new Channel<ArrayBuffer>()
  frames.onmessage = onMessage
  try {
    await invoke('vnc_open', {
      tabId: props.tab.id,
      config: { host: props.tab.host, port: props.tab.port, password: attempt?.password ?? props.tab.password ?? '', viewOnly: viewOnly.value },
      frames,
    })
    if (current !== generation) {
      if (props.tab.status === 'idle' || !tabs.tabs.includes(props.tab)) {
        await invoke('vnc_close', { tabId: props.tab.id }).catch(() => {})
      }
      return
    }
    if (attempt) {
      props.tab.password = attempt.password
      if (attempt.save) sessions.updateSession(props.tab.sessionId, { password: attempt.password })
    }
    cancel()
    setStatus('connected')
    await nextTick()
    if (props.tab.isActive) canvasEl.value?.focus()
  } catch (err) {
    if (current !== generation) return
    unlistenClosed?.()
    unlistenClosed = null
    const msg = String(err)
    // The server wants a password we don't have (or the saved one is wrong): ask for it
    if (msg === 'VNC_PASSWORD' || msg === 'VNC_WRONG_PASSWORD') {
      cancel()
      wrongPassword.value = msg === 'VNC_WRONG_PASSWORD'
      passwordInput.value = ''
      savePassword.value = false
      askPassword.value = true
      await nextTick()
      if (props.tab.isActive) passwordEl.value?.focus()
      return
    }
    errorMsg.value = backendError(msg)
    setStatus('error')
    failed()
  }
}

function submitPassword() {
  if (!passwordInput.value) return
  const attempt = { password: passwordInput.value, save: canSavePassword.value && savePassword.value }
  passwordInput.value = ''
  askPassword.value = false
  void connect(attempt)
}

function cancelPassword() {
  askPassword.value = false
  errorMsg.value = t('vnc.noPassword')
  setStatus('error')
}

async function disconnect() {
  generation++
  cancel()
  askPassword.value = false
  passwordInput.value = ''
  unlistenClosed?.()
  unlistenClosed = null
  releaseKeys()
  setStatus('idle')
  await invoke('vnc_close', { tabId: props.tab.id }).catch(() => {})
}

/** Reconnects: the server learns about view-only mode only at connection time */
function toggleViewOnly() {
  viewOnly.value = !viewOnly.value
  releaseKeys()
  void invoke('vnc_close', { tabId: props.tab.id }).catch(() => {}).then(() => connect())
}

// ── Input ──────────────────────────────────────────────────────────────────

type InputOp =
  | { t: 'key'; keysym: number; down: boolean }
  | { t: 'pointer'; x: number; y: number; buttons: number }

let pending: InputOp[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null
// Batches go out one after another so the server sees input in order
let sending: Promise<unknown> = Promise.resolve()

function queueInput(op: InputOp) {
  if (props.tab.status !== 'connected' || viewOnly.value) return
  // Only the latest position of a run of moves matters
  const last = pending.at(-1)
  if (op.t === 'pointer' && last?.t === 'pointer' && last.buttons === op.buttons) pending[pending.length - 1] = op
  else pending.push(op)
  flushTimer ??= setTimeout(flushInput, op.t === 'pointer' ? 8 : 0)
}

function flushInput() {
  flushTimer = null
  const ops = pending
  pending = []
  sending = sending.then(() => invoke('vnc_input', { tabId: props.tab.id, ops }).catch(() => {}))
}

/** RFB button mask: bit 0 left, 1 middle, 2 right, 3/4 wheel up/down */
let buttons = 0
const BUTTON_BITS = [1, 2, 4]
let lastPos = { x: 0, y: 0 }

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

function onPointer(e: MouseEvent) {
  lastPos = remotePos(e)
  queueInput({ t: 'pointer', ...lastPos, buttons })
}

function onButton(e: MouseEvent, down: boolean) {
  if (down) canvasEl.value?.focus()
  e.preventDefault()
  const bit = BUTTON_BITS[e.button]
  if (bit === undefined) return
  buttons = down ? buttons | bit : buttons & ~bit
  lastPos = remotePos(e)
  queueInput({ t: 'pointer', ...lastPos, buttons })
}

/** A wheel notch is a press and release of button 4 (up) or 5 (down) */
function onWheel(e: WheelEvent) {
  if (!e.deltaY) return
  const bit = e.deltaY < 0 ? 8 : 16
  queueInput({ t: 'pointer', ...lastPos, buttons: buttons | bit })
  queueInput({ t: 'pointer', ...lastPos, buttons })
}

/** Keysym sent for each held physical key — the release must match the press */
const held = new Map<string, number>()

function onKey(e: KeyboardEvent, down: boolean) {
  // Ctrl+Tab switches Parsec tabs, F11 toggles full screen — leave them to the app
  if ((e.ctrlKey && e.code === 'Tab') || e.code === 'F11') return
  e.preventDefault()
  e.stopPropagation()
  const id = e.code || e.key
  if (down) {
    const keysym = held.get(id) ?? keysymFor(e)
    if (keysym === undefined) return
    held.set(id, keysym)
    queueInput({ t: 'key', keysym, down: true })
  } else {
    const keysym = held.get(id) ?? keysymFor(e)
    held.delete(id)
    if (keysym !== undefined) queueInput({ t: 'key', keysym, down: false })
  }
}

/** Focus left the screen: don't leave keys or buttons stuck down on the server */
function releaseKeys() {
  for (const keysym of held.values()) queueInput({ t: 'key', keysym, down: false })
  held.clear()
  if (buttons) {
    buttons = 0
    queueInput({ t: 'pointer', ...lastPos, buttons })
  }
}

function sendCtrlAltDel() {
  const keys = [0xffe3, 0xffe9, 0xffff]
  for (const keysym of keys) queueInput({ t: 'key', keysym, down: true })
  for (const keysym of keys.reverse()) queueInput({ t: 'key', keysym, down: false })
  canvasEl.value?.focus()
}

// ── Lifecycle ──────────────────────────────────────────────────────────────

onMounted(() => { if (props.tab.status !== 'idle') connect() })

onUnmounted(() => {
  generation++
  unlistenClosed?.()
  if (flushTimer) clearTimeout(flushTimer)
  invoke('vnc_close', { tabId: props.tab.id }).catch(() => {})
})
</script>

<style scoped>
.vnc-save-password {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
  font-size: 12px;
}

.vnc-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-terminal);
  position: absolute;
  inset: 0;
}

.vnc-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 34px;
  padding: 0 10px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.vnc-toolbar__left,
.vnc-toolbar__right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.vnc-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
.dot--connected  { background: var(--status-connected); box-shadow: 0 0 5px var(--status-connected); }
.dot--connecting { background: var(--status-connecting); animation: pulse-dot 1.2s infinite; }
.dot--error      { background: var(--status-error); }
.dot--idle       { background: var(--status-idle); }

.vnc-toolbar__name { font-size: 12px; font-weight: 600; color: var(--text-primary); }
.vnc-toolbar__host,
.vnc-toolbar__size { font-size: 11px; color: var(--text-muted); }

.vnc-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  letter-spacing: .04em;
  background: var(--type-vnc-bg);
  color: var(--type-vnc-text);
}

.vnc-toolbar__sep { width: 1px; height: 16px; background: var(--border-default); margin: 0 2px; }

.vnc-btn {
  min-width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.vnc-btn--text { padding: 0 8px; font-size: 11px; }
.vnc-btn:hover         { color: var(--text-primary); background: var(--bg-hover); }
.vnc-btn--danger:hover { color: var(--color-danger); }
.vnc-btn--on           { color: var(--type-vnc-text); background: var(--type-vnc-bg); }

.vnc-body {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: #000;
}

/* Remote desktop: 1:1 when it fits, scaled down keeping the aspect otherwise */
.vnc-screen { max-width: 100%; max-height: 100%; outline: none; }

.vnc-state {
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
.vnc-state__title { font-size: 16px; font-weight: 600; color: var(--text-primary); }
.vnc-state__sub { font-size: 13px; color: var(--text-muted); margin-top: -6px; }

.vnc-spinner {
  width: 28px;
  height: 28px;
  border: 2px solid var(--border-default);
  border-top-color: var(--type-vnc-text);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.vnc-state--error { color: var(--color-danger); }
.vnc-error-msg    { color: var(--text-secondary); font-size: 12px; white-space: pre-wrap; word-break: break-word; }
.vnc-state--idle  { color: var(--text-muted); }

.vnc-auth { color: var(--type-vnc-text); max-width: 320px; }
.vnc-auth__input {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  background: var(--bg-app);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  color: var(--text-primary);
  font-size: 13px;
}
.vnc-auth__input:focus { outline: none; border-color: var(--accent-blue); }
.vnc-auth__actions { display: flex; gap: 8px; }
.vnc-auth__cancel {
  padding: 7px 14px;
  border-radius: var(--r-sm);
  color: var(--text-secondary);
  font-size: 13px;
}
.vnc-auth__cancel:hover { background: var(--bg-hover); color: var(--text-primary); }

.vnc-retry-btn {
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
.vnc-retry-btn:hover:not(:disabled) { opacity: 0.85; }
.vnc-retry-btn:disabled { opacity: .5; }

.mono { font-family: var(--font-mono); }
</style>
