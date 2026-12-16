<template>
  <div class="terminal-view" @keydown.stop>
    <!-- Toolbar -->
    <div class="term-toolbar">
      <div class="term-toolbar__left">
        <span class="term-toolbar__status-dot" :class="`dot--${tab.status}`" />
        <span class="term-toolbar__session">{{ tab.title }}</span>
        <span class="term-toolbar__host mono">{{ hostLabel }}</span>
        <span
          v-if="forwards.length"
          class="term-forwards"
          :class="{ 'term-forwards--warn': failedForwards }"
          :title="forwardsTitle"
        >
          <ArrowLeftRightIcon :size="11" />
          {{ forwards.length - failedForwards }}/{{ forwards.length }}
        </span>
      </div>
      <div class="term-toolbar__right">
        <button v-if="isSsh" class="term-btn" :title="t('mode.openSftp')" @click="tabs.openAlternate(tab.id)">
          <FolderOpenIcon :size="13" />
        </button>
        <div v-if="isSsh" class="term-toolbar__sep" />
        <button
          class="term-btn"
          :class="{ 'term-btn--active': log.enabled.value }"
          :title="log.enabled.value ? t('log.on', { path: log.path.value ?? '' }) : t('log.off')"
          @click="toggleLog"
        >
          <FileTextIcon :size="13" />
        </button>
        <button class="term-btn" :title="t('terminal.copy')" @click="copySelection">
          <CopyIcon :size="13" />
        </button>
        <button class="term-btn" :title="t('terminal.paste')" @click="paste">
          <ClipboardIcon :size="13" />
        </button>
        <button class="term-btn" :class="{ 'term-btn--active': searchOpen }" :title="t('terminal.find')" @click="toggleSearch">
          <SearchIcon :size="13" />
        </button>
        <button class="term-btn" :title="t('terminal.clear')" @click="clearTerminal">
          <EraserIcon :size="13" />
        </button>
        <div class="term-toolbar__sep" />
        <button class="term-btn" :title="t('terminal.fontSmaller')" @click="changeFontSize(-1)">
          <MinusSquareIcon :size="13" />
        </button>
        <span class="term-toolbar__fontsize">{{ fontSize }}px</span>
        <button class="term-btn" :title="t('terminal.fontBigger')" @click="changeFontSize(1)">
          <PlusSquareIcon :size="13" />
        </button>
        <div class="term-toolbar__sep" />
        <button
          class="term-btn term-btn--danger"
          :title="t('common.disconnect')"
          @click="disconnect"
        >
          <UnplugIcon :size="13" />
        </button>
        <button class="term-btn" :title="t('common.reconnect')" @click="reconnect()" v-if="tab.status === 'error'">
          <RefreshCwIcon :size="13" />
        </button>
      </div>
    </div>

    <!-- Content -->
    <div class="term-content" ref="contentEl">
      <!-- Find bar -->
      <div v-if="searchOpen" class="term-search">
        <SearchIcon :size="12" class="term-search__icon" />
        <input
          ref="searchInput"
          v-model="searchQuery"
          class="term-search__input"
          :placeholder="t('terminal.findPlaceholder')"
          spellcheck="false"
          @input="findNext(true)"
          @keydown.enter.exact.prevent="findNext()"
          @keydown.shift.enter.prevent="findPrevious"
          @keydown.escape.prevent="closeSearch"
        />
        <span class="term-search__count" :class="{ 'term-search__count--none': searchQuery && !searchResults.total }">
          {{ searchQuery ? (searchResults.total ? `${searchResults.index + 1}/${searchResults.total}` : t('terminal.noResults')) : '' }}
        </span>
        <button
          class="term-search__btn"
          :class="{ 'term-search__btn--on': searchCase }"
          :title="t('terminal.matchCase')"
          @click="searchCase = !searchCase; findNext(true)"
        >Aa</button>
        <button class="term-search__btn" :title="t('terminal.findPrev')" @click="findPrevious"><ChevronUpIcon :size="13" /></button>
        <button class="term-search__btn" :title="t('terminal.findNext')" @click="findNext()"><ChevronDownIcon :size="13" /></button>
        <button class="term-search__btn" :title="t('settings.closeEsc')" @click="closeSearch"><XIcon :size="13" /></button>
      </div>

      <!-- xterm.js container — always mounted so the Terminal instance persists -->
      <div
        ref="termEl"
        class="term-xterm"
        :class="{ 'term-xterm--hidden': tab.status !== 'connected' }"
      />

      <!-- Connecting overlay -->
      <div v-if="tab.status === 'connecting' && !kbdPrompts.length" class="term-overlay term-connecting">
        <div class="term-connecting__spinner" />
        <div class="term-connecting__text">
          <i18n-t :keypath="isSerial ? 'terminal.opening' : 'terminal.connectingTo'" tag="p" class="term-connecting__title" scope="global">
            <template #host><strong>{{ tab.host }}</strong></template>
          </i18n-t>
          <p class="term-connecting__sub">{{ connectingDetails }}</p>
        </div>
      </div>

      <!-- Keyboard-interactive / credentials overlay -->
      <div v-if="kbdPrompts.length" class="term-overlay term-creds" @keydown.stop>
        <div class="cred-box">
          <div class="cred-box__header">
            <KeyIcon :size="15" />
            <span>{{ t('terminal.authTitle', { host: tab.host }) }}</span>
          </div>
          <div class="cred-box__body">
            <div v-for="(p, i) in kbdPrompts" :key="i" class="cred-field">
              <label class="cred-label">{{ backendError(p.prompt).replace(/:?\s*$/, '') }}</label>
              <input
                :ref="el => { if (el && i === 0) (el as HTMLInputElement).focus() }"
                class="cred-input"
                :type="p.echo ? 'text' : 'password'"
                v-model="kbdAnswers[i]"
                @keydown.enter="submitKbd"
              />
            </div>
            <label v-if="canSavePassword" class="cred-save-password">
              <input v-model="savePassword" type="checkbox" />
              {{ t('common.savePassword') }}
            </label>
          </div>
          <div class="cred-box__footer">
            <button class="cred-btn cred-btn--ghost" @click="disconnect">{{ t('common.cancel') }}</button>
            <button class="cred-btn cred-btn--primary" @click="submitKbd">
              <LogInIcon :size="13" /> {{ t('terminal.authenticate') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Error overlay -->
      <div v-if="tab.status === 'error'" class="term-overlay term-error">
        <AlertCircleIcon :size="32" />
        <p class="term-error__msg">{{ errorMsg || t('terminal.connectionFailed') }}</p>
        <template v-if="autoReconnect.secondsLeft !== null">
          <p class="term-error__sub">
            {{ t('terminal.reconnectingIn', { n: autoReconnect.secondsLeft, attempt: autoReconnect.attempt, max: settings.reconnectAttempts }) }}
          </p>
          <div class="term-error__actions">
            <button class="term-error__retry" @click="reconnect()">
              <RefreshCwIcon :size="13" /> {{ t('terminal.reconnectNow') }}
            </button>
            <button class="term-error__cancel" @click="stopAutoReconnect">{{ t('common.cancel') }}</button>
          </div>
        </template>
        <button v-else class="term-error__retry" @click="reconnect()">
          <RefreshCwIcon :size="13" /> {{ isSerial ? t('terminal.reopen') : t('common.reconnect') }}
        </button>
      </div>

      <!-- Mock terminal (browser dev mode — no Electron) -->
      <div v-if="!isTauri && tab.status === 'connected'" class="term-body">
        <div class="term-output">
          <div v-for="(line, i) in mockLines" :key="i" class="term-line" v-html="line" />
          <div class="term-prompt">
            <span class="term-ps1">
              <span class="term-user">{{ tab.username || 'user' }}</span>
              <span class="term-at">@</span>
              <span class="term-host">{{ tab.host }}</span>
              <span class="term-colon">:</span>
              <span class="term-cwd">~</span>
              <span class="term-dollar">$</span>
            </span>
            <span class="term-cursor" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { SearchAddon, type ISearchOptions } from '@xterm/addon-search'
import {
  CopyIcon, ClipboardIcon, MinusSquareIcon, PlusSquareIcon,
  UnplugIcon, AlertCircleIcon, RefreshCwIcon, EraserIcon,
  KeyIcon, LogInIcon, SearchIcon, ChevronUpIcon, ChevronDownIcon, XIcon, ArrowLeftRightIcon,
  FolderOpenIcon, FileTextIcon,
} from 'lucide-vue-next'
import type { Tab } from '@/types'
import { useTabsStore } from '@/stores/tabs'
import { useSessionsStore } from '@/stores/sessions'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'
import { useThemeStore } from '@/stores/theme'
import { xtermTheme } from '@/utils/colorSchemes'
import { buildSshConfig, isSshPasswordPrompt } from '@/utils/sshConfig'
import { OutputHighlighter } from '@/utils/termHighlight'
import { registerTerminal, sendToTerminal } from '@/composables/terminalRegistry'
import { useSessionLog } from '@/composables/sessionLog'
import { notify } from '@/utils/dialogs'
import { isTerminal } from '@/utils/tabKinds'
import { localEchoFor } from '@/utils/localEcho'
import { backendError } from '@/utils/backendError'
import { shellQuote } from '@/utils/path'
import { loadSessionFolders, rememberSessionFolder, forgetSessionFolders } from '@/utils/sessionFolders'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ tab: Tab }>()
const tabs     = useTabsStore()
const sessions = useSessionsStore()
const { settings } = useSettingsStore()
const ui = useUiStore()
const theme = useThemeStore()
const { t } = useI18n()

const termEl    = ref<HTMLElement>()
const contentEl = ref<HTMLElement>()
const fontSize  = ref(settings.fontSize)
const errorMsg  = ref('')
const isTauri   = '__TAURI_INTERNALS__' in window

// SSH has its own commands/events; Telnet and serial share the generic term_* ones
const isSsh    = props.tab.type === 'ssh'
const isSerial = props.tab.type === 'serial'
const isLocal  = props.tab.type === 'local'
const transport = isSsh
  ? { input: 'ssh_send_input', resize: 'ssh_resize', disconnect: 'ssh_disconnect', data: 'ssh_data_', closed: 'ssh_closed_' }
  : { input: 'term_send_input', resize: 'term_resize', disconnect: 'term_disconnect', data: 'term_data_', closed: 'term_closed_' }

const hostLabel = computed(() => {
  const tb = props.tab
  if (isSerial) return `${tb.host} · ${t('terminal.baud', { n: tb.port })}`
  if (isLocal) return tb.host
  return `${tb.username && isSsh ? tb.username + '@' : ''}${tb.host}${tb.type === 'telnet' ? ':' + tb.port : ''}`
})

const connectingDetails = computed(() => {
  const tb = props.tab
  if (isSerial) {
    const o = tb.serialOptions ?? {}
    const parity = (o.parity ?? 'none')[0].toUpperCase()
    return `${t('terminal.baud', { n: tb.port })} · ${o.dataBits ?? 8}${parity}${o.stopBits ?? 1}`
  }
  if (isLocal) return tb.localOptions?.cwd || ''

  const port = t('terminal.portN', { n: tb.port })
  return tb.username && isSsh ? `${t('terminal.asUser', { user: tb.username })} · ${port}` : port
})

// Port forwards reported by ssh_connect
interface ForwardStatus { label: string; ok: boolean; error?: string | null }
const forwards = ref<ForwardStatus[]>([])
const failedForwards = computed(() => forwards.value.filter(f => !f.ok).length)
const forwardsTitle = computed(() =>
  forwards.value.map(f => `${f.ok ? '✓' : '✗'} ${f.label}${f.error ? ` — ${backendError(f.error)}` : ''}`).join('\n'))

// Keyboard-interactive state
const kbdPrompts = ref<{ prompt: string; echo: boolean }[]>([])
const kbdAnswers = ref<string[]>([])
const savePassword = ref(false)
const canSavePassword = computed(() =>
  props.tab.authMode !== 'key' && isSshPasswordPrompt(kbdPrompts.value) &&
  sessions.allSessions.some(s => s.id === props.tab.sessionId),
)
let passwordToSave: string | undefined
/**
 * Password typed in for this connection (not for a jump host or a key). Kept
 * in the tab once it works, so the sidebar's file browser connecting with the
 * same credentials doesn't ask again.
 */
let typedPassword: string | null = null
let shownFiles = false

// ── Session log ────────────────────────────────────────────────────────────
const log = useSessionLog(() => props.tab.title, msg => notify(t('log.failed', { error: msg })))

async function toggleLog() {
  const path = await log.toggle()
  if (path) ui.toast(t('log.started', { path }), 'success')
}

let term: Terminal | null = null
let fitAddon: FitAddon | null = null
let searchAddon: SearchAddon | null = null
let resizeObserver: ResizeObserver | null = null

// Tauri event unlisten functions
let unlistenData: UnlistenFn | null = null
let unlistenClose: UnlistenFn | null = null
let unlistenKbd: UnlistenFn | null = null
let unlistenEcho: UnlistenFn | null = null

// ── Mock lines (browser / no-SSH fallback) ─────────────────────────────────
const mockLines = [
  `<span class="c-dim">Welcome to Ubuntu 22.04.3 LTS (GNU/Linux 5.15.0-91-generic x86_64)</span>`,
  ``,
  `<span class="c-dim">System load:  0.08   Memory usage: 43%   Swap: 0%</span>`,
  ``,
  `<span class="c-dim">Last login: ${new Date().toDateString()} from 10.0.0.5</span>`,
  ``,
  `<span class="c-user">${props.tab.username || 'user'}@${props.tab.host}</span><span class="c-dim">:</span><span class="c-path">~</span><span class="c-dim">$ </span><span class="c-cmd">uptime</span>`,
  `<span class="c-dim"> 14:32:01 up 14 days,  3:07,  1 user,  load average: 0.08, 0.04, 0.01</span>`,
  ``,
  `<span class="c-user">${props.tab.username || 'user'}@${props.tab.host}</span><span class="c-dim">:</span><span class="c-path">~</span><span class="c-dim">$ </span><span class="c-cmd">df -h /</span>`,
  `<span class="c-header">Filesystem      Size  Used Avail Use% Mounted on</span>`,
  `<span class="c-ok">/dev/sda1        50G   17G   31G  35% /</span>`,
  ``,
]

// ── Input ──────────────────────────────────────────────────────────────────

// Tauri runs commands concurrently, so separate invokes per keystroke can reach
// the backend out of order when typing fast. Chain them to keep the byte order.
let inputQueue: Promise<unknown> = Promise.resolve()

// Telnet servers that don't take over echoing (no WILL ECHO) expect the client
// to show what is typed. On until the server says it echoes.
const localEcho = ref(props.tab.type === 'telnet')

function sendInput(data: string) {
  if (localEcho.value && term) {
    const echo = localEchoFor(data)
    if (echo) term.write(echo)
  }
  inputQueue = inputQueue
    .then(() => invoke(transport.input, { tabId: props.tab.id, data }))
    .catch(() => {})
}

// ── xterm.js setup ─────────────────────────────────────────────────────────

function createTerminal() {
  if (!termEl.value) return

  term = new Terminal({
    theme: xtermTheme(theme.active),
    fontFamily:  settings.fontFamily,
    fontSize:    fontSize.value,
    lineHeight:  1.2,
    cursorBlink: settings.cursorBlink,
    cursorStyle: settings.cursorStyle,
    scrollback:  settings.scrollback,
    allowProposedApi: true,
  })

  fitAddon = new FitAddon()
  term.loadAddon(fitAddon)
  term.loadAddon(new WebLinksAddon())
  searchAddon = new SearchAddon()
  term.loadAddon(searchAddon)
  searchAddon.onDidChangeResults(({ resultIndex, resultCount }) => {
    searchResults.value = { index: resultIndex, total: resultCount }
  })
  term.open(termEl.value)
  fitAddon.fit()

  // Track resize
  resizeObserver = new ResizeObserver(() => {
    fitAddon?.fit()
    if (term && props.tab.status === 'connected') {
      invoke(transport.resize, { tabId: props.tab.id, cols: term.cols, rows: term.rows }).catch(() => {})
    }
  })
  resizeObserver.observe(contentEl.value!)

  term.onData((data) => {
    sendInput(data)
    // MultiExec: the same keystrokes go to every other terminal on screen
    if (ui.tileTabs && ui.multiExec) {
      for (const other of tabs.tabs) {
        if (other.id !== props.tab.id && isTerminal(other)) sendToTerminal(other.id, data)
      }
    }
  })

  term.onSelectionChange(() => {
    const sel = term?.getSelection()
    if (settings.copyOnSelect && sel) navigator.clipboard.writeText(sel).catch(() => {})
  })
}

// ── Connect / disconnect ────────────────────────────────────────────────────

function cleanupListeners() {
  unlistenData?.(); unlistenData = null
  unlistenClose?.(); unlistenClose = null
  unlistenKbd?.(); unlistenKbd = null
  unlistenEcho?.(); unlistenEcho = null
}

function openConnection(): Promise<unknown> {
  const t = props.tab
  if (t.type === 'telnet') {
    return invoke('telnet_connect', { tabId: t.id, host: t.host, port: t.port, cols: term!.cols, rows: term!.rows })
  }
  if (isLocal) {
    return invoke('local_connect', {
      tabId: t.id, command: t.host, cwd: t.localOptions?.cwd || null, cols: term!.cols, rows: term!.rows,
    })
  }
  if (isSerial) {
    return invoke('serial_connect', {
      tabId: t.id,
      config: { path: t.host, baudRate: t.port, ...t.serialOptions },
    })
  }
  return invoke<{ forwards: ForwardStatus[] }>('ssh_connect', {
    tabId: t.id,
    config: buildSshConfig(t, { cols: term!.cols, rows: term!.rows, forwards: true }),
  }).then(r => { forwards.value = r.forwards })
}

// ── Folder the shell was in (restored after a reconnect) ───────────────────

const RESTORE_RETRY_MS = 400
/** Time for `cd` to take effect before the folder is remembered again */
const RESTORE_SETTLE_MS = 1500
/** How often the sidebar-like follower keeps the shell's folder up to date */
const REMEMBER_INTERVAL_MS = 5000
let rememberTimer: ReturnType<typeof setInterval> | null = null

/** A reconnect must not be reported as the shell's folder to the sidebar follower */
let restoringFolder = false
/** Set by the data listener: the fresh shell has said something (a prompt, a banner) */
let outputSinceConnect = false
/** A folder is only put back on a reconnect, not on the tab's first connection */
let connectCount = 0

/** Remembers where the remote shell is, so a dropped session can be resumed there. */
async function rememberShellFolder() {
  if (!isSsh || restoringFolder || !term) return
  const cwd = await invoke<string | null>('terminal_cwd', { tabId: props.tab.id }).catch(() => null)
  if (cwd) rememberSessionFolder(props.tab.id, 'shell', cwd)
}

/**
 * Types `cd <folder>` into the fresh shell of a reconnected session. Returns
 * false when the folder can't be recovered (login banner not shown yet, the
 * terminal is running something full-screen…); the caller asks again later.
 */
function restoreShellFolder(): boolean {
  const saved = loadSessionFolders(props.tab.id).shell
  if (!isSsh || !settings.restoreFolder || !saved || !term) return false
  // Nothing to type into until the shell has printed its prompt
  if (!outputSinceConnect) return false
  // …and not while a full-screen program (vim, htop) owns the terminal
  if (term.buffer.active.type !== 'normal') return false
  restoringFolder = true
  term.write(`\x1b[2m── ${t('terminal.restoreFolder', { path: saved })} ──\x1b[0m\r\n`)
  sendInput(`cd ${shellQuote(saved)}\r`)
  setTimeout(() => { restoringFolder = false }, RESTORE_SETTLE_MS)
  return true
}

/** Give the login banner a moment, then try again a few times. */
let restoreTimer: ReturnType<typeof setInterval> | null = null

function scheduleFolderRestore() {
  let tries = 0
  if (restoreTimer) clearInterval(restoreTimer)
  restoreTimer = setInterval(() => {
    tries += 1
    if (props.tab.status !== 'connected' || tries > 20 || restoreShellFolder()) {
      if (restoreTimer) clearInterval(restoreTimer)
      restoreTimer = null
    }
  }, RESTORE_RETRY_MS)
}

/** Keeps the shell's folder up to date while the tab is connected. */
function startRememberingFolder() {
  if (rememberTimer) return
  rememberTimer = setInterval(() => { void rememberShellFolder() }, REMEMBER_INTERVAL_MS)
}

function stopRememberingFolder() {
  if (rememberTimer) clearInterval(rememberTimer)
  rememberTimer = null
  if (restoreTimer) clearInterval(restoreTimer)
  restoreTimer = null
}

// ── Auto-reconnect after a dropped connection ──────────────────────────────

const RECONNECT_DELAYS = [2, 5, 10, 20, 30]

const autoReconnect = ref<{ attempt: number; secondsLeft: number | null }>({ attempt: 0, secondsLeft: null })
let reconnectTimer: ReturnType<typeof setInterval> | null = null

function stopAutoReconnect() {
  if (reconnectTimer) clearInterval(reconnectTimer)
  reconnectTimer = null
  autoReconnect.value = { attempt: 0, secondsLeft: null }
}

/** Schedules the next attempt; returns false when auto-reconnect is off or exhausted. */
function scheduleReconnect(): boolean {
  if (!settings.autoReconnect || autoReconnect.value.attempt >= settings.reconnectAttempts) {
    stopAutoReconnect()
    return false
  }
  const attempt = autoReconnect.value.attempt + 1
  let left = RECONNECT_DELAYS[Math.min(attempt - 1, RECONNECT_DELAYS.length - 1)]
  autoReconnect.value = { attempt, secondsLeft: left }
  if (reconnectTimer) clearInterval(reconnectTimer)
  reconnectTimer = setInterval(() => {
    left -= 1
    autoReconnect.value.secondsLeft = left
    if (left <= 0) {
      clearInterval(reconnectTimer!)
      reconnectTimer = null
      reconnect(true)
    }
  }, 1000)
  return true
}

async function connect() {
  if (!isTauri || !term) return
  // Edits made to the session since the last attempt (password, host…) apply now
  tabs.syncFromSession(props.tab.id)
  passwordToSave = undefined
  typedPassword = null

  // Where the shell is now is remembered before this connection replaces it
  await rememberShellFolder()
  stopRememberingFolder()

  tabs.setStatus(props.tab.id, 'connecting')
  errorMsg.value = ''

  // Register listeners before calling connect so no events are missed
  // A fresh highlighter per connection: escape-sequence state must not leak across
  const highlighter = new OutputHighlighter()
  outputSinceConnect = false
  unlistenData = await listen<string>(`${transport.data}${props.tab.id}`, (e) => {
    if (!term) return
    outputSinceConnect = true
    // Full-screen programs (vim, mc, htop) use the alternate screen — leave them be
    const enabled = settings.highlightOutput && term.buffer.active.type === 'normal'
    term.write(highlighter.process(e.payload, enabled))
    log.write(e.payload)
  })
  unlistenClose = await listen<{ lost: boolean; message?: string | null }>(`${transport.closed}${props.tab.id}`, (e) => {
    cleanupListeners()
    forwards.value = []
    tabs.setStatus(props.tab.id, 'error')
    sessions.setSessionStatus(props.tab.sessionId, 'error')
    const { lost, message } = e.payload
    if (lost) {
      const what = isSerial ? t('terminal.serialDisconnected') : t('terminal.connectionLost')
      errorMsg.value = message && message !== 'Connection lost' ? `${what}: ${backendError(message)}` : what
      scheduleReconnect()
    } else if (isLocal && message?.endsWith('(exit code 0)')) {
      // `exit` in a local shell: nothing to look at, close the tab like a console window
      tabs.close(props.tab.id)
    } else {
      // The remote side ended the session on purpose (logout, exit) — don't fight it
      errorMsg.value = message ? backendError(message) : (isSerial ? t('terminal.serialClosed') : t('terminal.remoteClosed'))
    }
  })
  if (props.tab.type === 'telnet') {
    localEcho.value = true // renegotiated on every connection
    unlistenEcho = await listen<boolean>(`term_echo_${props.tab.id}`, (e) => {
      localEcho.value = !e.payload
    })
  }
  if (isSsh) {
    unlistenKbd = await listen<{ prompts: { prompt: string; echo: boolean }[] }>(
      `ssh_keyboard_${props.tab.id}`,
      (e) => {
        kbdPrompts.value = e.payload.prompts
        kbdAnswers.value = e.payload.prompts.map(() => '')
        savePassword.value = false
      },
    )
  }

  try {
    await openConnection()
    if (passwordToSave) {
      sessions.updateSession(props.tab.sessionId, { password: passwordToSave })
      props.tab.password = passwordToSave
    }
    passwordToSave = undefined

    stopAutoReconnect()
    if (typedPassword && props.tab.authMode !== 'key') props.tab.password = typedPassword
    typedPassword = null
    // Like MobaXterm: the server's files appear next to a new SSH terminal
    // (once per tab — reconnects leave the sidebar as the user set it)
    if (isSsh && !shownFiles && settings.autoShowFiles && props.tab.isActive) ui.showFileBrowser()
    shownFiles = true
    tabs.setStatus(props.tab.id, 'connected')
    sessions.setSessionStatus(props.tab.sessionId, 'connected')
    // Back to the folder of the previous session of this tab, once the shell is ready
    if (isSsh && connectCount > 0) scheduleFolderRestore()
    connectCount += 1
    if (isSsh) startRememberingFolder()
    await nextTick()
    fitAddon?.fit()
    // The size may have changed while disconnected
    if (term) invoke(transport.resize, { tabId: props.tab.id, cols: term.cols, rows: term.rows }).catch(() => {})
    term?.focus()
  } catch (err) {
    passwordToSave = undefined
    cleanupListeners()
    kbdPrompts.value = []
    tabs.setStatus(props.tab.id, 'error')
    sessions.setSessionStatus(props.tab.sessionId, 'error')
    errorMsg.value = backendError(err) || t('terminal.connectionFailed')
    // Keep retrying only while recovering from a dropped connection
    if (autoReconnect.value.attempt > 0) scheduleReconnect()
  }
}

/** `auto` keeps the retry counter going; a manual reconnect starts fresh. */
async function reconnect(auto = false) {
  if (!auto) stopAutoReconnect()
  else if (reconnectTimer) { clearInterval(reconnectTimer); reconnectTimer = null }
  autoReconnect.value.secondsLeft = null
  cleanupListeners()
  // Keep the old output, mark where the new session starts
  term?.write(`\r\n\x1b[2m── ${t('terminal.reconnectingMark')} ──\x1b[0m\r\n`)
  await connect()
}

async function submitKbd() {
  const answers = [...kbdAnswers.value]
  passwordToSave = canSavePassword.value && savePassword.value ? answers[0] : undefined
  const [only] = kbdPrompts.value
  // "[jump host …] Password…" belongs to the jump host
  typedPassword = kbdPrompts.value.length === 1 && !only.echo && /password|пароль/i.test(only.prompt) && !only.prompt.startsWith('[')
    ? answers[0] : null
  kbdPrompts.value = []
  kbdAnswers.value = []
  await invoke('ssh_keyboard_response', { tabId: props.tab.id, answers })
}

async function disconnect() {
  passwordToSave = undefined
  stopAutoReconnect()
  cleanupListeners()
  await invoke(transport.disconnect, { tabId: props.tab.id }).catch(() => {})
  kbdPrompts.value = []
  kbdAnswers.value = []
  sessions.setSessionStatus(props.tab.sessionId, 'idle')
  tabs.close(props.tab.id)
}

// ── Find in terminal ────────────────────────────────────────────────────────

const searchOpen    = ref(false)
const searchQuery   = ref('')
const searchCase    = ref(false)
const searchResults = ref({ index: -1, total: 0 })
const searchInput   = ref<HTMLInputElement>()

function searchOptions(incremental = false): ISearchOptions {
  return {
    caseSensitive: searchCase.value,
    incremental,
    // Decorations are required for onDidChangeResults (match counter)
    decorations: {
      matchBackground: '#4d3d12',
      matchBorder: '#9e7616',
      matchOverviewRuler: '#d29922',
      activeMatchBackground: '#d29922',
      activeMatchBorder: '#f0b72f',
      activeMatchColorOverviewRuler: '#f0b72f',
    },
  }
}

function findNext(incremental = false) {
  if (!searchAddon) return
  if (!searchQuery.value) {
    searchAddon.clearDecorations()
    searchResults.value = { index: -1, total: 0 }
    return
  }
  searchAddon.findNext(searchQuery.value, searchOptions(incremental))
}

function findPrevious() {
  if (searchAddon && searchQuery.value) searchAddon.findPrevious(searchQuery.value, searchOptions())
}

function openSearch() {
  searchOpen.value = true
  // Prefill with the terminal selection, like most editors do
  const sel = term?.getSelection()
  if (sel && !sel.includes('\n')) searchQuery.value = sel
  nextTick(() => {
    searchInput.value?.focus()
    searchInput.value?.select()
    if (searchQuery.value) findNext(true)
  })
}

function closeSearch() {
  searchOpen.value = false
  searchAddon?.clearDecorations()
  searchResults.value = { index: -1, total: 0 }
  term?.focus()
}

function toggleSearch() {
  searchOpen.value ? closeSearch() : openSearch()
}

// Capture phase: xterm would otherwise swallow the keystroke
function onFindHotkey(e: KeyboardEvent) {
  if (!props.tab.isActive || !e.ctrlKey || !e.shiftKey || e.altKey) return
  if (e.code !== 'KeyF') return // physical key — works in any keyboard layout
  e.preventDefault()
  e.stopPropagation()
  openSearch()
}

// ── Toolbar actions ─────────────────────────────────────────────────────────

function copySelection() {
  if (!term) return
  const sel = term.getSelection()
  if (sel) navigator.clipboard.writeText(sel)
}

async function paste() {
  if (!term || !isTauri) return
  const text = await navigator.clipboard.readText()
  sendInput(text)
}

function clearTerminal() {
  term?.clear()
}

function changeFontSize(delta: number) {
  fontSize.value = Math.max(9, Math.min(24, fontSize.value + delta))
  if (term) {
    term.options.fontSize = fontSize.value
    fitAddon?.fit()
  }
}

// ── Lifecycle ───────────────────────────────────────────────────────────────

// Lets macros type into this terminal
let unregisterTerminal: (() => void) | null = null

onMounted(async () => {
  window.addEventListener('keydown', onFindHotkey, true)
  unregisterTerminal = registerTerminal(props.tab.id, sendInput)
  if (isTauri) {
    createTerminal()
    await connect()
  } else {
    // Browser dev mode — simulate connection after a short delay
    setTimeout(() => tabs.setStatus(props.tab.id, 'connected'), 800)
  }
})

onUnmounted(() => {
  passwordToSave = undefined
  log.close()
  unregisterTerminal?.()
  stopAutoReconnect()
  stopRememberingFolder()
  window.removeEventListener('keydown', onFindHotkey, true)
  resizeObserver?.disconnect()
  cleanupListeners()
  invoke(transport.disconnect, { tabId: props.tab.id }).catch(() => {})
  // The tab is gone: its folder means nothing to the next one (ids are unique)
  forgetSessionFolders(props.tab.id)
  term?.dispose()
  term = null
})

// Apply settings changes to the running terminal
watch(
  () => ({ ...settings }),
  (now, before) => {
    if (!term) return
    term.options.fontFamily  = now.fontFamily
    term.options.cursorBlink = now.cursorBlink
    term.options.cursorStyle = now.cursorStyle
    term.options.scrollback  = now.scrollback
    if (now.fontSize !== before.fontSize) fontSize.value = now.fontSize
    term.options.fontSize = fontSize.value
    nextTick(() => fitAddon?.fit())
  },
)

watch(() => theme.active, (scheme) => {
  if (term) term.options.theme = xtermTheme(scheme)
})

// Re-fit when this tab becomes visible (active, or shown in a tile)
watch(
  () => props.tab.isActive || ui.tileTabs,
  (active) => {
    if (active && props.tab.status === 'connected') {
      nextTick(() => {
        fitAddon?.fit()
        term?.focus()
      })
    }
  },
)
</script>

<style scoped>
.terminal-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-terminal);
  position: absolute;
  inset: 0;
}

/* Find bar */
.term-search {
  position: absolute;
  top: 8px;
  right: 16px;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  box-shadow: 0 6px 20px rgba(0, 0, 0, .35);
}
.term-search__icon { color: var(--text-muted); margin: 0 2px; }
.term-search__input {
  width: 180px;
  height: 24px;
  padding: 0 6px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-xs);
  font-size: 12px;
  font-family: var(--font-mono);
  color: var(--text-primary);
}
.term-search__input:focus { outline: none; border-color: var(--accent-blue); }
.term-search__count {
  min-width: 58px;
  font-size: 11px;
  color: var(--text-secondary);
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.term-search__count--none { color: var(--color-danger); }
.term-search__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 22px;
  padding: 0 4px;
  border-radius: var(--r-xs);
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
}
.term-search__btn:hover { color: var(--text-primary); background: var(--bg-hover); }
.term-search__btn--on { color: var(--accent-blue); background: var(--accent-blue-glow, var(--bg-hover)); }

/* Port forwards indicator */
.term-forwards {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 8px;
  font-size: 10px;
  font-weight: 600;
  color: var(--color-success);
  background: var(--bg-elevated);
  cursor: default;
}
.term-forwards--warn { color: var(--color-warning); }

/* Toolbar */
.term-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 34px;
  padding: 0 10px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
  z-index: 1;
}

.term-toolbar__left,
.term-toolbar__right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.term-toolbar__status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot--connected  { background: var(--status-connected); box-shadow: 0 0 5px var(--status-connected); }
.dot--connecting { background: var(--status-connecting); animation: pulse-dot 1.2s infinite; }
.dot--error      { background: var(--status-error); }
.dot--idle       { background: var(--status-idle); }

.term-toolbar__session {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}

.term-toolbar__host {
  font-size: 11px;
  color: var(--text-muted);
  font-family: var(--font-mono);
}

.term-toolbar__sep {
  width: 1px;
  height: 16px;
  background: var(--border-default);
  margin: 0 2px;
}

.term-toolbar__fontsize {
  font-size: 11px;
  color: var(--text-muted);
  min-width: 30px;
  text-align: center;
  font-family: var(--font-mono);
}

.term-btn {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.term-btn:hover { color: var(--text-primary); background: var(--bg-hover); }
.term-btn--danger:hover { color: var(--color-danger); }
.term-btn--active { color: var(--accent-blue); }

/* Content area */
.term-content {
  flex: 1;
  position: relative;
  overflow: hidden;
}

/* xterm.js mount point */
.term-xterm {
  position: absolute;
  inset: 0;
}
/* Padding goes on xterm's own element: FitAddon subtracts it from the space it
   fills, but not padding of the container (that would cut off the last row) */
.term-xterm :deep(.xterm) {
  height: 100%;
  padding: 6px 4px 4px 12px;
}
.term-xterm--hidden {
  visibility: hidden;
  pointer-events: none;
}

/* Overlays */
.term-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-terminal);
  z-index: 5;
}

/* Connecting */
.term-connecting {
  gap: 16px;
  animation: fade-in var(--ease-slow);
}

.term-connecting__spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--border-default);
  border-top-color: var(--accent-blue);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  flex-shrink: 0;
}

@keyframes spin { to { transform: rotate(360deg); } }

.term-connecting__text { }
.term-connecting__title { font-size: 14px; color: var(--text-primary); }
.term-connecting__sub   { font-size: 12px; color: var(--text-muted); margin-top: 3px; }

/* Error */
.term-error {
  flex-direction: column;
  gap: 12px;
  color: var(--color-danger);
}

.term-error__msg {
  font-size: 13px;
  color: var(--text-secondary);
  max-width: 360px;
  text-align: center;
}

.term-error__retry {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px;
  background: var(--color-danger);
  color: #fff;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: opacity var(--ease-fast);
}
.term-error__retry:hover { opacity: 0.85; }

.term-error__sub {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
.term-error__actions { display: flex; gap: 8px; }
.term-error__cancel {
  padding: 6px 14px;
  border-radius: var(--r-sm);
  font-size: 12px;
  color: var(--text-secondary);
  border: 1px solid var(--border-default);
}
.term-error__cancel:hover { color: var(--text-primary); background: var(--bg-hover); }

/* Mock terminal (browser fallback) */
.term-body {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.term-output {
  height: 100%;
  overflow-y: auto;
  padding: 12px 16px 20px;
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.55;
  color: #cdd9e5;
}

.term-line { min-height: 1.55em; white-space: pre-wrap; word-break: break-all; }
.term-line:empty { margin: 2px 0; }

.term-prompt {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
}

.term-ps1 { display: flex; align-items: center; }
.term-user   { color: #7ee787; font-weight: 600; }
.term-at     { color: #8b949e; }
.term-host   { color: #79c0ff; font-weight: 600; }
.term-colon  { color: #8b949e; }
.term-cwd    { color: #79c0ff; }
.term-dollar { color: #8b949e; margin-left: 4px; margin-right: 6px; }

.term-cursor {
  display: inline-block;
  width: 8px;
  height: 1.2em;
  background: #cdd9e5;
  animation: blink-cursor 1.2s step-end infinite;
  vertical-align: text-bottom;
}

:deep(.c-dim)    { color: #636e7b; }
:deep(.c-ok)     { color: #7ee787; }
:deep(.c-warn)   { color: #e3b341; }
:deep(.c-err)    { color: #f85149; }
:deep(.c-user)   { color: #7ee787; font-weight: 600; }
:deep(.c-path)   { color: #79c0ff; }
:deep(.c-cmd)    { color: #e6edf3; }
:deep(.c-header) { color: #58a6ff; font-weight: 600; }

/* Credentials overlay */
.term-creds { background: rgba(13, 17, 23, 0.85); backdrop-filter: blur(4px); }

.cred-box {
  width: 360px;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 20px 60px rgba(0,0,0,.5);
  overflow: hidden;
  animation: fade-in var(--ease-normal);
}

.cred-box__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 18px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.cred-box__body {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cred-save-password {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
  font-size: 12px;
}

.cred-field { display: flex; flex-direction: column; gap: 5px; }

.cred-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary);
}

.cred-input {
  height: 32px;
  padding: 0 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  color: var(--text-primary);
  font-size: 13px;
  font-family: var(--font-mono);
  transition: border-color var(--ease-fast);
  width: 100%;
}
.cred-input:focus { border-color: var(--accent-blue); outline: none; }

.cred-box__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px;
  border-top: 1px solid var(--border-subtle);
}

.cred-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: all var(--ease-fast);
}
.cred-btn--ghost   { color: var(--text-secondary); }
.cred-btn--ghost:hover { color: var(--text-primary); background: var(--bg-hover); }
.cred-btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.cred-btn--primary:hover { opacity: .85; }
</style>
