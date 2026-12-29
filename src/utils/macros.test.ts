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

describe('shell scripts', () => {
  it('quotes single quotes, tabs, backslashes and CRLF without sending Enter', () => {
    const input = macroToInput({ shell: 'bash', text: "echo 'a'\r\n\techo \\n", sendEnter: false })
    expect(input).toBe("bash -c \"$(printf '%b' 'echo '\\''a'\\''\\n\\techo \\\\n')\"")
  })

  it('rejects terminal control sequences and sends valid scripts once', () => {
    expect(macroToInput({ shell: 'sh', text: '\x1b[A', sendEnter: true })).toBe('')
    expect(macroToInput({ shell: 'sh', text: 'ls\npwd', sendEnter: true }).split('\r')).toHaveLength(2)
  })
})
