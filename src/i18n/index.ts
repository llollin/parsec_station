import { createI18n } from 'vue-i18n'
import en, { type MessageSchema } from './en'
import ru from './ru'

export type Locale = 'en' | 'ru'
/** What the user picked in Settings; 'auto' follows the system language */
export type LanguagePref = 'auto' | Locale

export const LOCALES: Locale[] = ['en', 'ru']

declare module 'vue-i18n' {
  // Typed keys for t() — a typo in a key is a type error
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  export interface DefineLocaleMessage extends MessageSchema {}
}

/**
 * Russian plural forms: 1 файл, 2 файла, 5 файлов.
 * Messages with 4 forms get a separate zero form first: "нет файлов | {n} файл | …".
 */
function ruPlural(choice: number, choicesLength: number): number {
  const n = Math.abs(choice)
  if (choicesLength === 4) {
    if (n === 0) return 0
    return 1 + ruPlural(n, 3)
  }
  if (choicesLength < 3) return n === 1 ? 0 : 1
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 0
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 1
  return 2
}

export function systemLocale(): Locale {
  const langs = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []
  for (const l of langs) {
    const base = l.toLowerCase().split('-')[0]
    if ((LOCALES as string[]).includes(base)) return base as Locale
  }
  return 'en'
}

export function resolveLocale(pref: LanguagePref): Locale {
  return pref === 'auto' ? systemLocale() : pref
}

export const i18n = createI18n<[MessageSchema], Locale, false>({
  legacy: false,
  locale: systemLocale(),
  fallbackLocale: 'en',
  messages: { en, ru },
  pluralRules: { ru: ruPlural },
  missingWarn: import.meta.env.DEV,
  fallbackWarn: false,
})

/** For code outside components (stores, utils, dialogs) */
export const t = i18n.global.t

export function currentLocale(): Locale {
  return i18n.global.locale.value
}

export function setLocale(locale: Locale) {
  i18n.global.locale.value = locale
  if (typeof document !== 'undefined') document.documentElement.lang = locale
}
