// Builds a signed release and the files for the update server.
//
//   npm run release              — build, then prepare release/parsec/
//   npm run release -- --no-build — only prepare release/parsec/ from the last build
//
// The installer is signed with the updater key (minisign): the app accepts
// only updates signed by the key whose public half is in tauri.conf.json.
// The private key is taken from TAURI_SIGNING_PRIVATE_KEY (path or contents),
// otherwise from ~/.tauri/parsec.key. Lose it, and installed copies can no
// longer be updated — keep a backup.
//
// Upload everything from release/parsec/ to /opt/infra/releases/parsec/ on the
// server (served as https://updates.llollin.ru/parsec/). Upload latest.json
// last: the moment it appears, installed copies start downloading the update.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const BASE_URL = 'https://updates.llollin.ru/parsec/'

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = pkg.version
const changelog = JSON.parse(readFileSync(join(root, 'src/whats-new.json'), 'utf8'))

function fail(message) {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}

if (!changelog[version]) fail(`src/whats-new.json has no entry for ${version} — describe the release first`)

if (!process.argv.includes('--no-build')) {
  const env = { ...process.env }
  if (!env.TAURI_SIGNING_PRIVATE_KEY) {
    const keyFile = join(homedir(), '.tauri', 'parsec.key')
    if (!existsSync(keyFile)) fail(`No signing key: set TAURI_SIGNING_PRIVATE_KEY or put the key at ${keyFile}`)
    env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(keyFile, 'utf8')
  }
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= ''

  console.log(`Building Parsec ${version}…`)
  const build = spawnSync('npx tauri build', { cwd: root, env, stdio: 'inherit', shell: true })
  if (build.status !== 0) fail('tauri build failed')
}

// Windows installer (NSIS). Other platforms get their own entries when built there.
const nsisDir = join(root, 'src-tauri/target/release/bundle/nsis')
const installer = `Parsec_${version}_x64-setup.exe`
const signature = `${installer}.sig`
for (const f of [installer, signature]) {
  if (!existsSync(join(nsisDir, f))) fail(`${f} not found in ${nsisDir} — was the build signed?`)
}

const outDir = join(root, 'release/parsec')
mkdirSync(outDir, { recursive: true })
copyFileSync(join(nsisDir, installer), join(outDir, installer))

const notes = changelog[version].ru.map(item => `• ${item.title} — ${item.desc}`).join('\n')
const latest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature: readFileSync(join(nsisDir, signature), 'utf8').trim(),
      url: BASE_URL + installer,
    },
  },
}
writeFileSync(join(outDir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n')

console.log(`\n✔ release/parsec/ is ready:
  ${installer}
  latest.json
Upload them to /opt/infra/releases/parsec/ — the installer first, latest.json last.`)
