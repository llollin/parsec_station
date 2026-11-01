<template>
  <div v-if="current" class="hkdlg-overlay" @keydown.stop @keydown.escape="respond(false)">
    <div class="hkdlg-box" role="alertdialog" aria-labelledby="hkdlg-title">
      <div class="hkdlg-box__header">
        <ShieldAlertIcon :size="15" class="hkdlg-box__icon" />
        <span id="hkdlg-title">{{ t('hostKey.title') }}</span>
      </div>
      <div class="hkdlg-box__body">
        <i18n-t keypath="hostKey.text" tag="p" scope="global">
          <template #host><b class="mono">{{ hostLabel }}</b></template>
          <template #file><span class="mono">~/.ssh/known_hosts</span></template>
        </i18n-t>
        <div class="hkdlg-field">
          <span class="hkdlg-field__label">{{ t('hostKey.keyType') }}</span>
          <span class="mono">{{ current.keyType }}</span>
        </div>
        <div class="hkdlg-field">
          <span class="hkdlg-field__label">{{ t('hostKey.fingerprint') }}</span>
          <span class="mono hkdlg-field__fp">{{ current.fingerprint }}</span>
        </div>
        <i18n-t keypath="hostKey.hint" tag="p" class="hkdlg-hint" scope="global">
          <template #command><span class="mono">ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub</span></template>
        </i18n-t>
      </div>
      <div class="hkdlg-box__footer">
        <button class="hkdlg-btn hkdlg-btn--ghost" @click="respond(false)">{{ t('hostKey.reject') }}</button>
        <button ref="acceptBtn" class="hkdlg-btn hkdlg-btn--primary" @click="respond(true)">
          {{ t('hostKey.accept') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { ShieldAlertIcon } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

interface HostKeyPrompt {
  id: string
  host: string
  port: number
  keyType: string
  fingerprint: string
}

// Several connections may hit unknown hosts at once — answer them one by one
const queue     = ref<HostKeyPrompt[]>([])
const current   = computed(() => queue.value[0] ?? null)
const acceptBtn = ref<HTMLButtonElement>()

const hostLabel = computed(() => {
  const c = current.value
  if (!c) return ''
  return c.port === 22 ? c.host : `${c.host}:${c.port}`
})

async function respond(accept: boolean) {
  const prompt = current.value
  if (!prompt) return
  // Answer every pending prompt for the same host and key at once
  // (e.g. a terminal tab and the sidebar file browser connecting together)
  const same = queue.value.filter(p =>
    p.host === prompt.host && p.port === prompt.port && p.fingerprint === prompt.fingerprint)
  queue.value = queue.value.filter(p => !same.includes(p))
  await Promise.all(same.map(p =>
    invoke('ssh_hostkey_response', { id: p.id, accept }).catch(() => {})))
}

watch(current, (c) => {
  if (c) nextTick(() => acceptBtn.value?.focus())
})

let unlisten: UnlistenFn | null = null

onMounted(async () => {
  if (!('__TAURI_INTERNALS__' in window)) return
  unlisten = await listen<HostKeyPrompt>('ssh_hostkey_prompt', (e) => {
    queue.value.push(e.payload)
  })
})

onUnmounted(() => {
  unlisten?.()
})
</script>

<style scoped>
.hkdlg-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(13, 17, 23, 0.75);
  backdrop-filter: blur(4px);
  z-index: 1000;
}

.hkdlg-box {
  width: 460px;
  max-width: calc(100vw - 32px);
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 16px 48px rgba(0, 0, 0, .4);
  overflow: hidden;
  animation: hkdlg-in var(--ease-normal);
}
@keyframes hkdlg-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }

.hkdlg-box__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}
.hkdlg-box__icon { color: var(--color-warning, #d29922); }

.hkdlg-box__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}
.hkdlg-box__body b { color: var(--text-primary); font-weight: 600; }

.hkdlg-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  background: var(--bg-elevated);
  border-radius: var(--r-sm);
}
.hkdlg-field__label { font-size: 10px; text-transform: uppercase; letter-spacing: .05em; color: var(--text-muted, var(--text-secondary)); }
.hkdlg-field__fp { color: var(--text-primary); word-break: break-all; user-select: text; }

.hkdlg-hint { font-size: 11px; }

.hkdlg-box__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid var(--border-subtle);
}

.hkdlg-btn {
  display: flex;
  align-items: center;
  height: 30px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: all var(--ease-fast);
}
.hkdlg-btn--ghost { color: var(--text-secondary); }
.hkdlg-btn--ghost:hover { color: var(--text-primary); background: var(--bg-hover); }
.hkdlg-btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.hkdlg-btn--primary:hover { opacity: .85; }

.mono { font-family: var(--font-mono); font-size: 11px; }
</style>
