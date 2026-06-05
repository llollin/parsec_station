<template>
  <header class="titlebar">
    <div class="titlebar__left">
      <div class="titlebar__brand">
        <svg class="titlebar__logo" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="10" cy="10" r="8.5" stroke="#388bfd" stroke-width="1.5"/>
          <path d="M6 10 L10 6 L14 10 L10 14 Z" fill="#388bfd" fill-opacity=".5"/>
          <circle cx="10" cy="10" r="3" fill="#388bfd"/>
          <path d="M10 2 L10 6 M10 14 L10 18 M2 10 L6 10 M14 10 L18 10" stroke="#388bfd" stroke-width="1.5" stroke-opacity=".4" stroke-linecap="round"/>
        </svg>
        <span class="titlebar__name">Parsec</span>
      </div>
      <nav class="titlebar__menu">
        <button v-for="item in menu" :key="item" class="titlebar__menu-btn">{{ item }}</button>
      </nav>
    </div>

    <div class="titlebar__drag-region" />

    <div class="titlebar__right">
      <button class="titlebar__wc-btn" @click="ui.showNewSession = true">
        <ZapIcon :size="12" />
        Quick Connect
      </button>
      <div class="titlebar__sep" />
      <div class="titlebar__controls">
        <button class="wc wc--min" title="Minimize" @click="winMinimize"><MinusIcon :size="10"/></button>
        <button class="wc wc--max" title="Maximize" @click="winMaximize"><SquareIcon :size="10"/></button>
        <button class="wc wc--close" title="Close" @click="winClose"><XIcon :size="10"/></button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { ZapIcon, MinusIcon, SquareIcon, XIcon } from 'lucide-vue-next'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const menu = ['File', 'View', 'Session', 'Tools', 'Help']

const isTauri = '__TAURI_INTERNALS__' in window

async function winMinimize() {
  if (!isTauri) return
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  await getCurrentWindow().minimize()
}
async function winMaximize() {
  if (!isTauri) return
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  await getCurrentWindow().toggleMaximize()
}
async function winClose() {
  if (!isTauri) return
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  await getCurrentWindow().close()
}
</script>

<style scoped>
.titlebar {
  display: flex;
  align-items: center;
  height: var(--titlebar-h);
  background: var(--bg-app);
  border-bottom: 1px solid var(--border-subtle);
  padding: 0 6px 0 12px;
  flex-shrink: 0;
  -webkit-app-region: drag;
  z-index: 200;
}

.titlebar__left,
.titlebar__right {
  display: flex;
  align-items: center;
  gap: 0;
  -webkit-app-region: no-drag;
}

.titlebar__brand {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-right: 4px;
}

.titlebar__logo {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}

.titlebar__name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  letter-spacing: .03em;
}

.titlebar__menu {
  display: flex;
  align-items: center;
  margin-left: 8px;
}

.titlebar__menu-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: var(--r-xs);
  font-size: 12px;
  color: var(--text-secondary);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.titlebar__menu-btn:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.titlebar__drag-region { flex: 1; }

.titlebar__sep {
  width: 1px;
  height: 16px;
  background: var(--border-default);
  margin: 0 8px;
}

.titlebar__wc-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 10px;
  background: var(--accent-blue);
  color: #fff;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: opacity var(--ease-fast);
}
.titlebar__wc-btn:hover { opacity: .85; }

.titlebar__controls {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: 4px;
}

.wc {
  width: 28px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: background var(--ease-fast), color var(--ease-fast);
}
.wc:hover { background: var(--bg-hover); color: var(--text-primary); }
.wc--close:hover { background: var(--color-danger); color: #fff; }
</style>
