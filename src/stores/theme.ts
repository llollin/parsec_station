import { defineStore, storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'
import {
  COLOR_SCHEMES, applyColorScheme, getColorScheme, getCustomSchemes, isKnownScheme,
  removeCustomScheme, saveCustomScheme, type ColorScheme, type SchemeKind,
} from '@/utils/colorSchemes'
import { loadVscodeTheme, parseVscodeTheme } from '@/utils/vscodeTheme'
import { t } from '@/i18n'

/**
 * The applied color scheme. settings.colorScheme is the user's pick — a scheme
 * id or 'system'; `active` is the scheme on screen (for 'system', the one
 * chosen for the current OS theme). Terminals take their palette from it.
 */
export const useThemeStore = defineStore('theme', () => {
  const { settings } = storeToRefs(useSettingsStore())

  const osQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null
  const osDark = ref(osQuery?.matches ?? true)
  osQuery?.addEventListener('change', (e) => { osDark.value = e.matches })

  // Imported schemes live in the colorSchemes module; this is the reactive mirror
  const customSchemes = ref<ColorScheme[]>(getCustomSchemes())

  const active = computed<ColorScheme>(() => {
    void customSchemes.value // re-resolve after an import or delete
    const pref = settings.value.colorScheme
    const id = pref === 'system' ? settings.value.systemSchemes[osDark.value ? 'dark' : 'light'] : pref
    return getColorScheme(id)
  })

  watch(active, applyColorScheme, { immediate: true })

  const builtIn = COLOR_SCHEMES

  /** For 'system': which scheme to use with a dark or a light OS theme. */
  function setSystemScheme(kind: SchemeKind, id: string) {
    if (getColorScheme(id).kind !== kind) return
    settings.value.systemSchemes = { ...settings.value.systemSchemes, [kind]: id }
  }

  async function importVscodeTheme() {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const { invoke } = await import('@tauri-apps/api/core')
    const file = await open({
      title: t('theme.importDialog'),
      multiple: false,
      filters: [{ name: t('theme.vscodeFilter'), extensions: ['json', 'jsonc'] }],
    })
    if (typeof file !== 'string') return
    const readText = async (path: string) =>
      new TextDecoder().decode(await invoke<ArrayBuffer>('import_read_file', { path }))
    const ui = useUiStore()
    let scheme: ColorScheme
    try {
      scheme = parseVscodeTheme(await loadVscodeTheme(file, readText), file)
    } catch (e) {
      ui.toast(t('theme.importFailed', { error: e instanceof Error ? e.message : String(e) }), 'error')
      return
    }
    // Monokai, Solarized and others are built in too — mark the import so they aren't confused
    if (COLOR_SCHEMES.some(b => b.label === scheme.label)) scheme.label += ' (VS Code)'
    customSchemes.value = saveCustomScheme(scheme)
    settings.value.colorScheme = scheme.id
    ui.toast(t('theme.imported', { name: scheme.label }), 'success')
  }

  function deleteCustomScheme(id: string) {
    const kind = getColorScheme(id).kind
    customSchemes.value = removeCustomScheme(id)
    const sys = settings.value.systemSchemes
    if (!isKnownScheme(sys.dark) || !isKnownScheme(sys.light)) {
      settings.value.systemSchemes = {
        dark: isKnownScheme(sys.dark) ? sys.dark : 'dark',
        light: isKnownScheme(sys.light) ? sys.light : 'light',
      }
    }
    // The deleted scheme was on screen — back to the default of the same kind
    if (settings.value.colorScheme === id) settings.value.colorScheme = kind
  }

  return { active, builtIn, customSchemes, setSystemScheme, importVscodeTheme, deleteCustomScheme }
})
