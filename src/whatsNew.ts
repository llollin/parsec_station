import type { Locale } from '@/i18n'
import CHANGELOG from './whats-new.json'

export interface ChangeItem {
  title: string
  desc: string
}

/**
 * "What's new" shown once after an update, keyed by version (whats-new.json).
 * Keep it short: one line per feature. scripts/release.mjs also puts the
 * Russian list into latest.json as the release notes.
 */
export const WHATS_NEW: Record<string, Record<Locale, ChangeItem[]>> = CHANGELOG
