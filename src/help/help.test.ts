import { describe, it, expect } from 'vitest'
import en from './en'
import ru from './ru'
import { WHATS_NEW } from '@/whatsNew'
import { APP_VERSION } from '@/appVersion'

describe('help', () => {
  it('ru and en have the same pages and sections', () => {
    expect(ru.map(p => p.id)).toEqual(en.map(p => p.id))
    ru.forEach((page, i) => expect(page.blocks.length, page.id).toBe(en[i].blocks.length))
  })

  it('uses only the allowed markup', () => {
    const allowed = new Set(['p', 'ul', 'li', 'strong', 'em', 'code', 'kbd', 'table', 'tr', 'td'])
    for (const page of [...ru, ...en]) {
      for (const block of page.blocks) {
        for (const [, tag] of block.html.matchAll(/<\/?([a-z0-9]+)/g)) {
          expect(allowed.has(tag), `${page.id}: <${tag}>`).toBe(true)
        }
      }
    }
  })
})

describe("what's new", () => {
  it('describes the current version in both languages', () => {
    const entry = WHATS_NEW[APP_VERSION]
    expect(entry, `add ${APP_VERSION} to src/whatsNew.ts`).toBeDefined()
    expect(entry.ru.length).toBe(entry.en.length)
  })
})
