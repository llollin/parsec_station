<template>
  <!-- Teleported: the dialog is used from the sidebar too, and there it must
       cover the whole window, not just the panel it was opened from -->
  <Teleport to="body">
    <div class="idlg-overlay" @keydown.stop v-on="backdrop">
      <div class="idlg-box" role="dialog" aria-modal="true">
        <div class="idlg-box__header">{{ title }}</div>
        <input
          class="idlg-input"
          v-model="value"
          ref="inputEl"
          :placeholder="placeholder"
          :type="type"
          :autocomplete="type === 'password' ? 'new-password' : 'off'"
          @keydown.enter="onSubmit"
          @keydown.escape="$emit('cancel')"
          spellcheck="false"
        />
        <slot />
        <div class="idlg-box__footer">
          <button class="idlg-btn idlg-btn--ghost" @click="$emit('cancel')">{{ cancelLabel }}</button>
          <button class="idlg-btn idlg-btn--primary" @click="onSubmit">{{ okLabel }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, onMounted, nextTick } from 'vue'
import { t } from '@/i18n'
import { useBackdropClose } from '@/composables/useBackdropClose'

const props = withDefaults(defineProps<{
  title: string
  initial?: string
  placeholder?: string
  okLabel?: string
  cancelLabel?: string
  selectAll?: boolean
  type?: 'text' | 'password'
  /** Passwords keep their spaces */
  trim?: boolean
}>(), {
  initial: '',
  placeholder: '',
  okLabel: () => t('common.ok'),
  cancelLabel: () => t('common.cancel'),
  selectAll: false,
  type: 'text',
  trim: true,
})

const emit = defineEmits<{
  submit: [value: string]
  cancel: []
}>()

const backdrop = useBackdropClose(() => emit('cancel'))

const value   = ref(props.initial)
const inputEl = ref<HTMLInputElement>()

function onSubmit() {
  const v = props.trim ? value.value.trim() : value.value
  if (!v) return
  emit('submit', v)
}

onMounted(() => {
  nextTick(() => {
    inputEl.value?.focus()
    if (props.selectAll) inputEl.value?.select()
  })
})
</script>

<style scoped>
.idlg-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(13, 17, 23, 0.75);
  backdrop-filter: blur(4px);
  z-index: 1000;
}

.idlg-box {
  width: 320px;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 16px 48px rgba(0, 0, 0, .4);
  overflow: hidden;
  animation: idlg-in var(--ease-normal);
}
@keyframes idlg-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }

.idlg-box__header {
  padding: 12px 16px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.idlg-input {
  width: 100%;
  height: 36px;
  padding: 0 16px;
  background: var(--bg-elevated);
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  color: var(--text-primary);
  font-size: 13px;
  font-family: var(--font-mono);
}
.idlg-input:focus { outline: none; border-bottom-color: var(--accent-blue); }

.idlg-box__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px;
}

.idlg-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: all var(--ease-fast);
}
.idlg-btn--ghost { color: var(--text-secondary); }
.idlg-btn--ghost:hover { color: var(--text-primary); background: var(--bg-hover); }
.idlg-btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.idlg-btn--primary:hover { opacity: .85; }
</style>
