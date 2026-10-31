<template>
  <Teleport to="body">
    <div class="overlay" v-on="backdrop" @keydown.esc="close">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div class="dialog__header">
          <div class="dialog__header-icon"><SettingsIcon :size="18" /></div>
          <div>
            <h2 id="settings-title" class="dialog__title">{{ t('settings.title') }}</h2>
            <p class="dialog__subtitle">{{ t('settings.subtitle') }}</p>
          </div>
          <button class="dialog__close" :title="t('settings.closeEsc')" @click="close"><XIcon :size="16" /></button>
        </div>

        <div class="dialog__body">
          <section class="section">
            <h3 class="section__title">{{ t('settings.interface') }}</h3>
            <div class="grid">
              <label class="field">
                <span class="field__label">{{ t('settings.language') }}</span>
                <select v-model="s.language" class="field__input">
                  <option value="auto">{{ t('language.auto') }}</option>
                  <option v-for="l in LOCALES" :key="l" :value="l">{{ t(`language.${l}`) }}</option>
                </select>
              </label>
            </div>
          </section>

          <section class="section">
            <h3 class="section__title">{{ t('settings.terminal') }}</h3>
            <div class="grid">
              <label class="field">
                <span class="field__label">{{ t('settings.font') }}</span>
                <select v-model="s.fontFamily" class="field__input">
                  <option v-for="f in FONTS" :key="f.value" :value="f.value">{{ f.label ?? t('settings.systemMonospace') }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field__label">{{ t('settings.fontSize') }}</span>
                <input v-model.number="s.fontSize" class="field__input" type="number" min="9" max="24" />
              </label>
              <label class="field">
                <span class="field__label">{{ t('settings.cursor') }}</span>
                <select v-model="s.cursorStyle" class="field__input">
                  <option value="block">{{ t('settings.cursorBlock') }}</option>
                  <option value="bar">{{ t('settings.cursorBar') }}</option>
                  <option value="underline">{{ t('settings.cursorUnderline') }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field__label">{{ t('settings.scrollback') }}</span>
                <input v-model.number="s.scrollback" class="field__input" type="number" min="100" max="100000" step="1000" />
              </label>
              <label class="check">
                <input v-model="s.cursorBlink" type="checkbox" />
                {{ t('settings.cursorBlink') }}
              </label>
              <label class="check">
                <input v-model="s.copyOnSelect" type="checkbox" />
                {{ t('settings.copyOnSelect') }}
              </label>
              <label class="check check--span2">
                <input v-model="s.highlightOutput" type="checkbox" />
                {{ t('settings.highlightOutput') }}
              </label>
            </div>
          </section>

          <section class="section">
            <h3 class="section__title">{{ t('settings.connections') }}</h3>
            <div class="grid">
              <label class="field">
                <span class="field__label">{{ t('settings.keepalive') }}</span>
                <input v-model.number="s.keepaliveSecs" class="field__input" type="number" min="0" max="600" />
                <span class="field__hint">{{ t('settings.keepaliveHint') }}</span>
              </label>
              <label class="field">
                <span class="field__label">{{ t('settings.reconnectAttempts') }}</span>
                <input v-model.number="s.reconnectAttempts" class="field__input" type="number" min="1" max="100" :disabled="!s.autoReconnect" />
              </label>
              <label class="check check--span2">
                <input v-model="s.autoReconnect" type="checkbox" />
                {{ t('settings.autoReconnect') }}
              </label>
              <label class="check check--span2">
                <input v-model="s.serverMonitor" type="checkbox" />
                {{ t('settings.serverMonitor') }}
              </label>
              <label class="field check--span2">
                <span class="field__label">{{ t('settings.x11Display') }}</span>
                <input v-model.trim="s.x11Display" class="field__input" type="text" spellcheck="false" placeholder="localhost:0" />
                <span class="field__hint">{{ t('settings.x11DisplayHint') }}</span>
              </label>
            </div>
          </section>

          <section class="section">
            <h3 class="section__title">{{ t('settings.files') }}</h3>
            <div class="grid">
              <label class="field check--span2">
                <span class="field__label">{{ t('settings.editor') }}</span>
                <span class="field__row">
                  <input v-model.trim="s.editorPath" class="field__input" type="text" spellcheck="false" :placeholder="t('settings.editorPlaceholder')" />
                  <button class="btn btn--ghost" type="button" @click="browseEditor">{{ t('settings.browse') }}</button>
                </span>
                <span class="field__hint">{{ t('settings.editorHint') }}</span>
              </label>
              <label class="check check--span2">
                <input v-model="s.logSessions" type="checkbox" />
                {{ t('settings.logSessions') }}
              </label>
              <label class="field check--span2">
                <span class="field__label">{{ t('settings.logDir') }}</span>
                <span class="field__row">
                  <input v-model.trim="s.logDir" class="field__input" type="text" spellcheck="false" :placeholder="defaultLogDir" />
                  <button class="btn btn--ghost" type="button" @click="browseLogDir">{{ t('settings.browse') }}</button>
                </span>
              </label>
              <label class="check check--span2">
                <input v-model="s.autoShowFiles" type="checkbox" />
                {{ t('settings.autoShowFiles') }}
              </label>
              <label class="check check--span2">
                <input v-model="s.followTerminalFolder" type="checkbox" />
                {{ t('settings.followTerminal') }}
              </label>
            </div>
          </section>
        </div>

        <div class="dialog__footer">
          <button class="btn btn--ghost" @click="settingsStore.reset()">{{ t('settings.reset') }}</button>
          <button class="btn btn--primary" @click="close">{{ t('common.done') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useBackdropClose } from '@/composables/useBackdropClose'
import { LOCALES } from '@/i18n'
import { SettingsIcon, XIcon } from 'lucide-vue-next'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { logDir } from '@/composables/sessionLog'

const { t } = useI18n()

// No label → translated "System monospace"
const FONTS: { label?: string; value: string }[] = [
  { label: 'JetBrains Mono', value: '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace' },
  { label: 'Cascadia Code',  value: '"Cascadia Code", Consolas, "Courier New", monospace' },
  { label: 'Consolas',       value: 'Consolas, "Courier New", monospace' },
  { label: 'Courier New',    value: '"Courier New", monospace' },
  { value: 'monospace' },
]

const settingsStore = useSettingsStore()
const { settings: s } = storeToRefs(settingsStore)
const ui = useUiStore()
const backdrop = useBackdropClose(close)

function close() {
  ui.showSettings = false
}

const defaultLogDir = ref('')
onMounted(async () => {
  if ('__TAURI_INTERNALS__' in window) defaultLogDir.value = await logDir().catch(() => '')
})

async function browseLogDir() {
  const picked = await openDialog({ directory: true, multiple: false })
  if (typeof picked === 'string') s.value.logDir = picked
}

async function browseEditor() {
  const picked = await openDialog({
    multiple: false,
    filters: navigator.userAgent.includes('Windows') ? [{ name: 'Programs', extensions: ['exe', 'cmd', 'bat'] }] : [],
  })
  if (typeof picked === 'string') s.value.editorPath = picked
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, .6);
  backdrop-filter: blur(3px);
  animation: fade-in var(--ease-normal);
}
.dialog {
  width: 540px;
  max-width: calc(100vw - 32px);
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 24px 80px rgba(0, 0, 0, .5);
}
.dialog__header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-subtle);
}
.dialog__header-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: var(--r-sm);
  background: var(--bg-active);
  color: var(--accent-blue);
}
.dialog__title { font-size: 15px; font-weight: 600; color: var(--text-primary); }
.dialog__subtitle { font-size: 12px; color: var(--text-muted); }
.dialog__close {
  margin-left: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--r-sm);
  color: var(--text-muted);
}
.dialog__close:hover { color: var(--text-primary); background: var(--bg-hover); }
.dialog__body { padding: 8px 20px 16px; overflow-y: auto; }

.section { margin-top: 12px; }
.section__title {
  margin-bottom: 10px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--text-muted);
}
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.field__label { font-size: 12px; font-weight: 500; color: var(--text-secondary); }
.field__row { display: flex; gap: 6px; }
.field__row .field__input { flex: 1; min-width: 0; }
.field__hint { font-size: 11px; color: var(--text-muted); line-height: 1.4; }
.field__input {
  height: 32px;
  padding: 0 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  font-size: 13px;
  color: var(--text-primary);
}
.field__input:focus { outline: none; border-color: var(--accent-blue); }
.field__input:disabled { opacity: .5; }
.check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
}
.check--span2 { grid-column: 1 / -1; }

.dialog__footer {
  display: flex;
  justify-content: space-between;
  padding: 12px 20px;
  border-top: 1px solid var(--border-subtle);
}
.btn {
  height: 32px;
  padding: 0 16px;
  border-radius: var(--r-sm);
  font-size: 13px;
  font-weight: 500;
}
.btn--ghost { color: var(--text-secondary); }
.btn--ghost:hover { color: var(--text-primary); background: var(--bg-hover); }
.btn--primary { background: var(--accent-blue); color: #fff; }
.btn--primary:hover { opacity: .85; }
</style>
