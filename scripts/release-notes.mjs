// Body of the GitHub release, taken from src/whats-new.json — the same text
// the app shows in "What's new" and the updater puts into latest.json.
//
// Writes it to $GITHUB_OUTPUT as the step output `body`; outside CI it just
// prints it. Also stops the build when the tag does not match package.json,
// so a release can't be published under a version the app never reports.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const changelog = JSON.parse(readFileSync(join(root, 'src/whats-new.json'), 'utf8'))

const ref = process.env.GITHUB_REF ?? ''
if (ref.startsWith('refs/tags/')) {
  const tag = ref.slice('refs/tags/'.length)
  if (tag !== `v${pkg.version}`) {
    console.error(`Tag ${tag} does not match package.json version ${pkg.version}`)
    process.exit(1)
  }
}

const entry = changelog[pkg.version]
if (!entry) {
  console.error(`src/whats-new.json has no entry for ${pkg.version} — describe the release first`)
  process.exit(1)
}

const list = items => items.map(i => `- **${i.title}** — ${i.desc}`).join('\n')
const body = `### Что нового\n${list(entry.ru)}\n\n### What's new\n${list(entry.en)}\n`

const out = process.env.GITHUB_OUTPUT
if (out) writeFileSync(out, `body<<RELEASE_BODY_EOF\n${body}\nRELEASE_BODY_EOF\n`, 'utf8')
else console.log(body)
