import { describe, it, expect } from 'vitest'
import { macroToInput } from './macros'

describe('macroToInput', () => {
  it('sends each line followed by Enter', () => {
    expect(macroToInput({ text: 'cd /srv\nls -la', sendEnter: true })).toBe('cd /srv\rls -la\r')
  })

  it('accepts Windows line endings and ignores trailing blank lines', () => {
    expect(macroToInput({ text: 'uptime\r\ndf -h\r\n\r\n', sendEnter: true })).toBe('uptime\rdf -h\r')
  })

  it('can leave the last line typed but not sent', () => {
    expect(macroToInput({ text: 'sudo systemctl restart nginx', sendEnter: false }))
      .toBe('sudo systemctl restart nginx')
    expect(macroToInput({ text: 'cd /tmp\nrm -rf ', sendEnter: false })).toBe('cd /tmp\rrm -rf ')
  })

  it('sends nothing for an empty macro', () => {
    expect(macroToInput({ text: '', sendEnter: true })).toBe('')
    expect(macroToInput({ text: '\n\n', sendEnter: true })).toBe('')
  })
})
