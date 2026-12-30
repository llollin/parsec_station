import { onMounted, onUnmounted } from 'vue'
import { runMacro, pendingRun } from './macroRunner'
import { useMacrosStore } from '@/stores/macros'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'
import type { MessageSchema } from '@/i18n/en'

/**
 * App-wide keyboard shortcuts.
 *
 * Ctrl+T / Ctrl+W / Ctrl+B are readline commands in a shell (transpose, delete
 * word, cursor back), so inside a terminal or a text field only the Ctrl+Shift
 * variants work — like in Windows Terminal. Elsewhere both forms do.
 */
export const HOTKEYS: { keys: string[]; labelKey: `hotkeys.${keyof MessageSchema['hotkeys']}` }[] = [
  { keys: ['Ctrl', 'Shift', 'P'], labelKey: 'hotkeys.palette' },
  { keys: ['Ctrl', 'Alt', '←'], labelKey: 'hotkeys.prevPane' },
  { keys: ['Ctrl', 'Alt', '→'], labelKey: 'hotkeys.nextPane' },
  { keys: ['Ctrl', 'P'], labelKey: 'hotkeys.search' },
  { keys: ['Ctrl', 'Shift', 'T'],   labelKey: 'hotkeys.newSession'    },
  { keys: ['Ctrl', 'Shift', 'W'],   labelKey: 'hotkeys.closeTab'      },
  { keys: ['Ctrl', 'Tab'],          labelKey: 'hotkeys.nextTab'       },
  { keys: ['Ctrl', 'Shift', 'Tab'], labelKey: 'hotkeys.prevTab'       },
  { keys: ['Ctrl', 'Shift', 'F'],   labelKey: 'hotkeys.find'          },
  { keys: ['Ctrl', 'Shift', 'B'],   labelKey: 'hotkeys.toggleSidebar' },
  { keys: ['F11'],                  labelKey: 'hotkeys.fullscreen'    },
  { keys: ['Ctrl', ','],            labelKey: 'hotkeys.settings'      },
  { keys: ['F1'],                   labelKey: 'hotkeys.help'          },
]

const isTauri = '__TAURI_INTERNALS__' in window

export async function toggleFullscreen() {
  if (isTauri) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const win = getCurrentWindow()
    await win.setFullscreen(!(await win.isFullscreen()))
  } else if (document.fullscreenElement) {
    await document.exitFullscreen()
  } else {
    await document.documentElement.requestFullscreen()
  }
}

/** Focus is somewhere keys mean text editing: the terminal or a form field. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.closest('.xterm, .rdp-screen')) return true
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

export function useHotkeys() {
  const tabs = useTabsStore()
  const ui   = useUiStore()

  function onKeyDown(e: KeyboardEvent) {
    if (ui.showPalette || ui.showQuickConnect || pendingRun.value || document.querySelector('dialog[open]')) return
    if (e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && /^Digit[1-9]$/.test(e.code)
      && !document.querySelector('[role="dialog"], .term-creds, .cred-box')) {
      const macro = useMacrosStore().macros.find(m => m.shortcut === Number(e.code.slice(-1)))
      if (macro) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) void runMacro(macro)
      }
      return
    }
    if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyP' && !document.querySelector('[role="dialog"]')) {
      e.preventDefault()
      e.stopPropagation()
      if (e.shiftKey) ui.showPalette = true
      else ui.showQuickConnect = true
      return
    }
    if (e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && ['ArrowLeft', 'ArrowRight'].includes(e.code)
      && tabs.activeTab && tabs.paneCount(tabs.activeTab.id) > 1 && !document.querySelector('[role="dialog"]')) {
      e.preventDefault()
      e.stopPropagation()
      tabs.focusPane(e.code === 'ArrowLeft' ? -1 : 1)
      return
    }
    // F1 — help from anywhere, as in most desktop programs
    if (e.key === 'F1' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      e.preventDefault()
      e.stopPropagation()
      if (!ui.showHelp) ui.openHelp()
      return
    }
    if (e.key === 'F11' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      e.preventDefault()
      toggleFullscreen().catch(console.warn)
      return
    }
    if (!e.ctrlKey || e.altKey || e.metaKey) return

    // Ctrl+Tab never means anything to a shell, so it works everywhere
    if (e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      tabs.activateRelative(e.shiftKey ? -1 : 1)
      return
    }

    // Ctrl+, isn't a shell key, so it works everywhere too
    if (e.code === 'Comma' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      ui.showSettings = true
      return
    }

    if (!e.shiftKey && isTypingTarget(e.target)) return
    if (ui.showNewSession || ui.showSettings || ui.showKeys || ui.showHelp || ui.showWhatsNew) return // a modal dialog owns the keyboard

    // e.code is the physical key: e.key would be 'и' for Ctrl+B in a Russian layout
    const action: Record<string, () => void> = {
      KeyT: () => ui.openNewSession(),
      KeyW: () => { if (tabs.activeTab) tabs.close(tabs.activeTab.id, true) },
      KeyB: () => ui.toggleSidebar(),
    }
    const run = action[e.code]
    if (!run) return
    e.preventDefault()
    e.stopPropagation()
    run()
  }

  // Capture phase: the terminal view stops keydown propagation
  onMounted(() => window.addEventListener('keydown', onKeyDown, true))
  onUnmounted(() => window.removeEventListener('keydown', onKeyDown, true))
}
