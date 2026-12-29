<template>
  <dialog ref="dialog" @close="pendingRun = undefined" @keydown.stop>
    <h3>{{ run.macro.name }}</h3>
    <p>{{ t('macros.runsIn') }} · {{ run.targets.map(tab => tab.title + ' (' + tab.host + ')').join(', ') }}</p>
    <p v-if="run.macro.filePath">{{ t('macros.fromFile') }} · {{ run.macro.filePath }}</p>
    <label v-for="name in run.names" :key="name">
      {{ name }}
      <input :value="values.get(name)" autocomplete="off" @input="values.set(name, ($event.target as HTMLInputElement).value)" />
    </label>
    <p v-if="run.names.length">{{ t('macros.paramHint') }}</p>
    <strong>{{ t('macros.preview') }}</strong>
    <pre>{{ preview }}</pre>
    <footer>
      <button @click="dialog?.close()">{{ t('common.cancel') }}</button>
      <button class="send" :disabled="!ready" @click="submit">{{ t(run.targets.length > 1 ? 'macros.sendToAll' : 'macros.send') }}</button>
    </footer>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { pendingRun, deliver } from '@/composables/macroRunner'
import { fillParameters, validScript } from '@/utils/macros'

const { t } = useI18n()
const run = pendingRun.value!
const dialog = ref<HTMLDialogElement>()
const values = reactive(new Map<string, string>())
const preview = computed(() => fillParameters(run.macro.text, values))
const ready = computed(() => run.names.every(name => values.get(name) && !/[\x00-\x1f\x7f]/.test(values.get(name)!))
  && (!run.macro.shell || validScript(preview.value)))

function submit() {
  if (!ready.value || !dialog.value?.open) return
  dialog.value.close()
  deliver({ ...run.macro, text: preview.value }, run.targets)
}
onMounted(() => dialog.value?.showModal())
</script>

<style scoped>
dialog { margin: auto; padding: 18px; width: min(520px, 94vw); max-height: 88vh; overflow: auto; border: 1px solid var(--border-default); border-radius: var(--r-lg); background: var(--bg-sidebar); color: var(--text-primary); font-size: 13px; overflow-wrap: anywhere; }
dialog::backdrop { background: #0008; }
p, label { display: block; margin: 10px 0; color: var(--text-secondary); }
input, pre { display: block; margin-top: 6px; width: 100%; padding: 9px; color: var(--text-primary); border: 1px solid var(--border-default); border-radius: var(--r-sm); background: var(--bg-app); }
pre { white-space: pre-wrap; max-height: 36vh; overflow: auto; }
footer { margin-top: 14px; display: flex; justify-content: flex-end; gap: 8px; }
button { padding: 7px 12px; border-radius: var(--r-sm); background: var(--bg-hover); }
.send { background: var(--accent-blue); color: var(--accent-fg); }
.send:disabled { opacity: .5; }
</style>
