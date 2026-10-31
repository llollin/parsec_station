import { describe, it, expect } from 'vitest'
import { LogTextFilter } from './termLog'

const ESC = '\x1b'

describe('LogTextFilter', () => {
  it('drops colors, titles and cursor moves', () => {
    const f = new LogTextFilter()
    expect(f.process(`${ESC}]0;root@host: ~\x07${ESC}[01;32mroot@host${ESC}[00m:~# ls\r\n`)).toBe('root@host:~# ls\n')
    expect(f.process(`${ESC}[?2004h${ESC}[K done\r\n`)).toBe(' done\n')
  })

  it('applies backspaces of corrected typing', () => {
    // typed "lsx", erased the x (the shell echoes "\b \b"), then " -l"
    expect(new LogTextFilter().process('lsx\b \b -l\r\n')).toBe('ls -l\n')
  })

  it('keeps a sequence split between chunks', () => {
    const f = new LogTextFilter()
    expect(f.process(`red ${ESC}[3`)).toBe('red ')
    expect(f.process(`1mtext${ESC}[0m\n`)).toBe('text\n')
  })
})
