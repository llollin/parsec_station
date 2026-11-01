import type { ITheme } from '@xterm/xterm'

/**
 * Color schemes: values of the interface CSS variables plus the xterm palette.
 * The kind (dark / light) goes to `data-theme` and `color-scheme` on <html>.
 *
 * The default dark scheme has no `base`: its values live in styles/vars.css
 * and applying it only removes other schemes' overrides. The rest set a few
 * base colors, and the derived ones (selection, badges, statuses) are
 * computed from them.
 */

export type SchemeKind = 'dark' | 'light'

export interface SchemeBase {
  bgBase: string
  bgSurface: string
  bgOverlay: string
  bgElevated: string
  bgHover: string
  border: string
  borderSubtle: string
  borderMuted: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  accent: string
  accentHover: string
  /** Text on an accent-colored button */
  accentFg: string
  success: string
  warning: string
  danger: string
  info: string
  purple: string
  /** Readable variants for text when the plain color is too dim on the background */
  successText?: string
  warningText?: string
  dangerText?: string
  termBg: string
  termFg: string
}

export interface ColorScheme {
  id: string
  /** Proper name; the two defaults are translated via `settings.scheme*` instead */
  label: string
  kind: SchemeKind
  base?: SchemeBase
  terminal: ITheme
  /** Imported by the user (VS Code theme) */
  custom?: boolean
}

export interface SchemePreview {
  bg: string; surface: string; border: string; text: string; muted: string
  accent: string; success: string; warning: string; danger: string
}

const DARK_PREVIEW: SchemePreview = {
  bg: '#0d1117', surface: '#161b22', border: '#30363d', text: '#e6edf3', muted: '#656d76',
  accent: '#388bfd', success: '#2ea043', warning: '#d29922', danger: '#da3633',
}

export const COLOR_SCHEMES: ColorScheme[] = [
  {
    id: 'dark', label: 'Dark', kind: 'dark',
    terminal: {
      background: '#0d1117', foreground: '#cdd9e5', cursor: '#cdd9e5', cursorAccent: '#0d1117',
      black: '#484f58', red: '#ff7b72', green: '#3fb950', yellow: '#d29922',
      blue: '#58a6ff', magenta: '#bc8cff', cyan: '#39c5cf', white: '#b1bac4',
      brightBlack: '#6e7681', brightRed: '#ffa198', brightGreen: '#56d364', brightYellow: '#e3b341',
      brightBlue: '#79c0ff', brightMagenta: '#d2a8ff', brightCyan: '#56d4dd', brightWhite: '#f0f6fc',
    },
  },
  {
    id: 'light', label: 'Light', kind: 'light',
    base: {
      bgBase: '#ffffff', bgSurface: '#f6f8fa', bgOverlay: '#f6f8fa', bgElevated: '#ffffff', bgHover: '#eaeef2',
      border: '#d0d7de', borderSubtle: '#d8dee4', borderMuted: '#afb8c1', textPrimary: '#1f2328', textSecondary: '#59636e',
      textMuted: '#818b98', accent: '#0969da', accentHover: '#0550ae', accentFg: '#ffffff', success: '#1a7f37',
      warning: '#9a6700', danger: '#cf222e', info: '#0969da', purple: '#8250df',
      termBg: '#ffffff', termFg: '#1f2328',
    },
    // The default ANSI palette is made for a dark background: yellow and bright
    // green are unreadable on white
    terminal: {
      cursor: '#0969da', selectionBackground: '#b6d7ff', selectionForeground: '#1f2328',
      black: '#24292f', red: '#cf222e', green: '#116329', yellow: '#4d2d00',
      blue: '#0969da', magenta: '#8250df', cyan: '#1b7c83', white: '#6e7781',
      brightBlack: '#57606a', brightRed: '#a40e26', brightGreen: '#1a7f37', brightYellow: '#633c01',
      brightBlue: '#218bff', brightMagenta: '#a475f9', brightCyan: '#3192aa', brightWhite: '#8c959f',
    },
  },
  {
    id: 'github-dimmed', label: 'GitHub Dimmed', kind: 'dark',
    base: {
      bgBase: '#22272e', bgSurface: '#1c2128', bgOverlay: '#2d333b', bgElevated: '#2d333b', bgHover: '#373e47',
      border: '#444c56', borderSubtle: '#373e47', borderMuted: '#545d68', textPrimary: '#adbac7', textSecondary: '#909dab',
      textMuted: '#636e7b', accent: '#478be6', accentHover: '#6cb6ff', accentFg: '#ffffff', success: '#46954a',
      warning: '#c69026', danger: '#e5534b', info: '#539bf5', purple: '#b083f0', successText: '#57ab5a',
      warningText: '#daaa3f', dangerText: '#f47067', termBg: '#1c2128', termFg: '#adbac7',
    },
    terminal: {
      cursor: '#6cb6ff', selectionBackground: '#2e4a6e', black: '#545d68', red: '#f47067',
      green: '#57ab5a', yellow: '#c69026', blue: '#539bf5', magenta: '#b083f0',
      cyan: '#39c5cf', white: '#909dab', brightBlack: '#636e7b', brightRed: '#ff938a',
      brightGreen: '#6bc46d', brightYellow: '#daaa3f', brightBlue: '#6cb6ff', brightMagenta: '#dcbdfb',
      brightCyan: '#56d4dd', brightWhite: '#cdd9e5',
    },
  },
  {
    id: 'one-dark', label: 'One Dark', kind: 'dark',
    base: {
      bgBase: '#282c34', bgSurface: '#21252b', bgOverlay: '#2c313a', bgElevated: '#333842', bgHover: '#3a404b',
      border: '#3e4451', borderSubtle: '#2c313a', borderMuted: '#4b5263', textPrimary: '#abb2bf', textSecondary: '#8b929e',
      textMuted: '#5c6370', accent: '#61afef', accentHover: '#7cc0f5', accentFg: '#1e2227', success: '#98c379',
      warning: '#e5c07b', danger: '#e06c75', info: '#56b6c2', purple: '#c678dd', termBg: '#21252b',
      termFg: '#abb2bf',
    },
    terminal: {
      cursor: '#528bff', selectionBackground: '#3e4451', black: '#3f4451', red: '#e06c75',
      green: '#98c379', yellow: '#e5c07b', blue: '#61afef', magenta: '#c678dd',
      cyan: '#56b6c2', white: '#abb2bf', brightBlack: '#5c6370', brightRed: '#ff7b86',
      brightGreen: '#b5e890', brightYellow: '#ffd68a', brightBlue: '#7cc5ff', brightMagenta: '#de8ef0',
      brightCyan: '#6ed1dd', brightWhite: '#e6e6e6',
    },
  },
  {
    id: 'dracula', label: 'Dracula', kind: 'dark',
    base: {
      bgBase: '#282a36', bgSurface: '#21222c', bgOverlay: '#2f3140', bgElevated: '#343746', bgHover: '#44475a',
      border: '#44475a', borderSubtle: '#343746', borderMuted: '#565a73', textPrimary: '#f8f8f2', textSecondary: '#b8b9cc',
      textMuted: '#6272a4', accent: '#bd93f9', accentHover: '#caa9fa', accentFg: '#21222c', success: '#50fa7b',
      warning: '#f1fa8c', danger: '#ff5555', info: '#8be9fd', purple: '#ff79c6', termBg: '#21222c',
      termFg: '#f8f8f2',
    },
    terminal: {
      cursor: '#f8f8f2', selectionBackground: '#44475a', black: '#21222c', red: '#ff5555',
      green: '#50fa7b', yellow: '#f1fa8c', blue: '#bd93f9', magenta: '#ff79c6',
      cyan: '#8be9fd', white: '#f8f8f2', brightBlack: '#6272a4', brightRed: '#ff6e6e',
      brightGreen: '#69ff94', brightYellow: '#ffffa5', brightBlue: '#d6acff', brightMagenta: '#ff92df',
      brightCyan: '#a4ffff', brightWhite: '#ffffff',
    },
  },
  {
    id: 'nord', label: 'Nord', kind: 'dark',
    base: {
      bgBase: '#2e3440', bgSurface: '#292e39', bgOverlay: '#3b4252', bgElevated: '#3b4252', bgHover: '#434c5e',
      border: '#434c5e', borderSubtle: '#3b4252', borderMuted: '#4c566a', textPrimary: '#eceff4', textSecondary: '#b4bccc',
      textMuted: '#7b88a1', accent: '#88c0d0', accentHover: '#8fbcbb', accentFg: '#2e3440', success: '#a3be8c',
      warning: '#ebcb8b', danger: '#bf616a', info: '#81a1c1', purple: '#b48ead', dangerText: '#d57780',
      termBg: '#272c36', termFg: '#d8dee9',
    },
    terminal: {
      cursor: '#d8dee9', selectionBackground: '#434c5e', black: '#3b4252', red: '#bf616a',
      green: '#a3be8c', yellow: '#ebcb8b', blue: '#81a1c1', magenta: '#b48ead',
      cyan: '#88c0d0', white: '#e5e9f0', brightBlack: '#4c566a', brightRed: '#d57780',
      brightGreen: '#b5cf9f', brightYellow: '#f0d6a2', brightBlue: '#94b3d1', brightMagenta: '#c4a3bf',
      brightCyan: '#8fbcbb', brightWhite: '#eceff4',
    },
  },
  {
    id: 'monokai', label: 'Monokai', kind: 'dark',
    base: {
      bgBase: '#272822', bgSurface: '#1e1f1c', bgOverlay: '#2d2e27', bgElevated: '#3e3d32', bgHover: '#49483e',
      border: '#414339', borderSubtle: '#34352f', borderMuted: '#5b5a4e', textPrimary: '#f8f8f2', textSecondary: '#b5b4a6',
      textMuted: '#75715e', accent: '#66d9ef', accentHover: '#8be5f5', accentFg: '#1e1f1c', success: '#a6e22e',
      warning: '#e6db74', danger: '#f92672', info: '#66d9ef', purple: '#ae81ff', termBg: '#1e1f1c',
      termFg: '#f8f8f2',
    },
    terminal: {
      cursor: '#f8f8f0', selectionBackground: '#49483e', black: '#272822', red: '#f92672',
      green: '#a6e22e', yellow: '#f4bf75', blue: '#66d9ef', magenta: '#ae81ff',
      cyan: '#a1efe4', white: '#f8f8f2', brightBlack: '#75715e', brightRed: '#ff5c94',
      brightGreen: '#bdf05a', brightYellow: '#f8d59b', brightBlue: '#8be5f5', brightMagenta: '#c5a3ff',
      brightCyan: '#c0f5ee', brightWhite: '#f9f8f5',
    },
  },
  {
    id: 'solarized-dark', label: 'Solarized Dark', kind: 'dark',
    base: {
      bgBase: '#002b36', bgSurface: '#00232d', bgOverlay: '#073642', bgElevated: '#073642', bgHover: '#0b4250',
      border: '#174652', borderSubtle: '#0a3a46', borderMuted: '#2b5b67', textPrimary: '#a3b0b0', textSecondary: '#839496',
      textMuted: '#5f7880', accent: '#268bd2', accentHover: '#4aa0dd', accentFg: '#ffffff', success: '#859900',
      warning: '#b58900', danger: '#dc322f', info: '#2aa198', purple: '#6c71c4', warningText: '#c99a0e',
      dangerText: '#e5504c', termBg: '#00252f', termFg: '#93a1a1',
    },
    terminal: {
      cursor: '#93a1a1', selectionBackground: '#0b4250', black: '#073642', red: '#dc322f',
      green: '#859900', yellow: '#b58900', blue: '#268bd2', magenta: '#d33682',
      cyan: '#2aa198', white: '#eee8d5', brightBlack: '#586e75', brightRed: '#cb4b16',
      brightGreen: '#a0b300', brightYellow: '#d0a000', brightBlue: '#4aa0dd', brightMagenta: '#6c71c4',
      brightCyan: '#3cbcb2', brightWhite: '#fdf6e3',
    },
  },
  {
    id: 'solarized-light', label: 'Solarized Light', kind: 'light',
    base: {
      bgBase: '#fdf6e3', bgSurface: '#f5eedb', bgOverlay: '#fdf6e3', bgElevated: '#eee8d5', bgHover: '#e8e1cc',
      border: '#ddd6c1', borderSubtle: '#eee8d5', borderMuted: '#c9c1aa', textPrimary: '#073642', textSecondary: '#586e75',
      textMuted: '#93a1a1', accent: '#268bd2', accentHover: '#1a75b8', accentFg: '#ffffff', success: '#859900',
      warning: '#b58900', danger: '#dc322f', info: '#2aa198', purple: '#6c71c4', successText: '#738500',
      warningText: '#a07800', termBg: '#fdf6e3', termFg: '#586e75',
    },
    terminal: {
      cursor: '#586e75', selectionBackground: '#e0d9c4', selectionForeground: '#073642', black: '#073642',
      red: '#dc322f', green: '#738500', yellow: '#a07800', blue: '#268bd2',
      magenta: '#d33682', cyan: '#2aa198', white: '#93a1a1', brightBlack: '#586e75',
      brightRed: '#cb4b16', brightGreen: '#5f6e00', brightYellow: '#8a6700', brightBlue: '#1a75b8',
      brightMagenta: '#6c71c4', brightCyan: '#1f8a82', brightWhite: '#839496',
    },
  },
  {
    id: 'catppuccin-mocha', label: 'Catppuccin Mocha', kind: 'dark',
    base: {
      bgBase: '#1e1e2e', bgSurface: '#181825', bgOverlay: '#252536', bgElevated: '#313244', bgHover: '#3a3b50',
      border: '#45475a', borderSubtle: '#313244', borderMuted: '#585b70', textPrimary: '#cdd6f4', textSecondary: '#a6adc8',
      textMuted: '#7f849c', accent: '#89b4fa', accentHover: '#b4befe', accentFg: '#1e1e2e', success: '#a6e3a1',
      warning: '#f9e2af', danger: '#f38ba8', info: '#89dceb', purple: '#cba6f7', termBg: '#181825',
      termFg: '#cdd6f4',
    },
    terminal: {
      cursor: '#f5e0dc', selectionBackground: '#45475a', black: '#45475a', red: '#f38ba8',
      green: '#a6e3a1', yellow: '#f9e2af', blue: '#89b4fa', magenta: '#f5c2e7',
      cyan: '#94e2d5', white: '#bac2de', brightBlack: '#585b70', brightRed: '#f38ba8',
      brightGreen: '#a6e3a1', brightYellow: '#f9e2af', brightBlue: '#89b4fa', brightMagenta: '#f5c2e7',
      brightCyan: '#94e2d5', brightWhite: '#a6adc8',
    },
  },
  {
    id: 'catppuccin-latte', label: 'Catppuccin Latte', kind: 'light',
    base: {
      bgBase: '#eff1f5', bgSurface: '#e6e9ef', bgOverlay: '#eff1f5', bgElevated: '#dce0e8', bgHover: '#d3d7e0',
      border: '#ccd0da', borderSubtle: '#dce0e8', borderMuted: '#bcc0cc', textPrimary: '#4c4f69', textSecondary: '#6c6f85',
      textMuted: '#8c8fa1', accent: '#1e66f5', accentHover: '#4a85f7', accentFg: '#ffffff', success: '#40a02b',
      warning: '#df8e1d', danger: '#d20f39', info: '#04a5e5', purple: '#8839ef', warningText: '#c07610',
      termBg: '#eff1f5', termFg: '#4c4f69',
    },
    terminal: {
      cursor: '#dc8a78', selectionBackground: '#ccd0da', selectionForeground: '#4c4f69', black: '#5c5f77',
      red: '#d20f39', green: '#40a02b', yellow: '#c07610', blue: '#1e66f5',
      magenta: '#ea76cb', cyan: '#179299', white: '#acb0be', brightBlack: '#6c6f85',
      brightRed: '#d20f39', brightGreen: '#40a02b', brightYellow: '#df8e1d', brightBlue: '#1e66f5',
      brightMagenta: '#ea76cb', brightCyan: '#179299', brightWhite: '#bcc0cc',
    },
  },
]

const BUILT_IN = new Map(COLOR_SCHEMES.map(s => [s.id, s]))

// Imported VS Code themes. Read when the module loads: the saved scheme is
// applied before the app mounts
const CUSTOM_KEY = 'parsec.customSchemes'
let customSchemes: ColorScheme[] = []
try {
  const saved = JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? '[]')
  if (Array.isArray(saved)) customSchemes = saved.filter(s => s?.id && s.base && s.terminal)
} catch { /* no custom schemes */ }

function storeCustom() {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(customSchemes)) } catch { /* not remembered */ }
}

export function getColorScheme(id: string): ColorScheme {
  return BUILT_IN.get(id) ?? customSchemes.find(s => s.id === id) ?? BUILT_IN.get('dark')!
}

export function isKnownScheme(id: string): boolean {
  return BUILT_IN.has(id) || customSchemes.some(s => s.id === id)
}

export const getCustomSchemes = () => customSchemes

/** A theme with the same id replaces the old one — re-importing updates it. */
export function saveCustomScheme(scheme: ColorScheme): ColorScheme[] {
  customSchemes = [...customSchemes.filter(s => s.id !== scheme.id), scheme]
  storeCustom()
  return customSchemes
}

export function removeCustomScheme(id: string): ColorScheme[] {
  customSchemes = customSchemes.filter(s => s.id !== id)
  storeCustom()
  return customSchemes
}

/** Colors of the sample card in Settings. */
export function schemePreview(s: ColorScheme): SchemePreview {
  const b = s.base
  if (!b) return DARK_PREVIEW
  return {
    bg: b.bgBase, surface: b.bgSurface, border: b.border, text: b.textPrimary, muted: b.textMuted,
    accent: b.accent, success: b.successText ?? b.success, warning: b.warningText ?? b.warning, danger: b.dangerText ?? b.danger,
  }
}

/** #rrggbb + opacity → #rrggbbaa */
function alpha(hex: string, a: number): string {
  return hex.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, '0')
}

/** Opaque mix of two #rrggbb colors; `t` is the share of `b`. */
function mix(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return '#' + [0, 1, 2].map(i => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, '0')).join('')
}

export function cssVars(s: ColorScheme): Record<string, string> {
  const b = s.base!
  const light = s.kind === 'light'
  const term = s.terminal
  const success = b.successText ?? b.success
  const warning = b.warningText ?? b.warning
  // Badges of session types: text in the scheme's own colors, background a tint of it
  const badge = (name: string, color: string) => ({
    [`--type-${name}-text`]: color,
    [`--type-${name}-bg`]: alpha(color, light ? 0.12 : 0.14),
  })
  return {
    '--bg-app': b.bgBase,
    '--bg-sidebar': b.bgSurface,
    '--bg-panel': b.bgOverlay,
    '--bg-elevated': b.bgElevated,
    '--bg-hover': b.bgHover,
    '--bg-active': alpha(b.accent, light ? 0.12 : 0.14),
    '--bg-terminal': b.termBg,
    '--border-subtle': b.borderSubtle,
    '--border-default': b.border,
    '--border-emphasis': b.borderMuted,
    '--text-primary': b.textPrimary,
    '--text-secondary': b.textSecondary,
    '--text-muted': b.textMuted,
    '--text-link': light ? b.accent : b.accentHover,
    '--accent-blue': b.accent,
    '--accent-blue-dim': mix(b.accent, b.bgBase, 0.45),
    '--accent-blue-glow': alpha(b.accent, 0.2),
    '--accent-fg': b.accentFg,
    '--color-success': b.success,
    '--color-warning': b.warning,
    '--color-danger': b.danger,
    '--color-info': b.info,
    '--status-connected': b.success,
    '--status-connecting': b.warning,
    '--status-idle': b.borderMuted,
    '--status-error': b.danger,
    ...badge('ssh', warning),
    ...badge('rdp', b.purple),
    ...badge('vnc', term.cyan ?? b.info),
    ...badge('sftp', success),
    ...badge('ftp', b.info),
    ...badge('tel', term.yellow ?? warning),
    ...badge('ser', b.textSecondary),
    ...badge('local', term.green ?? success),
  }
}

// Every variable a scheme may override — removed when going back to the default
const ALL_VARS = Object.keys(cssVars(COLOR_SCHEMES[1]))

export function applyColorScheme(s: ColorScheme) {
  const root = document.documentElement
  for (const name of ALL_VARS) root.style.removeProperty(name)
  if (s.base) for (const [name, value] of Object.entries(cssVars(s))) root.style.setProperty(name, value)
  root.style.colorScheme = s.kind
  root.dataset.theme = s.kind
  root.dataset.scheme = s.id
}

/** xterm theme: background and text from the scheme, ANSI colors from its palette. */
export function xtermTheme(s: ColorScheme): ITheme {
  if (!s.base) return s.terminal
  return { background: s.base.termBg, foreground: s.base.termFg, cursorAccent: s.base.termBg, ...s.terminal }
}
