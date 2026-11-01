import type { ITheme } from '@xterm/xterm'
import { t } from '@/i18n'
import { getColorScheme, schemePreview, type ColorScheme, type SchemeBase, type SchemeKind } from './colorSchemes'

/**
 * Import of a VS Code color theme (*.json from an extension) as a color scheme.
 * Takes the workbench colors and the terminal palette; whatever the theme
 * lacks comes from the default dark or light scheme, so an incomplete theme
 * leaves no holes in the interface.
 */

type ThemeJson = {
  name?: string
  type?: string
  include?: string
  colors?: Record<string, unknown>
  tokenColors?: unknown
}

/** JSON with comments and trailing commas — how almost every VS Code theme is written. */
export function parseJsonc(text: string): any {
  let out = ''
  let inStr = false
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const n = text[i + 1]
    if (inStr) {
      out += c
      if (c === '\\') { out += n ?? ''; i += 2; continue }
      if (c === '"') inStr = false
      i++
    } else if (c === '"') { inStr = true; out += c; i++ }
    else if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++ }
    else if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i += 2 }
    else { out += c; i++ }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'))
}

type Rgba = { r: number; g: number; b: number; a: number }

/** #rgb, #rgba, #rrggbb, #rrggbbaa → components, or null */
function parseHex(v: unknown): Rgba | null {
  if (typeof v !== 'string') return null
  let h = v.trim().replace(/^#/, '')
  if (!/^[0-9a-f]+$/i.test(h) || ![3, 4, 6, 8].includes(h.length)) return null
  if (h.length <= 4) h = [...h].map(c => c + c).join('')
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
}

const toHex = ({ r, g, b }: { r: number; g: number; b: number }) =>
  '#' + [r, g, b].map(x => Math.round(x).toString(16).padStart(2, '0')).join('')

/** A translucent theme color (highlights, borders) laid over the background: scheme colors are opaque. */
function solid(v: unknown, over?: string): string | null {
  const c = parseHex(v)
  if (!c) return null
  if (c.a >= 1 || !over) return toHex(c)
  const bg = parseHex(over)!
  return toHex({ r: c.r * c.a + bg.r * (1 - c.a), g: c.g * c.a + bg.g * (1 - c.a), b: c.b * c.a + bg.b * (1 - c.a) })
}

function luminance(hex: string): number {
  const c = parseHex(hex)
  return c ? (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255 : 0
}

/**
 * The theme and everything it pulls in with `include` (a path relative to the
 * file). readText(path) → file text. The included theme comes first and the
 * theme's own colors override it.
 */
export async function loadVscodeTheme(path: string, readText: (path: string) => Promise<string>, depth = 0): Promise<ThemeJson> {
  let theme: ThemeJson
  try {
    theme = parseJsonc(await readText(path))
  } catch {
    throw new Error(depth ? t('theme.includeUnreadable', { path }) : t('theme.notJson'))
  }
  if (theme.include && depth < 5) {
    const dir = path.replace(/[\\/][^\\/]*$/, '')
    const base = await loadVscodeTheme(`${dir}/${theme.include.replace(/^\.\//, '')}`, readText, depth + 1)
    theme = {
      ...base,
      ...theme,
      colors: { ...base.colors, ...theme.colors },
      tokenColors: [...(Array.isArray(base.tokenColors) ? base.tokenColors : []), ...(Array.isArray(theme.tokenColors) ? theme.tokenColors : [])],
    }
    delete theme.include
  }
  return theme
}

/** "monokai-color-theme.json" → "Monokai" */
function prettyName(fileName: string): string {
  const base = (fileName.split(/[\\/]/).pop() ?? '')
    .replace(/\.(json|jsonc)$/i, '')
    .replace(/[-_]?color[-_]?theme$|[-_]theme$/i, '')
  const words = base.replace(/[-_]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : 'VS Code'
}

const ANSI = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'] as const

/** theme — a parsed object (see loadVscodeTheme) or the file text */
export function parseVscodeTheme(input: ThemeJson | string, fileName = ''): ColorScheme {
  let theme: ThemeJson
  if (typeof input === 'string') {
    try { theme = parseJsonc(input) } catch { throw new Error(t('theme.notJson')) }
  } else {
    theme = input
  }
  const c = (theme.colors ?? {}) as Record<string, unknown>
  const hasTokens = Array.isArray(theme.tokenColors) && theme.tokenColors.length > 0
  if (!Object.keys(c).length && !hasTokens) {
    throw new Error(theme.include ? t('theme.onlyInclude') : t('theme.noColors'))
  }

  const pick = (...keys: string[]) => keys.map(k => c[k]).find(v => parseHex(v))
  const bgBase = solid(pick('editor.background'), '#000000') ?? (theme.type === 'light' ? '#ffffff' : '#1e1e1e')
  const kind: SchemeKind = theme.type === 'light' || theme.type === 'hc-light' ? 'light'
    : theme.type === 'dark' || theme.type === 'hc-black' ? 'dark'
      : luminance(bgBase) > 0.5 ? 'light' : 'dark'
  const fallback = getColorScheme(kind)
  const fb = schemePreview(fallback)
  const on = (v: unknown, over = bgBase) => solid(v, over)
  const ansi = (name: string) => on(pick(`terminal.ansi${name}`))

  const textPrimary = on(pick('editor.foreground', 'foreground')) ?? fb.text
  const accent = on(pick('button.background', 'focusBorder', 'textLink.foreground', 'activityBarBadge.background')) ?? fb.accent
  const base: SchemeBase = {
    bgBase,
    bgSurface: on(pick('sideBar.background', 'activityBar.background', 'panel.background')) ?? bgBase,
    bgOverlay: on(pick('editorWidget.background', 'dropdown.background', 'quickInput.background')) ?? bgBase,
    bgElevated: on(pick('input.background', 'dropdown.background', 'editorWidget.background')) ?? bgBase,
    bgHover: on(pick('list.hoverBackground', 'toolbar.hoverBackground', 'editor.lineHighlightBackground')) ?? bgBase,
    border: on(pick('panel.border', 'editorGroup.border', 'sideBar.border', 'contrastBorder', 'widget.border')) ?? fb.border,
    borderSubtle: on(pick('editorGroup.border', 'sideBarSectionHeader.border', 'panel.border')) ?? fb.border,
    borderMuted: on(pick('input.border', 'dropdown.border', 'contrastBorder', 'panel.border')) ?? fb.border,
    textPrimary,
    textSecondary: on(pick('descriptionForeground', 'sideBar.foreground', 'tab.inactiveForeground')) ?? textPrimary,
    textMuted: on(pick('editorLineNumber.foreground', 'disabledForeground', 'tab.inactiveForeground')) ?? fb.muted,
    accent,
    accentHover: on(pick('button.hoverBackground', 'textLink.activeForeground')) ?? accent,
    accentFg: on(pick('button.foreground'), accent) ?? (luminance(accent) > 0.6 ? '#1e1e1e' : '#ffffff'),
    success: on(pick('gitDecoration.addedResourceForeground', 'terminal.ansiGreen', 'testing.iconPassed')) ?? fb.success,
    warning: on(pick('editorWarning.foreground', 'list.warningForeground', 'terminal.ansiYellow')) ?? fb.warning,
    danger: on(pick('errorForeground', 'editorError.foreground', 'terminal.ansiRed')) ?? fb.danger,
    info: on(pick('editorInfo.foreground', 'terminal.ansiBlue')) ?? accent,
    purple: ansi('Magenta') ?? ansi('BrightMagenta') ?? '#a371f7',
    termBg: on(pick('terminal.background', 'panel.background')) ?? bgBase,
    termFg: on(pick('terminal.foreground')) ?? textPrimary,
  }

  // Colors the theme doesn't define come from the default scheme of the same kind
  const terminal: ITheme = { ...fallback.terminal }
  delete terminal.background
  delete terminal.foreground
  delete terminal.cursorAccent
  terminal.cursor = on(pick('terminalCursor.foreground', 'editorCursor.foreground')) ?? textPrimary
  const sel = on(pick('terminal.selectionBackground', 'editor.selectionBackground'), base.termBg)
  if (sel) terminal.selectionBackground = sel
  for (const name of ANSI) {
    const plain = ansi(name)
    const bright = ansi(`Bright${name}`)
    if (plain) (terminal as Record<string, string>)[name.toLowerCase()] = plain
    if (bright) (terminal as Record<string, string>)[`bright${name}`] = bright
  }

  const label = (theme.name || prettyName(fileName)).trim()
  const slug = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'theme'
  return { id: `custom:${slug}`, label, kind, custom: true, base, terminal }
}
