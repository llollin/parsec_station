import type { Locale } from '@/i18n'
import type { HelpPage } from './types'
import en from './en'
import ru from './ru'

export type { HelpPage, HelpPageId, HelpBlock } from './types'

const PAGES: Record<Locale, HelpPage[]> = { en, ru }

export function helpPages(locale: Locale): HelpPage[] {
  return PAGES[locale] ?? en
}
