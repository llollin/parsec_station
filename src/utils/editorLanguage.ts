import { StreamLanguage, type StreamParser } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { python } from '@codemirror/legacy-modes/mode/python'
import { yaml } from '@codemirror/legacy-modes/mode/yaml'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { standardSQL } from '@codemirror/legacy-modes/mode/sql'
import { nginx } from '@codemirror/legacy-modes/mode/nginx'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'
import { rust } from '@codemirror/legacy-modes/mode/rust'
import { go } from '@codemirror/legacy-modes/mode/go'
import { xml } from '@codemirror/legacy-modes/mode/xml'
import { c, cpp, csharp, java } from '@codemirror/legacy-modes/mode/clike'

const modes: Record<string, StreamParser<unknown>> = {
  sh: shell, bash: shell, bashrc: shell, zsh: shell, zshrc: shell, profile: shell,
  py: python, ps1: powerShell, yaml, yml: yaml, toml, sql: standardSQL, dockerfile: dockerFile,
  ini: properties, env: properties, conf: properties, properties, cfg: properties,
  rs: rust, go, xml, svg: xml, c, cpp, h: cpp, java, cs: csharp,
}

export function editorLanguage(filename: string, text: string) {
  const name = filename.toLowerCase()
  const ext = name.split('.').pop()!
  if (name === 'nginx.conf') return StreamLanguage.define(nginx)
  if (/^[cm]?[jt]sx?$/.test(ext)) return javascript({ typescript: ext.includes('ts'), jsx: ext.endsWith('x') })
  if (ext === 'json') return json()
  if (ext === 'css') return css()
  if (ext === 'md' || ext === 'markdown') return markdown()
  if (['htm', 'html', 'vue'].includes(ext)) return html()
  if (Object.hasOwnProperty.call(modes, ext)) return StreamLanguage.define(modes[ext])
  if (/^#!.*\b(bash|sh|zsh)\b/.test(text)) return StreamLanguage.define(shell)
  if (/^#!.*\bpython\d*/.test(text)) return StreamLanguage.define(python)
  return []
}
