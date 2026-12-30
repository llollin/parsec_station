<template>
  <dialog ref="dialog" :aria-label="t('hotkeys.palette')" @close="ui.showPalette = false" @click.self="dialog?.close()">
    <div class="palette" @keydown.stop @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)">
      <label>
        <SearchIcon :size="17" />
        <input v-model="query" @keydown.enter.prevent="run(selected)" autofocus role="combobox" aria-expanded="true" aria-controls="commands"
               :aria-activedescendant="matches.length ? 'cmd-' + selected : undefined"
               :aria-label="t('hotkeys.palette')" :placeholder="t('panes.search')" />
        <button :title="t('common.close')" @click="dialog?.close()"><XIcon :size="15" /></button>
      </label>
      <div id="commands" role="listbox">
        <div v-for="(command, i) in matches" :id="'cmd-' + i" :key="command.label"
             role="option" :aria-selected="selected === i" @mousemove="selected = i" @click="run(i)">
          {{ command.label }}
          <kbd v-if="command.keys">{{ command.keys }}</kbd>
        </div>
        <p v-if="!matches.length">{{ t('panes.empty') }}</p>
      </div>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { SearchIcon, XIcon } from 'lucide-vue-next'
import { useUiStore } from '@/stores/ui'
import { useTabsStore, alternateMode } from '@/stores/tabs'
import { openLocalTerminal } from '@/composables/localShell'
import { HOTKEYS, toggleFullscreen } from '@/composables/useHotkeys'

const ui = useUiStore()
const tabs = useTabsStore()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const query = ref('')
const selected = ref(0)

const matches = computed(() => {
  const commands: { label: string; keys?: string; execute: () => void }[] = []
  function add(key: string, execute: () => void, label = t(key)) {
    const keys = HOTKEYS.find(h => h.labelKey === key)?.keys.join('+')
    commands.push({ label, keys, execute })
  }
  add('hotkeys.search', () => { ui.showQuickConnect = true }, t('titleBar.quickConnect'))
  add('hotkeys.newSession', () => ui.openNewSession())
  add('tabBar.localTerminal', openLocalTerminal)
  const tab = tabs.activeTab
  if (tab) {
    add('panes.right', () => tabs.duplicate(tab.id, 'x'))
    add('panes.down', () => tabs.duplicate(tab.id, 'y'))
    if (tabs.paneCount(tab.id) > 1) {
      add('hotkeys.nextPane', () => tabs.focusPane(1))
      add('hotkeys.prevPane', () => tabs.focusPane(-1))
      add('panes.close', () => tabs.close(tab.id))
    }
    add('tabBar.duplicate', () => tabs.duplicate(tab.id))
    const mode = alternateMode(tab.type)
    if (mode) add(mode === 'ssh' ? 'mode.openSsh' : 'mode.openSftp', () => tabs.openAlternate(tab.id))
    if (tabs.groups.length > 1) {
      add('hotkeys.nextTab', () => tabs.activateRelative(1))
      add('hotkeys.prevTab', () => tabs.activateRelative(-1))
    }
    if (tabs.groups.length > 1 || ui.tileTabs) {
      add(ui.tileTabs ? 'panes.untile' : 'tabBar.tile', () => { ui.tileTabs = !ui.tileTabs })
    }
    add('hotkeys.closeTab', () => tabs.close(tab.id, true))
  }
  add('hotkeys.toggleSidebar', ui.toggleSidebar)
  add('panels.sessions', () => ui.setPanel('sessions'))
  add('panels.fileManager', ui.showFileBrowser)
  add('panels.macros', () => ui.setPanel('macros'))
  add('keys.title', () => { ui.showKeys = true })
  add('hotkeys.fullscreen', () => toggleFullscreen().catch(console.warn))
  add('hotkeys.settings', () => { ui.showSettings = true })
  add('hotkeys.help', () => ui.openHelp())
  const words = query.value.toLowerCase().trim().split(/\s+/)
  return commands.filter(({ label, keys }) => {
    const text = (label + ' ' + (keys ?? '')).toLowerCase()
    return words.every(word => text.includes(word))
  })
})

function move(delta: number) {
  const n = matches.value.length
  if (n) selected.value = (selected.value + delta + n) % n
}

function run(index: number) {
  const command = matches.value[index]
  if (!command) return
  dialog.value?.close()
  ui.showPalette = false
  command.execute()
}

watch(matches, () => { selected.value = 0 })
watch([selected, matches], async () => {
  await nextTick()
  dialog.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
})
onMounted(() => dialog.value?.showModal())
</script>

<style scoped>
dialog {
  margin: 12vh auto auto; width: min(540px, 94vw); padding: 0;
  background: var(--bg-panel); color: var(--text-primary);
  border: 1px solid var(--border-default); border-radius: var(--r-lg);
  box-shadow: 0 16px 60px #0005;
}
dialog::backdrop { background: #0006; }
.palette { padding: 8px; font-size: 13px; }
label, [role=option] { display: flex; align-items: center; gap: 12px; padding: 9px 12px; }
label { color: var(--text-muted); border-bottom: 1px solid var(--border-default); }
input { flex: 1; min-width: 0; background: transparent; color: var(--text-primary); outline: none; border: 0; font-size: 15px; }
button { color: inherit; }
[role=listbox] { max-height: 55vh; overflow-y: auto; margin-top: 6px; }
[role=option] { cursor: pointer; border-radius: var(--r-sm); }
[aria-selected=true] { background: var(--bg-hover); box-shadow: inset 3px 0 var(--accent-blue); }
kbd { margin-left: auto; white-space: nowrap; color: var(--text-secondary); font-size: 11px; }
p { color: var(--text-muted); padding: 16px; }
</style>
