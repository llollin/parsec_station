<template>
  <Teleport to="body">
    <div class="overlay" @click.self="close" @keydown.esc="close">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div class="dialog__header">
          <div class="dialog__header-icon"><SettingsIcon :size="18" /></div>
          <div>
            <h2 id="settings-title" class="dialog__title">Settings</h2>
            <p class="dialog__subtitle">Saved on this computer and applied right away</p>
          </div>
          <button class="dialog__close" title="Close (Esc)" @click="close"><XIcon :size="16" /></button>
        </div>

        <div class="dialog__body">
          <section class="section">
            <h3 class="section__title">Terminal</h3>
            <div class="grid">
              <label class="field">
                <span class="field__label">Font</span>
                <select v-model="s.fontFamily" class="field__input">
                  <option v-for="f in FONTS" :key="f.value" :value="f.value">{{ f.label }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field__label">Font size</span>
                <input v-model.number="s.fontSize" class="field__input" type="number" min="9" max="24" />
              </label>
              <label class="field">
                <span class="field__label">Cursor</span>
                <select v-model="s.cursorStyle" class="field__input">
                  <option value="block">Block</option>
                  <option value="bar">Bar</option>
                  <option value="underline">Underline</option>
                </select>
              </label>
              <label class="field">
                <span class="field__label">Scrollback lines</span>
                <input v-model.number="s.scrollback" class="field__input" type="number" min="100" max="100000" step="1000" />
              </label>
              <label class="check">
                <input v-model="s.cursorBlink" type="checkbox" />
                Blinking cursor
              </label>
              <label class="check">
                <input v-model="s.copyOnSelect" type="checkbox" />
                Copy selected text automatically
              </label>
              <label class="check check--span2">
                <input v-model="s.highlightOutput" type="checkbox" />
                Highlight IP addresses, links, errors and warnings in output
              </label>
            </div>
          </section>

          <section class="section">
            <h3 class="section__title">Connections</h3>
            <div class="grid">
              <label class="field">
                <span class="field__label">SSH keepalive, seconds</span>
                <input v-model.number="s.keepaliveSecs" class="field__input" type="number" min="0" max="600" />
                <span class="field__hint">0 turns keepalives off. A connection is dropped after 3 missed replies.</span>
              </label>
              <label class="field">
                <span class="field__label">Reconnect attempts</span>
                <input v-model.number="s.reconnectAttempts" class="field__input" type="number" min="1" max="100" :disabled="!s.autoReconnect" />
              </label>
              <label class="check check--span2">
                <input v-model="s.autoReconnect" type="checkbox" />
                Reconnect automatically when a connection drops
              </label>
              <label class="check check--span2">
                <input v-model="s.serverMonitor" type="checkbox" />
                Show server load in the status bar (Linux servers, SSH/SFTP)
              </label>
            </div>
          </section>
        </div>

        <div class="dialog__footer">
          <button class="btn btn--ghost" @click="settingsStore.reset()">Reset to defaults</button>
          <button class="btn btn--primary" @click="close">Done</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import { SettingsIcon, XIcon } from 'lucide-vue-next'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'

const FONTS = [
  { label: 'JetBrains Mono', value: '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace' },
  { label: 'Cascadia Code',  value: '"Cascadia Code", Consolas, "Courier New", monospace' },
  { label: 'Consolas',       value: 'Consolas, "Courier New", monospace' },
  { label: 'Courier New',    value: '"Courier New", monospace' },
  { label: 'System monospace', value: 'monospace' },
]

const settingsStore = useSettingsStore()
const { settings: s } = storeToRefs(settingsStore)
const ui = useUiStore()

function close() {
  ui.showSettings = false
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
