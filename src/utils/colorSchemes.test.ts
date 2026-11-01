import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { COLOR_SCHEMES, cssVars, getColorScheme, xtermTheme } from './colorSchemes'
import { parseVscodeTheme, parseJsonc, loadVscodeTheme } from './vscodeTheme'

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i
const varsCss = readFileSync(resolve(__dirname, '../styles/vars.css'), 'utf8')

describe('color schemes', () => {
  it('have unique ids, and the defaults come first', () => {
    const ids = COLOR_SCHEMES.map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.slice(0, 2)).toEqual(['dark', 'light'])
  })

  it('set only variables that exist in vars.css, with valid colors', () => {
    for (const s of COLOR_SCHEMES.filter(s => s.base)) {
      for (const [name, value] of Object.entries(cssVars(s))) {
        expect(varsCss, `${s.id}: ${name}`).toContain(`${name}:`)
        expect(value, `${s.id}: ${name}`).toMatch(HEX)
      }
    }
  })

  it('give xterm a full palette', () => {
    for (const s of COLOR_SCHEMES) {
      const theme = xtermTheme(s)
      for (const key of ['background', 'foreground', 'red', 'green', 'brightWhite'] as const) {
        expect(theme[key], `${s.id}: ${key}`).toMatch(HEX)
      }
    }
  })

  it('falls back to the default dark scheme for an unknown id', () => {
    expect(getColorScheme('no-such-scheme').id).toBe('dark')
  })
})

describe('VS Code theme import', () => {
  it('reads JSON with comments and trailing commas', () => {
    expect(parseJsonc('{ // c\n "a": "http://x", /* b */ "b": [1, 2,], }')).toEqual({ a: 'http://x', b: [1, 2] })
  })

  it('takes workbench and terminal colors, blending translucent ones', () => {
    const s = parseVscodeTheme(JSON.stringify({
      name: 'My Theme',
      type: 'light',
      colors: {
        'editor.background': '#fafafa',
        'editor.foreground': '#333333',
        'button.background': '#0066cc',
        'list.hoverBackground': '#00000020',
        'terminal.ansiRed': '#cc0000',
      },
    }))
    expect(s.id).toBe('custom:my-theme')
    expect(s.kind).toBe('light')
    expect(s.base?.bgBase).toBe('#fafafa')
    expect(s.base?.accent).toBe('#0066cc')
    expect(s.base?.bgHover).toMatch(HEX)
    expect(s.base?.bgHover).not.toBe('#fafafa')
    expect(s.terminal.red).toBe('#cc0000')
    // Missing ANSI colors come from the default light scheme
    expect(s.terminal.green).toBe(getColorScheme('light').terminal.green)
    for (const value of Object.values(cssVars(s))) expect(value).toMatch(HEX)
  })

  it('guesses the kind from the background when the type is missing', () => {
    expect(parseVscodeTheme({ colors: { 'editor.background': '#101010' } }).kind).toBe('dark')
    expect(parseVscodeTheme({ colors: { 'editor.background': '#f0f0f0' } }).kind).toBe('light')
  })

  it('merges an included base theme under its own colors', async () => {
    const files: Record<string, string> = {
      'd/main.json': '{ "name": "Child", "include": "./base.json", "colors": { "editor.background": "#202020" } }',
      'd/base.json': '{ "colors": { "editor.background": "#000000", "editor.foreground": "#dddddd" } }',
    }
    const theme = await loadVscodeTheme('d/main.json', async p => files[p])
    const s = parseVscodeTheme(theme)
    expect(s.base?.bgBase).toBe('#202020')
    expect(s.base?.textPrimary).toBe('#dddddd')
  })

  it('rejects files without colors', () => {
    expect(() => parseVscodeTheme('not json')).toThrow()
    expect(() => parseVscodeTheme('{ "name": "x" }')).toThrow()
  })
})
