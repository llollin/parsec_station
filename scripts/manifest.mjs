// latest.json for the Tauri updater: which signed packages a build produced
// and how manifests of different machines are combined.
//
// The updater looks up `{os}-{arch}-{installer}` first, then `{os}-{arch}`,
// so every package type gets its own entry, and the plain `{os}-{arch}` one
// points at the default package (NSIS on Windows, AppImage on Linux).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Bundle folders under target/release/bundle, by OS; the first is the default package. */
export const BUNDLES = {
  windows: [
    { installer: 'nsis', dir: 'nsis', ext: '.exe' },
    { installer: 'msi', dir: 'msi', ext: '.msi' },
  ],
  linux: [
    { installer: 'appimage', dir: 'appimage', ext: '.AppImage' },
    { installer: 'deb', dir: 'deb', ext: '.deb' },
    { installer: 'rpm', dir: 'rpm', ext: '.rpm' },
  ],
  macos: [
    { installer: 'app', dir: 'macos', ext: '.app.tar.gz' },
  ],
}

export function updaterOs(platform = process.platform) {
  if (platform === 'win32') return 'windows'
  if (platform === 'linux') return 'linux'
  if (platform === 'darwin') return 'macos'
  return null
}

export function updaterArch(arch = process.arch) {
  return { x64: 'x86_64', arm64: 'aarch64', ia32: 'i686' }[arch] ?? arch
}

// Tauri names packages Parsec_1.2.0_x64-setup.exe, Parsec_1.2.0_amd64.deb,
// Parsec-1.2.0-1.x86_64.rpm — the version always stands between _ or - and _ - or .
const versionIn = (name, version) =>
  new RegExp(`[_-]${version.replace(/\./g, '\\.')}[_.-]`).test(name)

/**
 * Signed packages of this version found in bundleRoot.
 * Each: { installer, file (name), path, signature }.
 * Packages without a .sig (built without the key) are skipped.
 */
export function collectArtifacts(bundleRoot, version, os) {
  const found = []
  for (const b of BUNDLES[os] ?? []) {
    const dir = join(bundleRoot, b.dir)
    if (!existsSync(dir)) continue
    const file = readdirSync(dir).find(f => f.endsWith(b.ext) && versionIn(f, version) && existsSync(join(dir, `${f}.sig`)))
    if (!file) continue
    found.push({
      installer: b.installer,
      file,
      path: join(dir, file),
      signature: readFileSync(join(dir, `${file}.sig`), 'utf8').trim(),
    })
  }
  return found
}

/** `platforms` of latest.json for the packages of one OS. */
export function platformEntries(artifacts, os, arch, baseUrl) {
  const platforms = {}
  for (const a of artifacts) {
    platforms[`${os}-${arch}-${a.installer}`] = { signature: a.signature, url: baseUrl + encodeURIComponent(a.file) }
  }
  // The default package for copies that don't know how they were installed
  const main = artifacts.find(a => a.installer === BUNDLES[os][0].installer) ?? artifacts[0]
  if (main) platforms[`${os}-${arch}`] = platforms[`${os}-${arch}-${main.installer}`]
  return platforms
}

/**
 * Adds to `local` the entries of other systems from `remote` (the manifest
 * already on the server, or one from another machine). Only for the same
 * version: an old installer under a new version number would make the app
 * "update" to the old build again and again. Entries of our own OS always
 * come from this build.
 */
export function mergeManifest(local, remote, os) {
  if (!remote || remote.version !== local.version || typeof remote.platforms !== 'object') {
    return { manifest: local, kept: [] }
  }
  const kept = Object.keys(remote.platforms).filter(key => !key.startsWith(`${os}-`))
  const platforms = { ...local.platforms }
  for (const key of kept) platforms[key] = remote.platforms[key]
  return { manifest: { ...local, platforms }, kept }
}
