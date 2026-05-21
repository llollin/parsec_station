<template>
  <div class="terminal-view">
    <!-- Terminal toolbar -->
    <div class="term-toolbar">
      <div class="term-toolbar__left">
        <span class="term-toolbar__status-dot" :class="`dot--${tab.status}`" />
        <span class="term-toolbar__session">{{ tab.title }}</span>
        <span class="term-toolbar__host mono">{{ tab.host }}</span>
      </div>
      <div class="term-toolbar__right">
        <button class="term-btn" title="Search in terminal (Ctrl+F)">
          <SearchIcon :size="13" />
        </button>
        <button class="term-btn" title="Copy selection (Ctrl+C)">
          <CopyIcon :size="13" />
        </button>
        <button class="term-btn" title="Paste (Ctrl+V)">
          <ClipboardIcon :size="13" />
        </button>
        <div class="term-toolbar__sep" />
        <button class="term-btn" title="Decrease font size" @click="fontSize = Math.max(10, fontSize - 1)">
          <MinusSquareIcon :size="13" />
        </button>
        <span class="term-toolbar__fontsize">{{ fontSize }}px</span>
        <button class="term-btn" title="Increase font size" @click="fontSize = Math.min(24, fontSize + 1)">
          <PlusSquareIcon :size="13" />
        </button>
        <div class="term-toolbar__sep" />
        <button class="term-btn" title="Split horizontally">
          <PanelBottomIcon :size="13" />
        </button>
        <button class="term-btn" title="Split vertically">
          <PanelRightIcon :size="13" />
        </button>
        <div class="term-toolbar__sep" />
        <button class="term-btn term-btn--danger" title="Disconnect" @click="tabs.close(tab.id)">
          <UnplugIcon :size="13" />
        </button>
        <button class="term-btn" title="Fullscreen (F11)">
          <MaximizeIcon :size="13" />
        </button>
      </div>
    </div>

    <!-- Terminal area -->
    <div v-if="tab.status === 'connecting'" class="term-connecting">
      <div class="term-connecting__spinner" />
      <div class="term-connecting__text">
        <p class="term-connecting__title">Connecting to <strong>{{ tab.host }}</strong></p>
        <p class="term-connecting__sub">Establishing SSH connection...</p>
      </div>
    </div>

    <div v-else-if="tab.status === 'error'" class="term-error">
      <AlertCircleIcon :size="32" />
      <p>Connection failed</p>
      <button class="term-error__retry">Retry</button>
    </div>

    <div v-else class="term-body" :style="{ fontSize: fontSize + 'px' }">
      <!-- This is a UI mock. In real app: mount xterm.js here -->
      <div class="term-output" ref="outputEl">
        <div v-for="(line, i) in termLines" :key="i" class="term-line" v-html="line" />
        <div class="term-prompt">
          <span class="term-ps1">
            <span class="term-user">ubuntu</span>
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
</template>

<script setup lang="ts">
import { ref } from 'vue'
import {
  SearchIcon, CopyIcon, ClipboardIcon, MinusSquareIcon, PlusSquareIcon,
  PanelBottomIcon, PanelRightIcon, UnplugIcon, MaximizeIcon, AlertCircleIcon,
} from 'lucide-vue-next'
import type { Tab } from '@/types'
import { useTabsStore } from '@/stores/tabs'

const props = defineProps<{ tab: Tab }>()
const tabs = useTabsStore()

const fontSize = ref(13)
const outputEl = ref<HTMLElement>()

const termLines = [
  `<span class="c-dim">Welcome to Ubuntu 22.04.3 LTS (GNU/Linux 5.15.0-91-generic x86_64)</span>`,
  ``,
  `<span class="c-dim"> * Documentation:  https://help.ubuntu.com</span>`,
  `<span class="c-dim"> * Management:     https://landscape.canonical.com</span>`,
  `<span class="c-dim"> * Support:        https://ubuntu.com/advantage</span>`,
  ``,
  `<span class="c-dim">System information as of ${new Date().toUTCString()}</span>`,
  ``,
  `<span class="c-dim">  System load:     0.12              Processes:           142</span>`,
  `<span class="c-dim">  Usage of /:      34.2% of 49.10GB  Users logged in:     1</span>`,
  `<span class="c-dim">  Memory usage:    61%               IPv4 address for eth0: ${props.tab.host}</span>`,
  `<span class="c-dim">  Swap usage:      0%</span>`,
  ``,
  `<span class="c-dim">Last login: ${new Date().toDateString()} from 10.0.0.5</span>`,
  ``,
  `<span class="c-user">ubuntu@${props.tab.host}</span><span class="c-dim">:</span><span class="c-path">~</span><span class="c-dim">$ </span><span class="c-cmd">docker ps --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}"</span>`,
  `<span class="c-header">NAMES                STATUS              PORTS</span>`,
  `<span class="c-ok">nginx-prod           Up 14 days          0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp</span>`,
  `<span class="c-ok">api-server           Up 14 days          0.0.0.0:8080->8080/tcp</span>`,
  `<span class="c-ok">postgres-15          Up 14 days          127.0.0.1:5432->5432/tcp</span>`,
  `<span class="c-ok">redis-7              Up 14 days          127.0.0.1:6379->6379/tcp</span>`,
  `<span class="c-ok">prometheus           Up 3 days           0.0.0.0:9090->9090/tcp</span>`,
  ``,
  `<span class="c-user">ubuntu@${props.tab.host}</span><span class="c-dim">:</span><span class="c-path">~</span><span class="c-dim">$ </span><span class="c-cmd">systemctl status nginx --no-pager -l</span>`,
  `<span class="c-ok">● nginx.service - A high performance web server and a reverse proxy server</span>`,
  `<span class="c-dim">     Loaded: loaded (/lib/systemd/system/nginx.service; enabled)</span>`,
  `<span class="c-ok">     Active: <b>active (running)</b> since Mon 2024-01-15 08:23:11 UTC; 14 days ago</span>`,
  `<span class="c-dim">    Process: 1234 ExecStartPre=/usr/sbin/nginx -t -q -g daemon on; master_process on;</span>`,
  `<span class="c-dim">   Main PID: 1235 (nginx)</span>`,
  `<span class="c-dim">      Tasks: 5 (limit: 4608)</span>`,
  `<span class="c-dim">     Memory: 24.1M</span>`,
  `<span class="c-dim">        CPU: 3min 28.402s</span>`,
  ``,
]
</script>

<style scoped>
.terminal-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-terminal);
}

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

.term-toolbar__session {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}

.term-toolbar__host {
  font-size: 11px;
  color: var(--text-muted);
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

/* Connecting state */
.term-connecting {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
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
}

@keyframes spin { to { transform: rotate(360deg); } }

.term-connecting__text { }
.term-connecting__title { font-size: 14px; color: var(--text-primary); }
.term-connecting__sub   { font-size: 12px; color: var(--text-muted); margin-top: 3px; }

/* Error state */
.term-error {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--color-danger);
}
.term-error__retry {
  padding: 6px 16px;
  background: var(--color-danger);
  color: #fff;
  border-radius: var(--r-sm);
  font-size: 12px;
}

/* Terminal body */
.term-body {
  flex: 1;
  overflow: hidden;
  position: relative;
}

.term-output {
  height: 100%;
  overflow-y: auto;
  padding: 12px 16px 20px;
  font-family: var(--font-mono);
  font-size: inherit;
  line-height: 1.55;
  color: #cdd9e5;
}

.term-line { min-height: 1.55em; white-space: pre-wrap; word-break: break-all; }
.term-line:empty { margin: 2px 0; }

/* Prompt */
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
  opacity: 1;
  animation: blink-cursor 1.2s step-end infinite;
  vertical-align: text-bottom;
}

/* Terminal ANSI-like colors */
:deep(.c-dim)    { color: #636e7b; }
:deep(.c-ok)     { color: #7ee787; }
:deep(.c-warn)   { color: #e3b341; }
:deep(.c-err)    { color: #f85149; }
:deep(.c-user)   { color: #7ee787; font-weight: 600; }
:deep(.c-path)   { color: #79c0ff; }
:deep(.c-cmd)    { color: #e6edf3; }
:deep(.c-header) { color: #58a6ff; font-weight: 600; }
:deep(b)         { color: #7ee787; font-weight: 700; }

.mono { font-family: var(--font-mono); font-size: 11px; }
</style>
