// Builds a signed release and the files of one system, the way the CI does it.
// Publishing itself happens through GitHub Releases: push a tag v<version> and
// .github/workflows/release.yml builds both systems and writes latest.json.
// This script is for a manual run — when the CI is down or you want the files
// locally. Run it on each system you publish for — Windows and Linux.
//
//   npm run release                       — build, then prepare release/parsec/
//   npm run release -- --no-build         — only prepare release/parsec/ from the last build
//   npm run release -- --merge latest.json — combine with a manifest from another machine
//   npm run release -- --no-merge         — don't combine with anything
//
// Packages are signed with the updater key (minisign): the app accepts only
// updates signed by the key whose public half is in tauri.conf.json. The key
// is found by scripts/tauri-build.mjs (~/.tauri/parsec.key by default) —
// copy it to every build machine. Lose it, and installed copies can no
// longer be updated — keep a backup.
//
// latest.json lists the packages of every system. A build only knows its
// own, so by default the manifest of the latest release is downloaded and
// the other systems' entries are kept — if it is for the same version.
// The order for a release of both systems:
//   1. Windows: npm run release, upload release/parsec/* to the release
//   2. Linux:   npm run release (picks up the Windows entries), upload release/parsec/*
// Upload the files to the release assets (github.com/llollin/parsec_station/releases):
// the packages first, latest.json last — the moment it appears, installed
// copies start downloading the update.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tauriBuild } from './tauri-build.mjs'
import { collectArtifacts, mergeManifest, platformEntries, updaterArch, updaterOs } from './manifest.mjs'

const root = resolve(import.meta.dirname, '..')
const BASE_URL = 'https://github.com/llollin/parsec_station/releases/latest/download/'

const args = process.argv.slice(2)
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = pkg.version
const changelog = JSON.parse(readFileSync(join(root, 'src/whats-new.json'), 'utf8'))

function fail(message) {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}

const os = updaterOs()
if (!os) fail(`Releases are made on Windows and Linux, not on ${process.platform}`)
const arch = updaterArch()

if (!changelog[version]) fail(`src/whats-new.json has no entry for ${version} — describe the release first`)

if (!args.includes('--no-build')) {
  console.log(`Building Parsec ${version}…`)
  try {
    tauriBuild({ requireKey: true })
  } catch (e) {
    fail(e.message)
  }
}

const artifacts = collectArtifacts(join(root, 'src-tauri/target/release/bundle'), version, os)
if (!artifacts.length) fail(`No signed ${os} packages of ${version} in src-tauri/target/release/bundle — was the build signed?`)

const local = {
  version,
  notes: changelog[version].ru.map(item => `• ${item.title} — ${item.desc}`).join('\n'),
  pub_date: new Date().toISOString(),
  platforms: platformEntries(artifacts, os, arch, BASE_URL),
}

/** The manifest of the other machine: a file from --merge, or the one on the server. */
async function otherManifest() {
  if (args.includes('--no-merge')) return null
  const i = args.indexOf('--merge')
  if (i !== -1) {
    const file = args[i + 1]
    if (!file) fail('--merge needs a path to latest.json')
    return JSON.parse(readFileSync(resolve(file), 'utf8'))
  }
  try {
    const res = await fetch(`${BASE_URL}latest.json`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (e) {
    console.warn(`⚠ Could not read ${BASE_URL}latest.json (${e.message}) — the manifest has only ${os} packages`)
    return null
  }
}

const remote = await otherManifest()
const { manifest, kept } = mergeManifest(local, remote, os)
if (remote && remote.version !== version) {
  console.log(`The server has ${remote.version}: its entries are not carried over to ${version}`)
}

const outDir = join(root, 'release/parsec')
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })
for (const a of artifacts) copyFileSync(a.path, join(outDir, a.file))
writeFileSync(join(outDir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n')

console.log(`\n✔ release/parsec/ is ready (${version}):
${artifacts.map(a => `  ${a.file}`).join('\n')}
  latest.json — ${Object.keys(manifest.platforms).join(', ')}${kept.length ? `\n    (kept from the other build: ${kept.join(', ')})` : ''}
Upload them to the release assets at https://github.com/llollin/parsec_station/releases — the packages first, latest.json last.`)
