// `tauri build` with the updater signing key.
//
// tauri.conf.json asks for updater artifacts (signed installers), and Tauri
// refuses to finish a build without the private key. The key is taken from
// TAURI_SIGNING_PRIVATE_KEY (path or contents), otherwise from the file
// PARSEC_SIGNING_KEY_FILE, by default ~/.tauri/parsec.key. Without a key a plain build still works — just without
// the .sig files, so it can't be published as an update; `npm run release`
// requires the key (requireKey).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(import.meta.dirname, '..')
export const KEY_FILE = process.env.PARSEC_SIGNING_KEY_FILE || join(homedir(), '.tauri', 'parsec.key')

/** Runs the build; returns true when the installers are signed for the updater. */
export function tauriBuild({ requireKey = false, args = [] } = {}) {
  const env = { ...process.env }
  if (!env.TAURI_SIGNING_PRIVATE_KEY && existsSync(KEY_FILE)) {
    env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(KEY_FILE, 'utf8')
  }
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= ''
  const signed = !!env.TAURI_SIGNING_PRIVATE_KEY

  let tmp = null
  const extra = []
  if (!signed) {
    if (requireKey) throw new Error(`No signing key: set TAURI_SIGNING_PRIVATE_KEY or put the key at ${KEY_FILE}`)
    console.warn(`⚠ No updater signing key (${KEY_FILE}) — building without update files.`)
    tmp = mkdtempSync(join(tmpdir(), 'parsec-build-'))
    const override = join(tmp, 'no-updater.json')
    writeFileSync(override, JSON.stringify({ bundle: { createUpdaterArtifacts: false } }))
    extra.push('--config', override)
  }

  // The CLI's own script under this node: no shell, so paths need no quoting
  const cli = join(root, 'node_modules/@tauri-apps/cli/tauri.js')
  const run = spawnSync(process.execPath, [cli, 'build', ...extra, ...args], { cwd: root, env, stdio: 'inherit' })
  if (tmp) rmSync(tmp, { recursive: true, force: true })
  if (run.status !== 0) throw new Error('tauri build failed')
  return signed
}

// npm run tauri:build [-- extra tauri args]
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    tauriBuild({ args: process.argv.slice(2) })
  } catch (e) {
    console.error(`\n✖ ${e.message}`)
    process.exit(1)
  }
}
