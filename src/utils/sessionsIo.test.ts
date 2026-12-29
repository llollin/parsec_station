import { describe, it, expect } from 'vitest'
import type { Session, SessionGroup } from '@/types'
import {
  exportSessions, parseImport, decodeImportFile, EXPORT_FORMAT,
  collectSecrets, encryptSecrets, decryptSecrets, applySecrets, WrongPasswordError,
} from './sessionsIo'

const session = (over: Partial<Session>): Session => ({
  id: 's1', name: 'web', type: 'ssh', host: '10.0.0.1', port: 22, status: 'connected', ...over,
})

function allSessions(groups: SessionGroup[]): Session[] {
  return groups.flatMap(g => [...g.sessions, ...allSessions(g.children ?? [])])
}

describe('exportSessions', () => {
  it('never writes passwords, gateway passwords or connection status', () => {
    const json = exportSessions([{
      id: 'g', name: 'Prod', expanded: true, children: [],
      sessions: [session({ password: 'secret', rdpOptions: { gatewayHost: 'gw', gatewayPassword: 'gwsecret' } })],
    }])
    expect(json).not.toContain('secret')
    const data = JSON.parse(json)
    expect(data.format).toBe(EXPORT_FORMAT)
    expect(data.groups[0].sessions[0].status).toBe('idle')
    expect(data.groups[0].sessions[0].rdpOptions.gatewayHost).toBe('gw')
  })
})

describe('parseImport — Parsec JSON', () => {
  it('re-numbers ids and keeps jump host links pointing at the new ids', () => {
    const file = JSON.stringify({
      format: EXPORT_FORMAT,
      groups: [{
        id: 'g1', name: 'Lab', expanded: true, children: [],
        sessions: [
          session({ id: 'jump', name: 'bastion' }),
          session({ id: 'target', name: 'db', host: '10.0.0.2', jumpSessionId: 'jump' }),
        ],
      }],
    })
    const { groups, skipped } = parseImport(file)
    const [bastion, db] = allSessions(groups)
    expect(skipped).toEqual([])
    expect(bastion.id).not.toBe('jump')
    expect(db.jumpSessionId).toBe(bastion.id)
  })

  it('drops (and reports) jump links to sessions missing from the file', () => {
    const file = JSON.stringify([{ id: 'g', name: 'G', expanded: true, sessions: [session({ jumpSessionId: 'nowhere' })] }])
    const { groups, skipped } = parseImport(file)
    expect(allSessions(groups)[0].jumpSessionId).toBeUndefined()
    expect(skipped.join()).toContain('jump host')
  })

  it('accepts a raw sessions.json and skips broken entries', () => {
    const file = JSON.stringify([{ id: 'g', name: 'G', sessions: [session({}), { name: 'bad', type: 'gopher', host: 'x' }] }])
    const { groups, skipped } = parseImport(file)
    expect(allSessions(groups)).toHaveLength(1)
    expect(skipped).toHaveLength(1)
  })
})

describe('macros in export / import', () => {
  const macros = [
    { id: 'm1', name: 'restart nginx', text: 'sudo systemctl restart nginx', sendEnter: true },
    { id: 'm2', name: 'tail log', text: 'tail -f /var/log/app.log', sendEnter: false },
  ]

  it('round-trips macros through export and import', () => {
    const json = exportSessions([{ id: 'g', name: 'G', expanded: true, children: [], sessions: [session({})] }], macros)
    expect(JSON.parse(json).macros).toHaveLength(2)

    const { macros: imported } = parseImport(json)
    expect(imported.map(m => [m.name, m.text, m.sendEnter]))
      .toEqual([['restart nginx', 'sudo systemctl restart nginx', true], ['tail log', 'tail -f /var/log/app.log', false]])
    // Fresh ids so an import never collides with existing macros
    expect(imported[0].id).not.toBe('m1')
  })

  it('exports an empty macro list when none are given, and drops malformed ones', () => {
    expect(JSON.parse(exportSessions([])).macros).toEqual([])
    const file = JSON.stringify({ format: EXPORT_FORMAT, groups: [], macros: [{ name: 'ok', text: 'ls' }, { name: 'bad' }, null] })
    expect(parseImport(file).macros.map(m => m.name)).toEqual(['ok'])
  })

  it('MobaXterm imports carry no macros', () => {
    expect(parseImport('[Bookmarks]\r\nrouter=#98#1%h%23%%%2%%%%%0%0%%1080%#MobaFont%10#0# #-1').macros).toEqual([])
  })
})

describe('parseImport — MobaXterm', () => {
  const moba = [
    '[Bookmarks]',
    'SubRep=',
    'ImgNum=42',
    'router=#98#1%192.168.0.1%23%%%2%%%%%0%0%%1080%#MobaFont%10#0# #-1',
    '',
    '[Bookmarks_1]',
    'SubRep=Work\\Servers',
    'ImgNum=41',
    'web-01=#109#0%10.10.0.11%2222%deploy%%-1%-1%%%22%%0%0%0#MobaFont%10#0# #-1',
    'term=#91#4%10.10.0.50%3389%admin%0%-1#MobaFont%10#0# #-1',
    'wsl=#140#14%Ubuntu%0%%#MobaFont%10#0# #-1',
  ].join('\r\n')

  it('imports supported sessions into nested folders', () => {
    const { groups, skipped } = parseImport(moba)
    expect(groups).toHaveLength(1)
    const root = groups[0]
    expect(root.sessions.map(s => [s.name, s.type, s.port])).toEqual([['router', 'telnet', 23]])
    const servers = root.children![0].children![0]
    expect(servers.name).toBe('Servers')
    expect(servers.sessions.map(s => [s.name, s.type, s.host, s.port, s.username]))
      .toEqual([['web-01', 'ssh', '10.10.0.11', 2222, 'deploy'], ['term', 'rdp', '10.10.0.50', 3389, 'admin']])
    expect(skipped.join()).toContain('WSL')
  })

  it('rejects unrecognized files', () => {
    expect(() => parseImport('hello world')).toThrow(/Unrecognized/)
  })
})

describe('decodeImportFile', () => {
  it('reads UTF-8 (with BOM) and falls back to the ANSI code page', () => {
    const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Роутер')])
    expect(decodeImportFile(utf8.buffer)).toBe('Роутер')
    // "Роутер" in windows-1251 — what MobaXterm writes on a Russian Windows
    const cp1251 = new Uint8Array([0xd0, 0xee, 0xf3, 0xf2, 0xe5, 0xf0])
    const decoded = decodeImportFile(cp1251.buffer)
    expect(decoded).toHaveLength(6)
    expect(decoded).not.toContain('�')
  })
})

describe('passwords in exports', () => {
  const groups: SessionGroup[] = [{
    id: 'g', name: 'Prod', expanded: true, children: [],
    sessions: [
      session({ id: 'a', password: 'pw-a' }),
      session({ id: 'b', host: '10.0.0.2', type: 'rdp', port: 3389, rdpOptions: { gatewayHost: 'gw', gatewayPassword: 'gw-b' } }),
      session({ id: 'c', host: '10.0.0.3' }),
    ],
  }]

  it('round-trips through the encrypted block and lands on the re-numbered sessions', async () => {
    const enc = await encryptSecrets(collectSecrets(groups), 'export pass')
    const json = exportSessions(groups, [], enc)
    expect(json).not.toContain('pw-a')
    expect(json).not.toContain('gw-b')

    const result = parseImport(json)
    expect(result.secrets).toBeDefined()
    applySecrets(result, await decryptSecrets(result.secrets!, 'export pass'))
    const [a, b, c] = allSessions(result.groups)
    expect(a.id).not.toBe('a')
    expect(a.password).toBe('pw-a')
    expect(b.rdpOptions?.gatewayPassword).toBe('gw-b')
    expect(c.password).toBeUndefined()
  })

  it('rejects a wrong password', async () => {
    const enc = await encryptSecrets({ a: { password: 'x' } }, 'right')
    await expect(decryptSecrets(enc, 'wrong')).rejects.toBeInstanceOf(WrongPasswordError)
  })
})

describe('macro portability', () => {
  it('remaps session links and preserves folder and parameter mode without local paths or hotkeys', () => {
    const json = exportSessions([{ id: 'g', name: 'Demo', sessions: [session({})], expanded: true }], [{
      id: 'm', name: 'demo', text: 'echo {{name}}', sendEnter: true, shell: 'bash',
      folder: 'Tools', sessionId: 's1', parameters: true, filePath: '/private/demo.sh', shortcut: 3,
    }])
    expect(json).not.toContain('/private')
    expect(json).not.toContain('shortcut')
    const data = JSON.parse(json)
    Object.assign(data.macros[0], { filePath: '/untrusted.sh', shortcut: 1 })
    const imported = parseImport(JSON.stringify(data))
    expect(imported.macros[0]).toMatchObject({
      folder: 'Tools', parameters: true, shell: 'bash', sessionId: imported.groups[0].sessions[0].id,
    })
    expect(imported.macros[0].filePath).toBeUndefined()
    expect(imported.macros[0].shortcut).toBeUndefined()
  })
})
