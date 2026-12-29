<template>
  <div class="macros">
    <div class="macros__target">
      <span class="macros__target-label">{{ t('macros.runsIn') }}</span>
      <span class="macros__target-name" :class="{ 'macros__target-name--none': !activeTarget }">
        {{ activeTarget ? activeTarget.title : t('macros.noTerminal') }}
      </span>
    </div>

    <div class="macros__list">
      <details v-for="[folder, items] in folders" :key="folder" open>
        <summary v-show="folder || folders.size > 1">{{ folder || t('macros.unfiled') }} · {{ items.length }}</summary>
        <div v-for="m in items" :key="m.id" class="macro" :title="m.text">
          <button class="macro__run" :disabled="!activeTarget || !eligible(m, activeTarget)" :title="t('macros.runActive')" @click="runMacro(m)">
            <PlayIcon :size="12" />
          </button>
          <div class="macro__info" @dblclick="edit(m)">
            <span class="macro__name truncate">{{ m.name }}</span>
            <span v-if="m.shortcut || m.sessionId !== undefined || m.filePath" class="macro__scope truncate">
              {{ scopeLabel(m) }}
            </span>
            <span class="macro__preview truncate mono">{{ firstLine(m.text) }}</span>
          </div>
          <div class="macro__actions">
            <button
              class="macro__action"
              :disabled="matching(m).length < 2"
              :title="t('macros.runAll', { n: matching(m).length })"
              @click="runMacro(m, true)"
            >
              <CopyPlusIcon :size="12" />
            </button>
            <button class="macro__action" :title="t('common.edit')" @click="edit(m)"><PencilIcon :size="12" /></button>
            <button class="macro__action macro__action--danger" :title="t('common.delete')" @click="removeMacro(m)"><Trash2Icon :size="12" /></button>
          </div>
        </div>
      </details>
      <div v-if="!store.macros.length" class="macros__empty">
        <ZapIcon :size="28" />
        <i18n-t keypath="macros.empty" tag="p" scope="global"><template #br><br /></template></i18n-t>
      </div>
    </div>

    <div class="macros__footer">
      <button class="macros__new" @click="edit(null)"><PlusIcon :size="13" /> {{ t('macros.newMacro') }}</button>
    </div>

    <!-- Editor -->
    <Teleport to="body">
      <div v-if="draft" class="medit-overlay" v-on="backdrop" @keydown.esc="draft = null">
        <div class="medit" role="dialog" aria-modal="true">
          <div class="medit__header">{{ draft.id ? t('macros.editMacro') : t('macros.newMacro') }}</div>
          <div class="medit__body">
            <label class="medit__field">
              <span class="medit__label">{{ t('common.name') }}</span>
              <input ref="nameInput" v-model="draft.name" class="medit__input" :placeholder="t('macros.namePlaceholder')" />
            </label>
            <div class="options">
              <label class="medit__field">
                <span class="medit__label">{{ t('macros.folder') }}</span>
                <input v-model="draft.folder" class="medit__input" list="macro-folders" :placeholder="t('macros.unfiled')" />
                <datalist id="macro-folders"><option v-for="folder in folders.keys()" :key="folder" :value="folder" /></datalist>
              </label>
              <label class="medit__field">
                <span class="medit__label">{{ t('macros.shortcut') }}</span>
                <select v-model="draft.shortcut" class="medit__input">
                  <option :value="undefined">{{ t('macros.none') }}</option>
                  <option v-for="n in 9" :key="n" :value="n" :disabled="store.macros.some(m => m.id !== draft?.id && m.shortcut === n)">Ctrl+Alt+{{ n }}</option>
                </select>
              </label>
            </div>
            <label class="medit__field">
              <span class="medit__label">{{ t('macros.session') }}</span>
              <select v-model="draft.sessionId" class="medit__input">
                <option :value="undefined">{{ t('macros.all') }}</option>
                <option v-if="missing" disabled :value="draft.sessionId">{{ t('macros.missing') }}</option>
                <option v-for="s in terminalSessions" :key="s.id" :value="s.id">{{ s.name }} · {{ s.host }}</option>
              </select>
            </label>
            <div class="medit__check">
              <input ref="scriptFile" hidden type="file" accept=".sh" @change="importScript" />
              <button class="medit__btn medit__btn--ghost" @click="scriptFile?.click()">{{ t('common.importShell') }}</button>
              <button v-if="native && !draft.filePath" class="medit__btn medit__btn--ghost" @click="linkScript">{{ t('macros.link') }}</button>
              <button v-if="draft.filePath" class="medit__btn medit__btn--ghost" @click="draft.filePath = undefined">{{ t('macros.unlink') }}</button>
              <select v-model="draft.shell" class="medit__input" :aria-label="t('macros.commands')">
                <option v-if="!draft.filePath" :value="undefined">{{ t('macros.commands') }}</option>
                <option value="sh">sh</option>
                <option value="bash">bash</option>
              </select>
            </div>
            <small v-if="draft.filePath" class="linked">{{ draft.filePath }} · {{ t('macros.linked') }}</small>
            <small v-else-if="draft.shell">{{ t(validScript(draft.text) || !draft.text ? 'common.shellHint' : 'common.badShell') }}</small>
            <label class="medit__field">
              <span v-if="!draft.shell" class="medit__label">{{ t('macros.commands') }} <span class="medit__hint">{{ t('macros.onePerLine') }}</span></span>
              <textarea
                v-model="draft.text"
                :readonly="!!draft.filePath"
                class="medit__input medit__textarea mono"
                rows="7"
                spellcheck="false"
                placeholder="sudo systemctl restart nginx&#10;systemctl status nginx --no-pager"
              />
            </label>
            <label class="medit__check">
              <input v-model="draft.parameters" type="checkbox" />
              {{ t('macros.params') }} <code v-pre>{{name}}</code>
            </label>
            <label class="medit__check">
              <input v-model="draft.sendEnter" type="checkbox" />
              {{ t('macros.sendEnter') }}
            </label>
          </div>
          <div class="medit__footer">
            <button class="medit__btn medit__btn--ghost" @click="draft = null">{{ t('common.cancel') }}</button>
            <button class="medit__btn medit__btn--primary" :disabled="!canSave" @click="saveDraft">{{ t('common.save') }}</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick } from 'vue'
import { PlayIcon, PencilIcon, Trash2Icon, PlusIcon, ZapIcon, CopyPlusIcon } from 'lucide-vue-next'
import { useMacrosStore } from '@/stores/macros'
import { useTabsStore } from '@/stores/tabs'
import { validScript, decodeScript, readScript, type Macro } from '@/utils/macros'
import { eligible, runMacro } from '@/composables/macroRunner'
import { useSessionsStore } from '@/stores/sessions'
import { hasTerminal } from '@/composables/terminalRegistry'
import { confirmDialog, notify } from '@/utils/dialogs'
import { useI18n } from 'vue-i18n'
import { useBackdropClose } from '@/composables/useBackdropClose'

const store = useMacrosStore()
const tabs = useTabsStore()
const { t } = useI18n()
const backdrop = useBackdropClose(() => { draft.value = null })

/** Connected terminal tabs (SSH, Telnet, serial) that can receive input. */
const targets = computed(() =>
  tabs.tabs.filter(t => t.status === 'connected' && hasTerminal(t.id)))

const activeTarget = computed(() => {
  const active = tabs.activeTab
  return active && targets.value.some(t => t.id === active.id) ? active : null
})

function firstLine(text: string) {
  return text.split(/\r?\n/).find(l => l.trim()) ?? ''
}

const native = '__TAURI_INTERNALS__' in window
const sessions = useSessionsStore()
const terminalSessions = computed(() => sessions.allSessions.filter(s => ['ssh', 'sftp', 'telnet', 'serial', 'local'].includes(s.type)))
const folders = computed(() => {
  const result = new Map<string, Macro[]>()
  for (const macro of store.macros) {
    const key = macro.folder || ''
    if (!result.has(key)) result.set(key, [])
    result.get(key)!.push(macro)
  }
  return result
})
function scopeLabel(m: Macro) {
  const session = terminalSessions.value.find(s => s.id === m.sessionId)
  return [m.shortcut && 'Ctrl+Alt+' + m.shortcut, m.sessionId !== undefined && (session?.name ?? t('macros.missing')),
    m.filePath && t('macros.fromFile')].filter(Boolean).join(' · ')
}
function matching(m: Macro) {
  return targets.value.filter(tab => eligible(m, tab))
}

async function removeMacro(m: Macro) {
  if (await confirmDialog(t('macros.confirmDelete', { name: m.name }), { okLabel: t('common.delete') })) store.remove(m.id)
}

// ── Editor ────────────────────────────────────────────────────────────────
const draft = ref<(Omit<Macro, 'id'> & { id?: string }) | null>(null)
const nameInput = ref<HTMLInputElement>()
const missing = computed(() => draft.value?.sessionId !== undefined && !terminalSessions.value.some(s => s.id === draft.value?.sessionId))
const canSave = computed(() => !missing.value && !!draft.value?.name.trim() && !!draft.value.text.trim()
  && (!draft.value.shell || validScript(draft.value.text)))

const scriptFile = ref<HTMLInputElement>()
async function importScript() {
  const file = scriptFile.value?.files?.[0]
  const current = draft.value
  if (!file || !scriptFile.value || !current) return
  scriptFile.value.value = ''
  try {
    if (file.size > 65536 || !/\.sh$/i.test(file.name)) throw new Error()
    const text = decodeScript(await file.arrayBuffer())
    if (draft.value === current) applyScript(file.name, text)
  } catch {
    notify(t('common.badShell'), 'warning')
  }
}

function applyScript(name: string, text: string, path?: string) {
  const current = draft.value
  if (!current) return
  current.filePath = path
  current.name ||= name.replace(/\.sh$/i, '')
  current.text = text
  current.shell = /^#![^\n]*\bbash\b/.test(text) ? 'bash' : 'sh'
}

async function linkScript() {
  const current = draft.value
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ multiple: false, filters: [{ name: 'Shell', extensions: ['sh'] }] })
    if (!path) return
    const text = await readScript(path)
    if (current === draft.value) applyScript(path.split(/[\\/]/).pop()!, text, path)
  } catch {
    notify(t('macros.readError'), 'warning')
  }
}

function edit(m: Macro | null) {
  draft.value = m ? { ...m } : { name: '', text: '', sendEnter: true }
  nextTick(() => nameInput.value?.focus())
}

function saveDraft() {
  if (!draft.value || !canSave.value) return
  store.save({ ...draft.value, folder: draft.value.folder?.trim() || undefined, name: draft.value.name.trim() })
  draft.value = null
}
</script>

<style scoped>
.macros { display: flex; flex-direction: column; height: 100%; overflow: hidden; }

.macros__target {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 8px 4px;
  padding: 6px 8px;
  border-radius: var(--r-sm);
  background: var(--bg-elevated);
  font-size: 11px;
}
.macros__target-label { color: var(--text-muted); }
.macros__target-name { color: var(--color-success); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.macros__target-name--none { color: var(--text-muted); font-weight: 400; }

summary { cursor: pointer; font-size: 12px; font-weight: 600; padding: 8px; color: var(--text-secondary); overflow-wrap: anywhere; }
.macro__scope { font-size: 10px; color: var(--accent-blue); }
.options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.linked { overflow-wrap: anywhere; }
.macros__list { flex: 1; overflow-y: auto; padding: 4px; }

.macro {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px;
  border-radius: var(--r-xs);
}
.macro:hover { background: var(--bg-hover); }
.macro:hover .macro__actions { opacity: 1; }

.macro__run {
  display: flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; flex-shrink: 0;
  border-radius: var(--r-xs);
  color: var(--color-success);
  background: var(--bg-elevated);
}
.macro__run:hover:not(:disabled) { background: var(--bg-active); }
.macro__run:disabled { opacity: .35; cursor: not-allowed; }

.macro__info { flex: 1; min-width: 0; display: flex; flex-direction: column; cursor: default; }
.macro__name { font-size: 12px; color: var(--text-primary); }
.macro__preview { font-size: 10px; color: var(--text-muted); }

.macro__actions { display: flex; gap: 1px; opacity: 0; transition: opacity var(--ease-fast); }
.macro__action {
  display: flex; align-items: center; justify-content: center;
  width: 22px; height: 22px;
  border-radius: var(--r-xs);
  color: var(--text-muted);
}
.macro__action:hover:not(:disabled) { color: var(--text-primary); background: var(--bg-active); }
.macro__action--danger:hover:not(:disabled) { color: var(--color-danger); }
.macro__action:disabled { opacity: .35; cursor: not-allowed; }

.macros__empty {
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  padding: 40px 16px;
  color: var(--text-muted); font-size: 12px; line-height: 1.6; text-align: center;
}

.macros__footer { padding: 8px; border-top: 1px solid var(--border-subtle); }
.macros__new {
  display: flex; align-items: center; justify-content: center; gap: 5px;
  width: 100%; height: 28px;
  border-radius: var(--r-sm);
  background: var(--bg-active);
  border: 1px solid var(--accent-blue-dim);
  color: var(--accent-blue);
  font-size: 12px; font-weight: 500;
}
.macros__new:hover { background: var(--bg-hover); }

.truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mono { font-family: var(--font-mono); }

/* Editor */
.medit-overlay {
  position: fixed; inset: 0; z-index: 1000;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, .6);
  backdrop-filter: blur(3px);
}
.medit {
  width: 510px; max-width: calc(100vw - 32px);
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 24px 80px rgba(0, 0, 0, .5);
  max-height: 92vh;
  overflow: auto;
}
.medit__header {
  padding: 12px 16px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px; font-weight: 600; color: var(--text-primary);
}
.medit__body { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; }
.medit__field { min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.medit__label { font-size: 12px; font-weight: 500; color: var(--text-secondary); }
.medit__hint { font-weight: 400; color: var(--text-muted); margin-left: 4px; }
.medit__input {
  min-width: 0;
  padding: 7px 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  font-size: 13px;
  color: var(--text-primary);
}
.medit__input:focus { outline: none; border-color: var(--accent-blue); }
.medit__textarea { resize: vertical; min-height: 110px; font-size: 12px; line-height: 1.5; }
.medit__check { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-secondary); }
.medit__footer {
  display: flex; justify-content: flex-end; gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid var(--border-subtle);
}
.medit__btn { height: 30px; padding: 0 14px; border-radius: var(--r-sm); font-size: 12px; font-weight: 500; }
.medit__btn--ghost { color: var(--text-secondary); }
.medit__btn--ghost:hover { color: var(--text-primary); background: var(--bg-hover); }
.medit__btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.medit__btn--primary:disabled { opacity: .4; cursor: not-allowed; }
</style>
