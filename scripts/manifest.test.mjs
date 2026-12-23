import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectArtifacts, mergeManifest, platformEntries } from './manifest.mjs'

const BASE = 'https://updates.example/parsec/'
let bundle

function put(dir, file, sig = true) {
  mkdirSync(join(bundle, dir), { recursive: true })
  writeFileSync(join(bundle, dir, file), 'x')
  if (sig) writeFileSync(join(bundle, dir, `${file}.sig`), `sig-of-${file}\n`)
}

beforeAll(() => {
  bundle = mkdtempSync(join(tmpdir(), 'parsec-manifest-'))
  // Real Tauri names, plus an older build left in the folder
  put('nsis', 'Parsec_1.2.0_x64-setup.exe')
  put('nsis', 'Parsec_1.1.0_x64-setup.exe')
  put('msi', 'Parsec_1.2.0_x64_en-US.msi')
  put('appimage', 'Parsec_1.2.0_amd64.AppImage')
  put('deb', 'Parsec_1.2.0_amd64.deb')
  put('rpm', 'Parsec-1.2.0-1.x86_64.rpm')
  put('macos', 'Parsec_1.2.0_aarch64.app.tar.gz')
  // Built without the key: no signature, not publishable
  put('rpm', 'Parsec-1.2.1-1.x86_64.rpm', false)
})
afterAll(() => rmSync(bundle, { recursive: true, force: true }))

describe('release manifest', () => {
  it('finds the signed packages of the version for each system', () => {
    expect(collectArtifacts(bundle, '1.2.0', 'windows').map(a => a.file))
      .toEqual(['Parsec_1.2.0_x64-setup.exe', 'Parsec_1.2.0_x64_en-US.msi'])
    expect(collectArtifacts(bundle, '1.2.0', 'linux').map(a => a.file))
      .toEqual(['Parsec_1.2.0_amd64.AppImage', 'Parsec_1.2.0_amd64.deb', 'Parsec-1.2.0-1.x86_64.rpm'])
    expect(collectArtifacts(bundle, '1.2.1', 'linux')).toEqual([])
    expect(collectArtifacts(bundle, '1.2.0', 'macos').map(a => a.file))
      .toEqual(['Parsec_1.2.0_aarch64.app.tar.gz'])
    expect(collectArtifacts(bundle, '1.2.0', 'linux')[0].signature).toBe('sig-of-Parsec_1.2.0_amd64.AppImage')
  })

  it('gives every package its own entry and the default one to {os}-{arch}', () => {
    const p = platformEntries(collectArtifacts(bundle, '1.2.0', 'linux'), 'linux', 'x86_64', BASE)
    expect(Object.keys(p).sort()).toEqual(['linux-x86_64', 'linux-x86_64-appimage', 'linux-x86_64-deb', 'linux-x86_64-rpm'])
    expect(p['linux-x86_64'].url).toBe(`${BASE}Parsec_1.2.0_amd64.AppImage`)
    const w = platformEntries(collectArtifacts(bundle, '1.2.0', 'windows'), 'windows', 'x86_64', BASE)
    expect(w['windows-x86_64'].url).toBe(`${BASE}Parsec_1.2.0_x64-setup.exe`)
  })

  it('keeps the other system’s entries only for the same version', () => {
    const linux = { version: '1.2.0', platforms: platformEntries(collectArtifacts(bundle, '1.2.0', 'linux'), 'linux', 'x86_64', BASE) }
    const windows = { version: '1.2.0', platforms: { 'windows-x86_64': { url: 'w', signature: 's' }, 'linux-x86_64': { url: 'stale', signature: 's' } } }

    const { manifest, kept } = mergeManifest(linux, windows, 'linux')
    expect(kept).toEqual(['windows-x86_64'])
    expect(manifest.platforms['windows-x86_64'].url).toBe('w')
    // Our own system always comes from this build
    expect(manifest.platforms['linux-x86_64'].url).toBe(`${BASE}Parsec_1.2.0_amd64.AppImage`)

    expect(mergeManifest(linux, { ...windows, version: '1.1.0' }, 'linux')).toEqual({ manifest: linux, kept: [] })
    expect(mergeManifest(linux, null, 'linux').manifest).toBe(linux)
  })
})
