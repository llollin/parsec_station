<template>
  <dialog ref="dialog" @close="ui.showQuickConnect = false" :aria-label="t('titleBar.quickConnect')" @click.self="dialog?.close()">
    <div class="picker" @keydown.stop>
      <header>
        {{ t('titleBar.quickConnect') }}
        <button :title="t('common.close')" @click="dialog?.close()"><X :size="16" /></button>
      </header>
      <input v-model="query" autofocus :placeholder="t('tree.search')" @keydown.enter.prevent="connect(matches[0])" />
      <button class="create" @click="dialog?.close(); ui.openNewSession()"><Plus :size="15" /> {{ t('tree.newSession') }}</button>
      <div class="results">
        <button v-for="s in matches" :key="s.id" @click="connect(s)">
          <TreeIcon v-if="s.icon" :value="s.icon" />
          <span class="truncate">{{ s.name }}</span>
          <small class="truncate">{{ s.username ? s.username + '@' : '' }}{{ s.host }}:{{ s.port }}</small>
          <small>{{ SESSION_LABELS[s.type] }}</small>
        </button>
        <p v-if="!matches.length">{{ t('common.noMatches') }}</p>
      </div>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { Plus, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useUiStore } from '@/stores/ui'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'
import { SESSION_LABELS, type Session } from '@/types'
import TreeIcon from './TreeIcon.vue'

const { t } = useI18n()
const ui = useUiStore()
const sessions = useSessionsStore()
const tabs = useTabsStore()
const dialog = ref<HTMLDialogElement>()
const query = ref('')
const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  return sessions.allSessions.filter(s => [s.name, s.host, s.username, s.type].some(v => v?.toLowerCase().includes(q)))
})

function connect(session?: Session) {
  if (!session) return
  dialog.value?.close()
  tabs.open(session)
}

onMounted(() => dialog.value?.showModal())
</script>

<style scoped>
dialog { margin: auto; padding: 0; width: min(460px, 92vw); border-radius: var(--r-lg); background: var(--bg-sidebar); color: var(--text-primary); border: 1px solid var(--border-default); }
dialog::backdrop { background: #0007; }
.picker { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 16px; }
header, button { display: flex; align-items: center; gap: 8px; }
header { font-size: 15px; font-weight: 600; justify-content: space-between; }
button, input { padding: 8px; border-radius: var(--r-sm); color: inherit; font-size: 13px; }
input { background: var(--bg-app); border: 1px solid var(--border-default); }
.create { color: var(--accent-blue); }
button:hover, button:focus-visible { background: var(--bg-hover); }
.results { overflow-y: auto; max-height: 48vh; }
.results button { width: 100%; }
small:first-of-type { margin-left: auto; }
small, p { color: var(--text-muted); }
</style>
