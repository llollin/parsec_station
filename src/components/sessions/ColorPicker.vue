<template>
  <div class="colors" :aria-label="t('tree.color')" role="group">
    <button v-for="(hex, key) in colors" :key="key" type="button" :title="t('tree.' + key)"
      :aria-pressed="(modelValue || '') === hex" :style="{ backgroundColor: hex }"
      @click.stop="$emit('update:modelValue', hex)">
      <X v-if="!hex" :size="12" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
defineProps<{ modelValue?: string }>()
defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()
const colors = { none: '', red: '#ef6262', orange: '#f2a74a', green: '#45bd83', blue: '#52a5ed', purple: '#a380f0', pink: '#eb78b6' }
</script>

<style scoped>
.colors { display: flex; gap: 8px; align-items: center; padding: 8px; }
button { width: 14px; height: 14px; border-radius: 50%; display: grid; place-items: center; color: var(--text-secondary); }
button:hover, button[aria-pressed=true] { outline: 1px solid var(--text-primary); outline-offset: 2px; }
</style>
