<template>
  <div class="toasts">
    <TransitionGroup name="toast">
      <div v-for="item in ui.toasts" :key="item.id" class="toast" :class="`toast--${item.kind}`">
        {{ item.text }}
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
</script>

<style scoped>
.toasts {
  position: fixed;
  right: 16px;
  bottom: calc(var(--statusbar-h) + 12px);
  z-index: 900;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;
}

.toast {
  max-width: 420px;
  padding: 7px 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-emphasis);
  border-left: 3px solid var(--color-info);
  border-radius: var(--r-sm);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.4);
  font-size: 12px;
  color: var(--text-primary);
  word-break: break-word;
}
.toast--success { border-left-color: var(--color-success); }
.toast--error   { border-left-color: var(--color-danger); }

.toast-enter-active, .toast-leave-active { transition: opacity var(--ease-normal), transform var(--ease-normal); }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateY(6px); }
</style>
