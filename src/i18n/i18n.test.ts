import { describe, it, expect, vi, afterEach } from 'vitest'
import en from './en'
import ru from './ru'
import { i18n, t, setLocale, resolveLocale, LOCALES } from '.'

function leaves(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'string' ? [`${prefix}${k}`] : leaves(v, `${prefix}${k}.`))
}

describe('i18n', () => {
  afterEach(() => setLocale('en'))

  it('ru has exactly the keys of en', () => {
    expect(leaves(ru).sort()).toEqual(leaves(en).sort())
  })

  it('every message compiles in every locale', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const locale of LOCALES) {
      setLocale(locale)
      for (const key of leaves(en)) {
        // Plural messages get a count; named params just stay as {name} when absent
        const text = (t as (k: string, n: number) => string)(key, 2)
        expect(text, `${locale}: ${key}`).not.toBe(key)
        expect(text, `${locale}: ${key}`).not.toBe('')
      }
    }
    expect(warn).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    warn.mockRestore()
    error.mockRestore()
  })

  it('uses Russian plural forms', () => {
    setLocale('ru')
    expect(t('units.days', 1)).toBe('1 день')
    expect(t('units.days', 3)).toBe('3 дня')
    expect(t('units.days', 5)).toBe('5 дней')
    expect(t('units.days', 11)).toBe('11 дней')
    expect(t('units.days', 21)).toBe('21 день')
    expect(t('units.days', 22)).toBe('22 дня')
    expect(t('units.days', 112)).toBe('112 дней')
  })

  it('switches the locale', () => {
    setLocale('ru')
    expect(i18n.global.locale.value).toBe('ru')
    expect(t('common.cancel')).toBe('Отмена')
    expect(resolveLocale('en')).toBe('en')
  })
})
