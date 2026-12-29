<template>
  <div class="picker">
    <button type="button" :title="t('common.resetIcon')" :aria-pressed="!modelValue" @click="emit('update:modelValue', '')"><RotateCcw :size="14" /></button>
    <button v-for="(_, key) in icons" :key="key" type="button" :title="key" :aria-pressed="modelValue === key" @click="emit('update:modelValue', key)">
      <TreeIcon :value="key" />
    </button>
    <button type="button" :title="t('common.customIcon')" @click="file?.click()">
      <TreeIcon v-if="modelValue?.startsWith('data:')" :value="modelValue" />
      <ImagePlus v-else :size="15" />
    </button>
    <input ref="file" hidden type="file" accept="image/png,image/jpeg,image/webp" @change="upload" />
    <small v-if="error">{{ t('common.badIcon') }}</small>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RotateCcw, ImagePlus } from 'lucide-vue-next'
import TreeIcon, { icons } from './TreeIcon.vue'

defineProps<{ modelValue?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()
const file = ref<HTMLInputElement>()
const error = ref(false)

function upload() {
  const image = file.value?.files?.[0]
  if (!image || !file.value) return
  file.value.value = ''
  error.value = image.size > 65536 || !/^image\/(png|jpeg|webp)$/.test(image.type)
  if (error.value) return
  const reader = new FileReader()
  reader.onerror = () => { error.value = true }
  reader.onload = () => emit('update:modelValue', String(reader.result))
  reader.readAsDataURL(image)
}
</script>

<style scoped>
.picker { display: flex; flex-wrap: wrap; gap: 3px; padding: 4px; color: var(--text-secondary); }
button { display: grid; place-items: center; width: 26px; height: 26px; border-radius: var(--r-xs); }
button:hover { background: var(--bg-hover); }
button[aria-pressed=true] { outline: 1px solid var(--accent-blue); background: var(--bg-active); }
small { color: var(--color-danger); }
</style>
