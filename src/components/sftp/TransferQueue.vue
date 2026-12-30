<template>
  <div v-if="items.length" class="transfers" :class="{ compact: !connection }">
    <button class="summary" :title="t('manager.queue')" @click="panel?.showModal()">
      <ListIcon :size="13" /> {{ items.length }}
      <span v-if="connection">{{ items[0].direction === 'upload' ? '↑' : '↓' }} {{ items[0].name }}</span>
      <span v-if="connection && items[0].count">{{ items[0].index }}/{{ items[0].count }}</span>
      <progress v-if="connection" max="100" :value="items[0].percent" />
      {{ items[0].percent }}%
    </button>
    <button v-if="connection" :title="t('transfer.cancelTransfer')" @click="cancelJob(items[0])"><XIcon :size="13" /></button>
    <dialog ref="panel" :aria-label="t('manager.queue')" @keydown.stop>
      <header>{{ t('manager.queue') }}
        <button :title="t('common.close')" @click="panel?.close()"><XIcon :size="16" /></button>
      </header>
      <section v-for="id in connections" :key="id">
        <header>
          <strong>{{ title(id) }}</strong>
          <button @click="toggleQueue(id)">{{ t(paused.has(id) ? 'manager.resume' : 'manager.pause') }}</button>
          <button @click="cancelQueue(id)">{{ t('manager.cancelAll') }}</button>
        </header>
        <div v-for="job in items.filter(j => j.fs.tabId === id)" :key="job.id" class="job">
          <div>
            {{ job.direction === 'upload' ? '↑' : '↓' }} {{ job.name }} → {{ job.destination }}
            <progress max="100" :value="job.percent" />
          </div>
          <small v-if="job.cancelled">{{ t('common.cancelling') }}</small>
          <small v-else-if="job.running && job.index">{{ job.index }}/{{ job.count }} · {{ job.percent }}%</small>
          <small v-else>{{ t(job.running ? 'manager.preparing' : 'manager.waiting') }}</small>
          <button :title="t('transfer.cancelTransfer')" :disabled="job.cancelled" @click="cancelJob(job)"><XIcon :size="14" /></button>
        </div>
      </section>
    </dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ListIcon, XIcon } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { jobs, paused, toggleQueue, cancelJob, cancelQueue } from '@/composables/transfers'
import { useTabsStore } from '@/stores/tabs'

const props = defineProps<{ connection?: string }>()
const { t } = useI18n()
const tabs = useTabsStore()
const panel = ref<HTMLDialogElement>()
const items = computed(() => jobs.filter(j => !props.connection || j.fs.tabId === props.connection))
const connections = computed(() => [...new Set(items.value.map(j => j.fs.tabId))])
function title(id: string) {
  return tabs.tabs.find(tab => tab.id === id.replace(/^sb_/, ''))?.title ?? id
}
</script>

<style scoped>
.transfers, .summary, header, .job { display: flex; align-items: center; gap: 7px; }
.transfers { padding: 3px 6px; flex: none; font-size: 11px; background: var(--bg-elevated); color: var(--text-secondary); }
.compact { background: transparent; padding: 0; color: var(--accent-blue); }
button { padding: 3px; color: inherit; }
button:hover { color: var(--accent-blue); background: var(--bg-hover); }
.summary { flex: 1; min-width: 0; }
.summary span:first-of-type { max-width: 45%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
progress { flex: 1; height: 5px; width: 100%; min-width: 15px; accent-color: var(--accent-blue); }
dialog { width: min(590px, 94vw); margin: auto; max-height: 78vh; overflow: auto; background: var(--bg-sidebar); color: var(--text-primary); padding: 18px; border: 1px solid var(--border-default); border-radius: var(--r-lg); font-size: 13px; white-space: normal; }
dialog::backdrop { background: #0007; }
header { justify-content: space-between; }
header strong, .job div { flex: 1; overflow-wrap: anywhere; }
section { margin-top: 12px; }
section header { background: var(--bg-elevated); padding: 6px; font-size: 12px; }
.job { padding: 9px 5px; border-bottom: 1px solid var(--border-subtle); }
.job progress { display: block; margin-top: 6px; }
</style>
