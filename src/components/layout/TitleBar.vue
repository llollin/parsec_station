<template>
  <header class="titlebar" data-tauri-drag-region="deep">
    <div class="titlebar__left">
      <div class="titlebar__brand">
        <img class="titlebar__logo" :src="logoUrl" alt="" draggable="false" />
        <span class="titlebar__name">Parsec</span>
      </div>
    </div>

    <div class="titlebar__drag-region" />

    <div class="titlebar__right" data-tauri-drag-region="false">
      <!-- Update: found → download on click → restart to install, as in Tentacle -->
      <button
        v-if="updater.status === 'ready'"
        class="titlebar__update titlebar__update--ready"
        :title="t('updates.readyTitle', { version: updater.version })"
        @click="updater.install()"
      >
        <RefreshCwIcon :size="12" />
        {{ t('updates.ready') }}
      </button>
      <div
        v-else-if="updater.status === 'downloading'"
        class="titlebar__progress"
        :title="updater.progress === null ? t('updates.downloadingUnknown') : t('updates.downloading', { n: updater.progress })"
      >
        <div class="titlebar__progress-bar">
          <div class="titlebar__progress-fill" :style="{ width: (updater.progress ?? 100) + '%' }" />
        </div>
        <span v-if="updater.progress !== null">{{ updater.progress }}%</span>
      </div>
      <button
        v-else-if="updater.status === 'available'"
        class="titlebar__update"
        :title="t('updates.downloadTitle', { version: updater.version })"
        @click="updater.download()"
      >
        <DownloadIcon :size="12" />
        v{{ updater.version }}
      </button>

      <button class="titlebar__wc-btn" @click="ui.showNewSession = true">
        <ZapIcon :size="12" />
        {{ t('titleBar.quickConnect') }}
      </button>
      <div class="titlebar__sep" />
      <div class="titlebar__controls">
        <button class="wc wc--min" :title="t('titleBar.minimize')" @click="winMinimize"><MinusIcon :size="10"/></button>
        <button class="wc wc--max" :title="t('titleBar.maximize')" @click="winMaximize"><SquareIcon :size="10"/></button>
        <button class="wc wc--close" :title="t('common.close')" @click="winClose"><XIcon :size="10"/></button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { ZapIcon, MinusIcon, SquareIcon, XIcon, DownloadIcon, RefreshCwIcon } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useUiStore } from '@/stores/ui'
import { useUpdaterStore } from '@/stores/updater'
import logoUrl from '@/assets/logo.png'

const ui = useUiStore()
const updater = useUpdaterStore()
const { t } = useI18n()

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
  z-index: 200;
}

.titlebar__left,
.titlebar__right {
  display: flex;
  align-items: center;
  gap: 0;
}

.titlebar__brand {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-right: 4px;
}

.titlebar__logo {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
}

.titlebar__name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  letter-spacing: .03em;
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
  color: var(--accent-fg);
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: opacity var(--ease-fast);
}
.titlebar__wc-btn:hover { opacity: .85; }

.titlebar__update {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 10px;
  margin-right: 8px;
  border: 1px solid var(--color-success);
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  color: var(--color-success);
  transition: background var(--ease-fast);
}
.titlebar__update:hover { background: color-mix(in srgb, var(--color-success) 15%, transparent); }
.titlebar__update--ready { background: var(--color-success); color: #fff; }
.titlebar__update--ready:hover { background: var(--color-success); opacity: .85; }

.titlebar__progress {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-right: 10px;
  font-size: 11px;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
.titlebar__progress-bar {
  width: 70px;
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--bg-hover);
}
.titlebar__progress-fill { height: 100%; background: var(--color-success); transition: width 200ms ease; }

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
