import { ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { useSessionsStore } from '@/stores/sessions'
import { useMacrosStore } from '@/stores/macros'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'
import { t } from '@/i18n'
import { useThemeStore } from '@/stores/theme'
import { exclusiveRestore, restoring } from '@/utils/configWrites'
import type { SessionGroup } from '@/types'
import type { Macro } from '@/utils/macros'

const keys = ['parsec.settings', 'parsec.customSchemes', 'parsec.remoteBookmarks',
  'parsec.sessionView', 'parsec.sidebarWidth', 'parsec.fileColumns']
interface Snapshot {
  version: 1
  groups: SessionGroup[]
  macros: Macro[]
  preferences: Record<string, string | null>
}

export const historyIds = ref<number[]>([])
export const backupFailed = ref(false)
export const restoreBusy = ref(false)
export const backupLoaded = ref(false)
let ready = false
let pending = Promise.resolve()

function snapshot(): Snapshot {
  return JSON.parse(JSON.stringify({
    version: 1,
    groups: useSessionsStore().snapshot(),
    macros: useMacrosStore().macros,
    preferences: Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])),
  }))
}

export async function refreshHistory() {
  historyIds.value = await invoke<number[]>('backups_list')
}

export function startBackups() {
  ready = true
  backupLoaded.value = true
  let timer: ReturnType<typeof setTimeout>
  function save() {
    if (restoring) return
    pending = pending.then(async () => {
      if (restoring) return
      await invoke('backup_save', { data: snapshot() })
      await refreshHistory()
      backupFailed.value = false
    }).catch(() => {
      if (!backupFailed.value) useUiStore().toast(t('settings.backupError'), 'error')
      backupFailed.value = true
    })
  }
  const sessions = useSessionsStore()
  const macros = useMacrosStore()
  const settings = useSettingsStore()
  const theme = useThemeStore()
  const ui = useUiStore()
  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(save, 1500)
  }
  watch(() => [sessions.groups, macros.macros, settings.settings, theme.customSchemes,
    ui.sessionSort, ui.sessionGroupBy, ui.collapsedVirtual, ui.sidebarWidth], schedule, { deep: true })
  window.addEventListener('parsec-preferences', schedule)
  save()
}

function validGroups(groups: SessionGroup[]): boolean {
  return Array.isArray(groups) && groups.every(g => typeof g?.id === 'string'
    && Array.isArray(g.sessions) && g.sessions.every(s => typeof s?.id === 'string')
    && (g.children === undefined || validGroups(g.children)))
}

function validate(data: Snapshot) {
  if (data?.version !== 1 || !validGroups(data.groups) || !Array.isArray(data.macros)
    || !data.macros.every(m => typeof m?.id === 'string')
    || !keys.every(key => data.preferences?.[key] === null || typeof data.preferences?.[key] === 'string')) {
    throw new Error('Invalid configuration')
  }
}

async function apply(data: Snapshot) {
  for (const key of keys) {
    const value = data.preferences[key]
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  }
  await invoke('user_data_save', { name: 'macros', data: { version: 1, macros: data.macros } })
  await invoke('sessions_save', { data: data.groups })
}

export async function restoreBackup(id: number) {
  restoreBusy.value = true
  try {
    await exclusiveRestore(async () => {
      await pending
      // Decrypt first: the safety copy can rotate out the oldest entry.
      const selected = await invoke<Snapshot>('backup_read', { id })
      validate(selected)
      const current = ready ? snapshot() : null
      if (current) await invoke('backup_save', { data: current })
      try {
        await apply(selected)
      } catch (error) {
        if (current) await apply(current)
        throw error
      }
      window.location.reload()
    })
  } finally {
    restoreBusy.value = false
  }
}
