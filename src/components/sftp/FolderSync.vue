<template>
  <dialog ref="panel" :aria-label="t('manager.sync')" @keydown.stop @close="emit('close')">
    <header>
      <strong>{{ t('manager.sync') }}</strong>
      <button :title="t('common.close')" @click="panel?.close()"><XIcon :size="16" /></button>
    </header>
    <div class="directions">
      <button v-for="key in directions" :key="key" :aria-pressed="direction === key" @click="compare(key)">
        {{ key === 'upload' ? '↑' : '↓' }} {{ t('manager.' + key) }}
      </button>
      <button :title="t('manager.compare')" @click="compare(direction)"><RefreshCwIcon :size="14" /></button>
    </div>
    <p class="paths">{{ direction === 'upload' ? local : remote }} → {{ direction === 'upload' ? remote : local }}</p>
    <p>{{ t('manager.hint') }}</p>
    <p v-if="scanning">{{ t('manager.comparing') }}</p>
    <p v-else-if="error" class="warning">{{ error }}</p>
    <p v-else-if="!rows.length">{{ t('manager.same') }}</p>
    <template v-else>
      <p v-if="rows.some(row => row.action === 'skip')">{{ t('manager.skipped') }}</p>
      <div class="choices">
        <button @click="selectAll">{{ t('manager.all') }}</button>
        <button @click="selected.clear()">{{ t('manager.clear') }}</button>
      </div>
      <div class="results">
        <label v-for="(row, i) in rows" :key="i" :class="{ warning: row.target }">
          <input v-model="selected" type="checkbox" :disabled="row.action === 'skip'" :value="row.relative" />
          <span>{{ row.relative }}{{ row.source.isDir ? '/' : '' }}</span>
          <small v-if="!row.source.isDir">{{ size(row.source.size) }}<template v-if="row.target"> / {{ size(row.target.size) }}</template></small>
          <small>{{ t('manager.' + row.action) }}</small>
        </label>
      </div>
    </template>
    <p v-if="confirmed" class="warning">{{ t('manager.overwrite', { n: replacements }) }}</p>
    <footer>
      <button @click="panel?.close()">{{ t('common.cancel') }}</button>
      <button class="primary" :disabled="!selected.size || scanning || !!error" @click="start">
        {{ confirmed ? t('manager.replace') : t('manager.copy', { n: selected.size }) }}
      </button>
    </footer>
  </dialog>
</template>

<script setup lang="ts">
import { computed, watch, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { RefreshCwIcon, XIcon } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { compareFolders, syncSteps, type SyncRow } from '@/utils/folderSync'
import { enqueue, type Direction } from '@/composables/transfers'
import { backendError } from '@/utils/backendError'
import type { RemoteFs } from '@/utils/remoteFs'

const props = defineProps<{ fs: RemoteFs; local: string; remote: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const directions = ['upload', 'download'] as const
const panel = ref<HTMLDialogElement>()
const direction = ref<Direction>('upload')
const scanning = ref(false)
const rows = shallowRef<SyncRow[]>([])
const selected = ref(new Set<string>())
const error = ref('')
let revision = 0

function size(bytes: number) {
  return bytes.toLocaleString() + ' ' + t('files.sizeUnits').split(',')[0]
}

async function compare(key: Direction) {
  const id = ++revision
  direction.value = key
  scanning.value = true
  rows.value = []
  selected.value.clear()
  error.value = ''
  try {
    const list = await compareFolders(props.fs, props.local, props.remote, key, () => id !== revision)
    if (id !== revision) return
    rows.value = list
    selected.value = new Set(list.filter(r => r.action === 'create').map(r => r.relative))
  } catch (e) {
    if (id === revision) error.value = backendError(e)
  } finally {
    if (id === revision) scanning.value = false
  }
}

function selectAll() {
  selected.value = new Set(rows.value.filter(r => r.action !== 'skip').map(r => r.relative))
}

function start() {
  const { local, remote, fs } = props
  const key = direction.value
  const chosen = rows.value.filter(r => selected.value.has(r.relative) && r.action !== 'skip')
  if (!chosen.length) return
  const overwrites = chosen.filter(r => r.target).length
  if (overwrites && !confirmed.value) {
    confirmed.value = true
    return
  }
  enqueue(fs, key, t('manager.sync'), key === 'upload' ? remote : local, async cancelled =>
    syncSteps(fs, key, chosen, await compareFolders(fs, local, remote, key, cancelled), cancelled))
  panel.value?.close()
}
const confirmed = ref(false)
const replacements = computed(() => rows.value.filter(r => r.target && selected.value.has(r.relative)).length)
watch(selected, () => { confirmed.value = false }, { deep: true })
onMounted(() => { panel.value?.showModal(); void compare(direction.value) })
onUnmounted(() => { revision++ })
</script>

<style scoped>
dialog { margin: auto; width: min(690px, 94vw); max-height: 90vh; overflow: auto; padding: 18px; border: 1px solid var(--border-default); border-radius: var(--r-lg); background: var(--bg-sidebar); color: var(--text-primary); font-size: 13px; }
dialog::backdrop { background: #0008; }
header, footer, .directions, .choices, label { display: flex; align-items: center; gap: 8px; }
header { justify-content: space-between; font-size: 15px; }
.directions, footer { margin-top: 14px; }
footer { justify-content: flex-end; }
p { margin: 10px 0; color: var(--text-secondary); font-size: 12px; }
.paths { font-family: var(--font-mono); color: var(--text-primary); overflow-wrap: anywhere; }
button { padding: 7px 10px; border-radius: var(--r-sm); background: var(--bg-elevated); }
button:hover { background: var(--bg-hover); }
button[aria-pressed=true] { color: var(--accent-blue); background: var(--bg-active); }
button.primary { background: var(--accent-blue); color: var(--accent-fg); }
button:disabled { opacity: .5; }
.choices button { font-size: 12px; background: transparent; color: var(--accent-blue); }
.results { max-height: 42vh; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: var(--r-sm); }
label { padding: 8px; cursor: pointer; border-bottom: 1px solid var(--border-subtle); }
label:hover { background: var(--bg-hover); }
label span { flex: 1; overflow-wrap: anywhere; }
small { max-width: 24%; text-align: right; }
.warning { color: var(--color-warning); }
</style>
