<template>
  <button class="star" :class="{ saved }" :title="t('manager.bookmarks')" @click="show">
    <StarIcon :size="13" :fill="saved ? 'currentColor' : 'none'" />
  </button>
  <div ref="menu" popover class="bookmarks" @keydown.stop @click.stop>
    <button :disabled="!path" @click="toggle(path)">
      <StarIcon :size="13" /> {{ t(saved ? 'manager.remove' : 'manager.add') }}
    </button>
    <div v-for="item in entries" :key="item" class="bookmark">
      <button class="jump" :title="item" @click="menu?.hidePopover(); emit('navigate', item)">{{ item }}</button>
      <button :title="t('manager.remove')" @click="toggle(item)"><XIcon :size="13" /></button>
    </div>
  </div>
</template>

<script lang="ts">
const storageKey = 'parsec.remoteBookmarks'
const savedFolders = ref<Record<string, string[]>>({})
try {
  const data = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
  if (data && typeof data === 'object' && !Array.isArray(data)) savedFolders.value = data
} catch { /* use in-memory bookmarks */ }
</script>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { StarIcon, XIcon } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{ scope: string; path: string }>()
const emit = defineEmits<{ navigate: [path: string] }>()
const { t } = useI18n()
const ui = useUiStore()
const menu = ref<HTMLElement>()
const entries = computed(() => {
  const items = savedFolders.value[props.scope]
  return Array.isArray(items) ? items.filter(p => typeof p === 'string') : []
})
const saved = computed(() => entries.value.includes(props.path))

function toggle(path: string) {
  savedFolders.value[props.scope] = entries.value.includes(path)
    ? entries.value.filter(p => p !== path) : [path, ...entries.value]
  try {
    localStorage.setItem(storageKey, JSON.stringify(savedFolders.value))
    window.dispatchEvent(new Event('parsec-preferences'))
  } catch (error) { ui.toast(String(error), 'error') }
}
function show(e: MouseEvent) {
  const el = menu.value!
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  el.showPopover()
  el.style.left = Math.max(4, Math.min(rect.left, innerWidth - el.offsetWidth - 8)) + 'px'
  el.style.top = Math.min(rect.bottom, innerHeight - el.offsetHeight - 8) + 'px'
}
</script>

<style scoped>
.star { display: grid; place-items: center; width: 21px; color: var(--text-muted); }
.saved, .star:hover { color: var(--color-warning); }
.bookmarks { position: fixed; inset: auto; margin: 0; width: min(320px, 90vw); max-height: 45vh; overflow: auto; padding: 5px; background: var(--bg-elevated); border: 1px solid var(--border-default); border-radius: var(--r-md); color: var(--text-primary); box-shadow: 0 8px 26px #0005; }
.bookmarks button { display: flex; padding: 7px; align-items: center; gap: 7px; font-size: 12px; text-align: left; border-radius: var(--r-xs); }
.bookmarks button:hover { background: var(--bg-hover); }
.bookmarks > button { width: 100%; color: var(--accent-blue); }
.bookmark { display: flex; }
.jump { flex: 1; overflow-wrap: anywhere; font-family: var(--font-mono); }
</style>
