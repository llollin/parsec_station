<template>
  <Teleport to="body">
    <div
      ref="menuEl"
      class="cmenu"
      :style="{ left: pos.x + 'px', top: pos.y + 'px' }"
      role="menu"
      @contextmenu.prevent
      @mousedown.stop
    >
      <template v-for="(item, i) in items" :key="i">
        <div v-if="'separator' in item" class="cmenu__sep" />
        <button
          v-else
          class="cmenu__item"
          :class="{ 'cmenu__item--danger': item.danger }"
          :disabled="item.disabled"
          role="menuitem"
          @click="run(item)"
        >
          <component :is="item.icon" v-if="item.icon" :size="13" class="cmenu__icon" />
          <span v-else class="cmenu__icon" />
          <span class="cmenu__label">{{ item.label }}</span>
          <span v-if="item.shortcut" class="cmenu__shortcut">{{ item.shortcut }}</span>
        </button>
      </template>
    </div>
  </Teleport>
</template>

<script lang="ts">
import type { Component } from 'vue'

export type MenuItem =
  | { separator: true }
  | {
      label: string
      icon?: Component
      shortcut?: string
      disabled?: boolean
      danger?: boolean
      action: () => void
    }
</script>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, nextTick } from 'vue'

const props = defineProps<{ items: MenuItem[]; x: number; y: number }>()
const emit = defineEmits<{ close: [] }>()

const menuEl = ref<HTMLElement>()
const pos = ref({ x: props.x, y: props.y })

function run(item: MenuItem) {
  if ('separator' in item || item.disabled) return
  emit('close')
  item.action()
}

const close = () => emit('close')
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
}

onMounted(() => {
  // Keep the whole menu on screen
  nextTick(() => {
    const el = menuEl.value
    if (!el) return
    const r = el.getBoundingClientRect()
    pos.value = {
      x: Math.max(4, Math.min(props.x, window.innerWidth - r.width - 4)),
      y: Math.max(4, props.y + r.height > window.innerHeight - 4 ? props.y - r.height : props.y),
    }
    el.querySelector<HTMLButtonElement>('.cmenu__item:not(:disabled)')?.focus({ preventScroll: true })
  })
  window.addEventListener('mousedown', close)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('blur', close)
  window.addEventListener('resize', close)
  window.addEventListener('wheel', close, { passive: true })
})

onUnmounted(() => {
  window.removeEventListener('mousedown', close)
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('blur', close)
  window.removeEventListener('resize', close)
  window.removeEventListener('wheel', close)
})
</script>

<style scoped>
.cmenu {
  position: fixed;
  z-index: 1000;
  min-width: 190px;
  padding: 4px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-emphasis);
  border-radius: var(--r-md);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
}

.cmenu__item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  padding: 0 10px 0 8px;
  border-radius: var(--r-xs);
  font-size: 12px;
  color: var(--text-primary);
  text-align: left;
  outline: none;
}
.cmenu__item:hover:not(:disabled),
.cmenu__item:focus-visible { background: var(--bg-hover); }
.cmenu__item:disabled { opacity: .4; cursor: default; }
.cmenu__item--danger:hover:not(:disabled) { color: var(--color-danger); }

.cmenu__icon { width: 13px; flex-shrink: 0; color: var(--text-secondary); }
.cmenu__label { flex: 1; white-space: nowrap; }
.cmenu__shortcut { font-size: 11px; color: var(--text-muted); margin-left: 16px; }

.cmenu__sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--border-default);
}
</style>
