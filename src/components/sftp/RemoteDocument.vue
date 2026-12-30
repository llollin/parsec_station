<template>
  <dialog ref="dialog" :aria-label="file.name" @cancel.prevent="close" @keydown.capture="onKey">
    <div class="document">
      <header>
        <FileTextIcon v-if="!image" :size="18" /><ImageIcon v-else :size="18" />
        <div class="identity">
          <strong>{{ file.name }}{{ dirty ? ' •' : '' }}</strong>
          <small :title="file.path">{{ target.proto.toUpperCase() }} · {{ file.path }}</small>
        </div>
        <button v-if="dirty" :disabled="saving" @click="saveCopy">{{ t('editor.copy') }}</button>
        <button v-if="ready && !editing && !image" class="primary" @click="edit">
          <PencilIcon :size="14" />{{ t('files.edit') }}
        </button>
        <button v-if="editing" class="primary" :disabled="!dirty || saving || conflict !== null" @click="save()">
          <SaveIcon :size="14" />{{ saving ? t('editor.saving') : t('common.save') }} · Ctrl+S
        </button>
        <button :disabled="saving" :title="t('common.close')" @click="close"><XIcon :size="17" /></button>
      </header>
      <div v-if="conflict !== null" class="notice" role="alert">
        <span>{{ t('editor.conflict') }}</span>
        <button @click="showServer = !showServer">{{ t(showServer ? 'editor.mine' : 'editor.server') }}</button>
        <button :disabled="saving" @click="useServer">{{ t('editor.reload') }}</button>
        <button class="danger" :disabled="saving" @click="save(true)">{{ t('editor.overwrite') }}</button>
      </div>
      <div v-if="error" class="notice danger" role="alert">
        <span>{{ error }}</span>
        <button v-if="!ready" @click="load">{{ t('common.retry') }}</button>
      </div>
      <div v-if="loading" class="center">{{ t('editor.loading') }}</div>
      <div v-if="image" class="center image">
        <img :src="image" :alt="file.name" @load="dimensions" @error="error = t('editor.invalidImage')" />
      </div>
      <pre v-if="showServer" tabindex="0">{{ conflict }}</pre>
      <div v-show="ready && !image && !showServer" ref="host" class="code" />
      <footer>
        <span>{{ image || !editing ? t('editor.preview') : t('editor.edit') }}</span>
        <span>{{ info }}</span>
        <span v-if="editing">{{ dirty ? t('editor.unsaved') : saved ? t('editor.saved') : '' }}</span>
        <span v-if="ready">{{ (size / 1024).toFixed(1) }} KiB</span>
      </footer>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { invoke } from '@tauri-apps/api/core'
import { FileTextIcon, ImageIcon, PencilIcon, SaveIcon, XIcon } from 'lucide-vue-next'
import { basicSetup } from 'codemirror'
import { EditorState, Compartment } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { oneDark } from '@codemirror/theme-one-dark'
import { useThemeStore } from '@/stores/theme'
import { currentDocument, documentDirty as dirty, documentSaving as saving, type DocumentTarget } from '@/composables/remoteDocument'
import { decodeText, imageType, textFormat, DocumentRevision, MAX_PREVIEW } from '@/utils/documentContent'
import { editorLanguage } from '@/utils/editorLanguage'
import { backendError } from '@/utils/backendError'
import { confirmDialog } from '@/utils/dialogs'

const { target } = defineProps<{ target: DocumentTarget }>()
const { t } = useI18n()
const { file, proto, tabId } = target
const address = { proto, tabId, path: file.path }
const theme = useThemeStore()
const dialog = ref<HTMLDialogElement>()
const host = ref<HTMLElement>()
const image = ref('')
const info = ref('')
const size = ref(0)
const loading = ref(false)
const ready = ref(false)
const editing = ref(false)
const saved = ref(false)
const error = ref('')
const conflict = ref<string | null>(null)
const showServer = ref(false)
const mode = new Compartment()
let view: EditorView | undefined
let revision: DocumentRevision
let bom = ''
let disposed = false

function message(err: unknown) {
  const reason = err instanceof Error ? err.message : String(err)
  if (reason === 'DOCUMENT_TOO_LARGE') return t('editor.limit')
  if (reason === 'DOCUMENT_TEXT_LIMIT') return t('editor.textLimit')
  if (reason === 'DOCUMENT_BINARY') return t('editor.binary')
  return backendError(err)
}

function permissions(write: boolean) {
  return [EditorState.readOnly.of(!write), EditorView.editable.of(write)]
}

function renderText(raw: string, write: boolean) {
  const format = textFormat(raw)
  bom = format.bom
  size.value = new TextEncoder().encode(raw).length
  info.value = 'UTF-8' + (bom ? ' BOM' : '') + ' · ' + (format.eol === '\r\n' ? 'CRLF' : format.eol === '\r' ? 'CR' : 'LF')
  view?.destroy()
  view = new EditorView({
    parent: host.value,
    doc: format.text,
    extensions: [
      basicSetup, theme.active.kind === 'dark' ? oneDark : [],
      mode.of(permissions(write)), EditorState.lineSeparator.of(format.eol),
      editorLanguage(file.name, format.text),
      EditorView.updateListener.of(update => {
        if (!update.docChanged) return
        dirty.value = revision.isDirty(update.state)
        if (!dirty.value) { conflict.value = null; error.value = '' }
      }),
    ],
  })
  revision = new DocumentRevision(raw, bom, view.state)
  dirty.value = false
  editing.value = write
  if (write) nextTick(() => view?.focus())
}

function edit() {
  editing.value = true
  view?.dispatch({ effects: mode.reconfigure(permissions(true)) })
  view?.focus()
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    if (file.size > MAX_PREVIEW) throw new Error('DOCUMENT_TOO_LARGE')
    const data = await invoke<ArrayBuffer>('read_remote_document', address)
    if (disposed) return
    const bytes = new Uint8Array(data)
    const type = imageType(bytes)
    if (type) {
      image.value = URL.createObjectURL(new Blob([bytes], { type }))
      size.value = bytes.length
      info.value = type.slice(6).toUpperCase()
    } else {
      renderText(decodeText(bytes), !target.preview)
    }
    ready.value = true
    await nextTick()
    view?.requestMeasure()
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}

function dimensions(event: Event) {
  const img = event.target as HTMLImageElement
  info.value += ' · ' + img.naturalWidth + ' × ' + img.naturalHeight
}

async function save(overwrite = false) {
  if (!view || !editing.value || !dirty.value || saving.value || (conflict.value !== null && !overwrite)) return
  saving.value = true
  error.value = ''
  try {
    const result = await revision.save(view.state, conflict.value, edit =>
      invoke<string | null>('save_remote_document', { ...address, edit }))
    if (result.conflict !== null) {
      conflict.value = result.conflict
      return
    }
    size.value = result.length
    dirty.value = revision.isDirty(view.state)
    saved.value = true
    conflict.value = null
    showServer.value = false
    target.refresh()
  } catch (e) {
    error.value = t('editor.failed', { error: message(e) })
  } finally {
    saving.value = false
  }
}

async function useServer() {
  if (conflict.value === null || !await confirmDialog(t('editor.discard'))) return
  renderText(conflict.value, true)
  conflict.value = null
  showServer.value = false
  saved.value = false
  error.value = ''
}

async function saveCopy() {
  try {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const path = await save({ defaultPath: file.name.replace(/[\\/]/g, '_') })
    if (path && view) await invoke('export_write_file', { path, contents: bom + view.state.sliceDoc() })
  } catch (e) {
    error.value = message(e)
  }
}

function onKey(e: KeyboardEvent) {
  if ((dirty.value || saving.value) && (e.key === 'F5' || (e.ctrlKey && e.code === 'KeyR'))) {
    e.preventDefault()
    return
  }
  if (e.ctrlKey && e.code === 'KeyS') {
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat) void save()
  }
}

async function close() {
  if (saving.value || (dirty.value && !await confirmDialog(t('editor.discard')))) return
  dirty.value = false
  dialog.value?.close()
  currentDocument.value = null
}

onMounted(() => { dialog.value?.showModal(); void load() })
onUnmounted(() => {
  disposed = true
  view?.destroy()
  if (image.value) URL.revokeObjectURL(image.value)
})
</script>

<style scoped>
dialog {
  margin: auto; width: min(1120px, 94vw); height: 85vh; padding: 0;
  background: var(--bg-panel); color: var(--text-primary);
  border: 1px solid var(--border-default); border-radius: var(--r-lg);
  box-shadow: 0 20px 70px #0006;
}
dialog::backdrop { background: #0008; }
.document { height: 100%; display: flex; flex-direction: column; font-size: 13px; }
header, footer, .notice, button { display: flex; align-items: center; gap: 10px; }
header, footer, .notice { padding: 10px 14px; flex-wrap: wrap; }
header { border-bottom: 1px solid var(--border-default); }
.identity { flex: 1; min-width: 90px; }
strong, small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
small, footer { font-size: 11px; color: var(--text-muted); }
small { margin-top: 3px; user-select: text; }
button { padding: 7px 10px; background: var(--bg-elevated); color: inherit; border-radius: var(--r-sm); }
button:hover { background: var(--bg-hover); }
button.primary { color: white; background: var(--accent-blue); }
button:disabled { opacity: .5; cursor: default; }
.notice { color: var(--color-warning); background: var(--bg-sidebar); }
.notice span { flex: 1; min-width: 200px; overflow-wrap: anywhere; user-select: text; }
.danger { color: var(--color-danger); }
.code, .center, pre { flex: 1; min-height: 0; overflow: auto; background: var(--bg-app); }
.center { display: grid; place-items: center; }
.image { grid-template: minmax(0, 1fr) / minmax(0, 1fr); padding: 12px; }
img { max-width: 100%; max-height: 100%; object-fit: contain; }
pre { padding: 14px; user-select: text; }
.code :deep(.cm-editor) { height: 100%; outline: none; }
.code :deep(.cm-scroller) { font-family: var(--font-mono); font-size: 14px; }
.code :deep(.cm-content), .code :deep(.cm-line) { user-select: text; }
footer { border-top: 1px solid var(--border-default); }
footer span:last-child { margin-left: auto; }
</style>
