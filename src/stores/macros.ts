import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { Macro } from '@/utils/macros'

const isTauri = '__TAURI_INTERNALS__' in window

/** Saved macros, kept in macros.json next to sessions.json. */
export const useMacrosStore = defineStore('macros', () => {
  const macros = ref<Macro[]>([])
  const isLoaded = ref(false)

  async function load() {
    try {
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core')
        const data = await invoke<{ macros?: Macro[] } | null>('user_data_load', { name: 'macros' })
        if (Array.isArray(data?.macros)) macros.value = data.macros
      }
    } catch (e) {
      console.warn('Failed to load macros:', e)
    } finally {
      isLoaded.value = true
    }
  }

  let saveTimer: ReturnType<typeof setTimeout> | null = null
  watch(macros, () => {
    // Never overwrite the file before it was read
    if (!isLoaded.value || !isTauri) return
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      invoke('user_data_save', { name: 'macros', data: { version: 1, macros: macros.value } }).catch(console.warn)
    }, 400)
  }, { deep: true })

  function save(macro: Omit<Macro, 'id'> & { id?: string }): Macro {
    const existing = macro.id ? macros.value.find(m => m.id === macro.id) : undefined
    if (existing) {
      Object.assign(existing, macro)
      return existing
    }
    const created: Macro = { ...macro, id: `m${Date.now().toString(36)}` }
    macros.value.push(created)
    return created
  }

  function remove(id: string) {
    macros.value = macros.value.filter(m => m.id !== id)
  }

  /** Adds imported macros, skipping matching commands with the same scope and behavior. */
  function importMacros(incoming: Macro[]): number {
    const identity = (m: Macro) => JSON.stringify([m.name, m.shell, m.text, m.sessionId, m.folder, !!m.parameters, m.sendEnter])
    const known = new Set(macros.value.map(identity))
    let added = 0
    for (const m of incoming) {
      const key = identity(m)
      if (known.has(key)) continue
      known.add(key)
      macros.value.push({ ...m, id: `m${Date.now().toString(36)}${added}` })
      added++
    }
    return added
  }

  return { macros, isLoaded, load, save, remove, importMacros }
})
