<template>
  <Teleport to="body">
    <div class="pdlg-overlay" @keydown.stop @keydown.esc="$emit('cancel')" v-on="backdrop">
      <form class="pdlg" role="dialog" aria-modal="true" @submit.prevent="submit">
        <div class="pdlg__header">{{ t('perms.title') }}</div>
        <div class="pdlg__files mono" :title="names">{{ names }}</div>

        <table class="pdlg__grid">
          <thead>
            <tr><th /><th>{{ t('perms.read') }}</th><th>{{ t('perms.write') }}</th><th>{{ t('perms.exec') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="(who, row) in WHO" :key="who">
              <td class="pdlg__who">{{ t(`perms.${who}`) }}</td>
              <td v-for="col in 3" :key="col">
                <input type="checkbox" :checked="has(row, col - 1)" @change="flip(row, col - 1)" />
              </td>
            </tr>
          </tbody>
        </table>

        <div class="pdlg__octal">
          <label class="pdlg__label">{{ t('perms.octal') }}</label>
          <input ref="octalEl" v-model="octal" class="pdlg__input mono" maxlength="4" spellcheck="false" />
          <span class="pdlg__str mono">{{ valid !== null ? permString(valid) : '' }}</span>
        </div>

        <div class="pdlg__footer">
          <button type="button" class="pdlg__btn pdlg__btn--ghost" @click="$emit('cancel')">{{ t('common.cancel') }}</button>
          <button type="submit" class="pdlg__btn pdlg__btn--primary" :disabled="valid === null">{{ t('common.ok') }}</button>
        </div>
      </form>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBackdropClose } from '@/composables/useBackdropClose'
import { permString, parseOctal, toOctal } from '@/utils/perms'

const props = defineProps<{ names: string; mode: number }>()
const emit = defineEmits<{ submit: [mode: number]; cancel: [] }>()
const { t } = useI18n()
const backdrop = useBackdropClose(() => emit('cancel'))

const WHO = ['owner', 'group', 'others'] as const

const octal = ref(toOctal(props.mode))
const valid = computed(() => parseOctal(octal.value))
const octalEl = ref<HTMLInputElement>()

/** Bit for row (owner/group/others) and column (r/w/x) */
const bit = (row: number, col: number) => 0o400 >> (row * 3 + col)
const has = (row: number, col: number) => ((valid.value ?? 0) & bit(row, col)) !== 0

function flip(row: number, col: number) {
  octal.value = toOctal((valid.value ?? 0) ^ bit(row, col))
}

function submit() {
  if (valid.value !== null) emit('submit', valid.value)
}

onMounted(() => octalEl.value?.select())
</script>

<style scoped>
.pdlg-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(13, 17, 23, 0.75);
  backdrop-filter: blur(4px);
  z-index: 1000;
}
.pdlg {
  width: 300px;
  max-width: calc(100% - 24px);
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-md);
  box-shadow: 0 16px 48px rgba(0, 0, 0, .5);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.pdlg__header { font-size: 13px; font-weight: 600; color: var(--text-primary); }
.pdlg__files { font-size: 11px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pdlg__grid { border-collapse: collapse; font-size: 12px; color: var(--text-secondary); }
.pdlg__grid th { font-weight: 500; font-size: 11px; color: var(--text-muted); padding: 2px 6px; }
.pdlg__grid td { text-align: center; padding: 3px 6px; }
.pdlg__grid td.pdlg__who { text-align: left; }
.pdlg__octal { display: flex; align-items: center; gap: 8px; }
.pdlg__label { font-size: 12px; color: var(--text-secondary); }
.pdlg__input {
  width: 64px;
  height: 28px;
  padding: 0 8px;
  background: var(--bg-app);
  border: 1px solid var(--border-default);
  border-radius: var(--r-xs);
  color: var(--text-primary);
  font-size: 13px;
}
.pdlg__input:focus { outline: none; border-color: var(--accent-blue); }
.pdlg__str { font-size: 12px; color: var(--text-muted); }
.pdlg__footer { display: flex; justify-content: flex-end; gap: 6px; }
.pdlg__btn { height: 28px; padding: 0 14px; border-radius: var(--r-sm); font-size: 12px; }
.pdlg__btn--ghost { color: var(--text-secondary); }
.pdlg__btn--ghost:hover { background: var(--bg-hover); color: var(--text-primary); }
.pdlg__btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.pdlg__btn--primary:disabled { opacity: .5; }
.mono { font-family: var(--font-mono); }
</style>
