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

        <nav class="pages">
          <button v-for="key in pages" :key="key" :aria-pressed="page === key" @click="page = key">
            {{ t('settings.' + key) }}
          </button>
        </nav>
        <div :key="page" class="dialog__body">
          <section v-if="page === 'interface'" class="section">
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

          <section v-if="page === 'appearance'" class="section">
            <h3 class="section__title">{{ t('settings.appearance') }}</h3>
            <div class="schemes">
              <button
                type="button"
                class="scheme"
                :class="{ 'scheme--on': s.colorScheme === 'system' }"
                @click="s.colorScheme = 'system'"
              >
                <span class="scheme__sample scheme__sample--split">
                  <span v-for="half in [systemDark, systemLight]" :key="half.id" class="scheme__half" :style="sampleStyle(half)">
                    <span class="scheme__lines">
                      <span class="scheme__line scheme__line--text" />
                      <span class="scheme__line scheme__line--muted" />
                      <span class="scheme__accent scheme__accent--inline" />
                    </span>
                  </span>
                </span>
                <span class="scheme__name">{{ t('settings.schemeSystem') }}</span>
              </button>
              <button
                v-for="sc in schemes"
                :key="sc.id"
                type="button"
                class="scheme"
                :class="{ 'scheme--on': s.colorScheme === sc.id }"
                :title="schemeLabel(sc)"
                @click="s.colorScheme = sc.id"
              >
                <span class="scheme__sample" :style="sampleStyle(sc)">
                  <span class="scheme__side" />
                  <span class="scheme__lines">
                    <span class="scheme__line scheme__line--text" />
                    <span class="scheme__line scheme__line--muted" />
                    <span class="scheme__dots"><i class="d-ok" /><i class="d-warn" /><i class="d-err" /></span>
                  </span>
                  <span class="scheme__accent" />
                </span>
                <span class="scheme__name">{{ schemeLabel(sc) }}</span>
                <span
                  v-if="sc.custom"
                  class="scheme__del"
                  role="button"
                  :title="t('settings.deleteScheme', { name: sc.label })"
                  @click.stop="theme.deleteCustomScheme(sc.id)"
                ><XIcon :size="11" /></span>
              </button>
            </div>
            <div v-if="s.colorScheme === 'system'" class="grid grid--mt">
              <label class="field">
                <span class="field__label">{{ t('settings.systemDark') }}</span>
                <select class="field__input" :value="s.systemSchemes.dark" @change="pickSystem('dark', $event)">
                  <option v-for="sc in schemesOf('dark')" :key="sc.id" :value="sc.id">{{ schemeLabel(sc) }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field__label">{{ t('settings.systemLight') }}</span>
                <select class="field__input" :value="s.systemSchemes.light" @change="pickSystem('light', $event)">
                  <option v-for="sc in schemesOf('light')" :key="sc.id" :value="sc.id">{{ schemeLabel(sc) }}</option>
                </select>
              </label>
            </div>
            <div class="import-row">
              <button class="btn btn--ghost btn--sm" type="button" @click="theme.importVscodeTheme()">{{ t('settings.importVscode') }}</button>
              <span class="field__hint">{{ t('settings.importVscodeHint') }}</span>
            </div>
          </section>

          <section v-if="page === 'terminal'" class="section">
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

          <section v-if="page === 'connections'" class="section">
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
                <input v-model="s.restoreTabs" type="checkbox" />
                {{ t('settings.restoreTabs') }}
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

          <section v-if="page === 'files'" class="section">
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
              <label class="check check--span2">
                <input v-model="s.restoreFolder" type="checkbox" />
                {{ t('settings.restoreFolder') }}
              </label>
            </div>
          </section>

          <section v-if="page === 'backups'" class="section">
            <h3 class="section__title">{{ t('settings.backups') }}</h3>
            <p class="field__hint">{{ t('settings.backupHint') }}</p>
            <p v-if="backupFailed" role="alert">{{ t('settings.backupError') }}</p>
            <p v-if="!historyIds.length && !backupFailed" class="field__hint">{{ t('settings.noBackups') }}</p>
            <div v-for="id in historyIds" :key="id" class="backup-row">
              <time :datetime="new Date(id).toISOString()">{{ formatDate(id) }}</time>
              <button class="btn btn--ghost btn--sm" :disabled="restoreBusy || !backupLoaded" @click="restore(id)">
                {{ t('settings.restoreBackup') }}
              </button>
            </div>
          </section>

          <section v-if="page === 'updates'" class="section">
            <h3 class="section__title">{{ t('settings.updates') }}</h3>
            <div class="update-row">
              <label class="check">
                <input v-model="s.checkUpdates" type="checkbox" />
                {{ t('settings.checkUpdates') }}
              </label>
              <span class="update-row__version">{{ t('settings.currentVersion', { version: APP_VERSION }) }}</span>
              <button
                class="btn btn--ghost btn--sm"
                type="button"
                :disabled="updater.status === 'checking'"
                @click="updater.checkNow(true)"
              >{{ updater.status === 'checking' ? t('updates.checking') : t('settings.checkNow') }}</button>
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
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useBackdropClose } from '@/composables/useBackdropClose'
import { LOCALES } from '@/i18n'
import { SettingsIcon, XIcon } from 'lucide-vue-next'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { logDir } from '@/composables/sessionLog'
import { useThemeStore } from '@/stores/theme'
import { useUpdaterStore } from '@/stores/updater'
import { getColorScheme, schemePreview, type ColorScheme, type SchemeKind } from '@/utils/colorSchemes'
import { backupFailed, historyIds, refreshHistory, restoreBackup, restoreBusy, backupLoaded } from '@/composables/backups'
import { documentDirty, documentSaving } from '@/composables/remoteDocument'
import { confirmDialog, notify } from '@/utils/dialogs'
import { APP_VERSION } from '@/appVersion'

const pages = ['interface', 'appearance', 'terminal', 'connections', 'files', 'backups', 'updates'] as const
const page = ref<typeof pages[number]>('interface')
const { t, locale } = useI18n()
const formatDate = (id: number) => new Date(id).toLocaleString(locale.value)

async function restore(id: number) {
  if (documentDirty.value || documentSaving.value) return notify(t('editor.finishEditing'), 'warning')
  if (!await confirmDialog(t('settings.backupConfirm', { date: formatDate(id) }), {
    okLabel: t('settings.restoreBackup'),
  })) return
  try {
    await restoreBackup(id)
  } catch {
    await notify(t('settings.restoreError'))
    await refreshHistory().catch(() => { backupFailed.value = true })
  }
}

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
const theme = useThemeStore()
const updater = useUpdaterStore()

const schemes = computed(() => [...theme.builtIn, ...theme.customSchemes])
const schemesOf = (kind: SchemeKind) => schemes.value.filter(sc => sc.kind === kind)
const systemDark = computed(() => getColorScheme(s.value.systemSchemes.dark))
const systemLight = computed(() => getColorScheme(s.value.systemSchemes.light))

function schemeLabel(sc: ColorScheme): string {
  if (sc.id === 'dark') return t('settings.schemeDark')
  if (sc.id === 'light') return t('settings.schemeLight')
  return sc.label
}

/** The sample card paints itself with the scheme's colors, not the ones on screen */
function sampleStyle(sc: ColorScheme) {
  const p = schemePreview(sc)
  return {
    '--p-bg': p.bg, '--p-surface': p.surface, '--p-border': p.border, '--p-text': p.text,
    '--p-muted': p.muted, '--p-accent': p.accent, '--p-ok': p.success, '--p-warn': p.warning, '--p-err': p.danger,
  }
}

function pickSystem(kind: SchemeKind, e: Event) {
  theme.setSystemScheme(kind, (e.target as HTMLSelectElement).value)
}

function close() {
  if (!restoreBusy.value) ui.showSettings = false
}

const defaultLogDir = ref('')
onMounted(async () => {
  if ('__TAURI_INTERNALS__' in window) refreshHistory().catch(() => { backupFailed.value = true })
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
  width: 640px;
  height: 610px;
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
.backup-row { display: flex; align-items: center; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--border-subtle); }
.pages { display: flex; flex-wrap: wrap; gap: 4px; padding: 10px 16px; border-bottom: 1px solid var(--border-subtle); }
.pages button { padding: 6px 8px; border-radius: var(--r-sm); color: var(--text-secondary); font-size: 12px; }
.pages button:hover { background: var(--bg-hover); }
.pages button[aria-pressed=true] { color: var(--accent-blue); background: var(--bg-active); }
.dialog__body { flex: 1; padding: 8px 20px 16px; overflow-y: auto; }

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
.btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.btn--sm { height: 28px; padding: 0 12px; font-size: 12px; border: 1px solid var(--border-default); }
.btn:disabled { opacity: .6; }
.grid--mt { margin-top: 12px; }

.schemes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.scheme {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 5px;
  border: 1px solid var(--border-default);
  border-radius: var(--r-md);
  text-align: left;
  transition: border-color var(--ease-fast), background var(--ease-fast);
}
.scheme:hover { background: var(--bg-hover); }
.scheme--on { border-color: var(--accent-blue); box-shadow: 0 0 0 1px var(--accent-blue); }
.scheme__sample {
  position: relative;
  display: flex;
  height: 44px;
  overflow: hidden;
  border-radius: var(--r-sm);
  border: 1px solid var(--p-border);
  background: var(--p-bg);
}
.scheme__sample--split { border-color: var(--border-default); }
.scheme__half { position: relative; flex: 1; display: flex; background: var(--p-bg); }
.scheme__side { width: 26%; background: var(--p-surface); border-right: 1px solid var(--p-border); }
.scheme__accent--inline { position: static; display: block; }
.scheme__lines { flex: 1; display: flex; flex-direction: column; gap: 5px; padding: 7px 6px; }
.scheme__line { display: block; height: 4px; border-radius: 2px; }
.scheme__line--text { width: 80%; background: var(--p-text); }
.scheme__line--muted { width: 55%; background: var(--p-muted); }
.scheme__dots { display: flex; gap: 3px; }
.scheme__dots i { width: 5px; height: 5px; border-radius: 50%; }
.d-ok { background: var(--p-ok); }
.d-warn { background: var(--p-warn); }
.d-err { background: var(--p-err); }
.scheme__accent { position: absolute; right: 6px; bottom: 6px; width: 14px; height: 7px; border-radius: 2px; background: var(--p-accent); }
.scheme__name {
  overflow: hidden;
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
  text-overflow: ellipsis;
}
.scheme--on .scheme__name { color: var(--text-primary); }
.scheme__del {
  position: absolute;
  top: 2px;
  right: 2px;
  display: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--bg-elevated);
  color: var(--text-secondary);
}
.scheme:hover .scheme__del { display: flex; }
.scheme__del:hover { color: var(--color-danger); }
.import-row { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; margin-top: 10px; }

.update-row { display: flex; align-items: center; gap: 12px; }
.update-row__version { margin-left: auto; font-size: 12px; color: var(--text-muted); }
.btn--primary:hover { opacity: .85; }
</style>
