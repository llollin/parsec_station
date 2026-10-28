import { describe, it, expect } from 'vitest'
import { OutputHighlighter } from './termHighlight'

function run(chunks: string[], enabled = true): string {
  const h = new OutputHighlighter()
  return chunks.map(c => h.process(c, enabled)).join('')
}

describe('OutputHighlighter', () => {
  it('colors IP addresses, URLs and keywords', () => {
    expect(run(['IPv4 address for eth0: 185.104.114.177\r\n']))
      .toBe('IPv4 address for eth0: \x1b[95m185.104.114.177\x1b[39m\r\n')
    expect(run(['see https://ubuntu.com/workshop now']))
      .toBe('see \x1b[94;4mhttps://ubuntu.com/workshop\x1b[39;24m now')
    expect(run(['-bash: cd: /sites: No such file or directory']))
      .toContain('\x1b[91mNo such file or directory\x1b[39m')

    const status = run(['Status: active (running), Warning: x'])
    expect(status).toContain('\x1b[92mactive\x1b[39m')
    expect(status).toContain('\x1b[92mrunning\x1b[39m')
    expect(status).toContain('\x1b[93mWarning\x1b[39m')
  })

  it('leaves text colored by the program alone', () => {
    expect(run(['\x1b[01;34mb24.apps4b.ru\x1b[0m  error.log\r\n']))
      .toBe('\x1b[01;34mb24.apps4b.ru\x1b[0m  \x1b[91merror\x1b[39m.log\r\n')
    expect(run(['\x1b[31mfailed in red already\x1b[0m']))
      .toBe('\x1b[31mfailed in red already\x1b[0m')
    // 256-color foreground counts too; resetting it re-enables highlighting
    expect(run(['\x1b[38;5;196mfailed\x1b[39m ok']))
      .toBe('\x1b[38;5;196mfailed\x1b[39m \x1b[92mok\x1b[39m')
  })

  it('keeps escape sequences split across chunks intact', () => {
    expect(run(['abc \x1b[3', '1mred error\x1b[0m done'])).toBe('abc \x1b[31mred error\x1b[0m done')
    expect(run(['\x1b]0;user@host: ~\x07', '$ ok'])).toBe('\x1b]0;user@host: ~\x07$ \x1b[92mok\x1b[39m')
    // An IP inside a window title (OSC) must not be touched
    expect(run(['\x1b]0;title with 10.0.0.1', '\x07after'])).toBe('\x1b]0;title with 10.0.0.1\x07after')
  })

  it('passes output through unchanged when disabled', () => {
    const raw = 'ip 10.0.0.1 error \x1b[1mbold\x1b[0m'
    expect(run([raw], false)).toBe(raw)
  })

  it('does not match inside words', () => {
    const text = 'terrorist bookkeeping okay errorless'
    expect(run([text])).toBe(text)
  })
})
