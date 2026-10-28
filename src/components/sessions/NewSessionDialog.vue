<template>
  <Teleport to="body">
    <div class="overlay" @click.self="closeDialog">
      <div class="dialog" role="dialog" aria-modal="true">
        <!-- Header -->
        <div class="dialog__header">
          <div class="dialog__header-icon">
            <component :is="isEditMode ? EditIcon : PlusCircleIcon" :size="18" />
          </div>
          <div>
            <h2 class="dialog__title">{{ isEditMode ? 'Edit Session' : 'New Session' }}</h2>
            <p class="dialog__subtitle">{{ isEditMode ? 'Update connection settings' : 'Configure a remote connection' }}</p>
          </div>
          <button class="dialog__close" @click="closeDialog">
            <XIcon :size="16" />
          </button>
        </div>

        <!-- Body -->
        <div class="dialog__body">
          <!-- Session type selector -->
          <div class="field">
            <label class="field__label">Connection Type</label>
            <div class="type-grid">
              <button
                v-for="t in sessionTypes"
                :key="t.type"
                class="type-card"
                :class="{ 'type-card--active': form.type === t.type }"
                @click="selectType(t.type)"
              >
                <div class="type-card__icon" :class="`icon--${t.type}`">
                  <component :is="t.icon" :size="18" />
                </div>
                <span class="type-card__label">{{ t.label }}</span>
                <span class="type-card__port">{{ t.type === 'serial' ? 'COM' : ':' + SESSION_DEFAULTS[t.type] }}</span>
              </button>
            </div>
            <p v-if="form.type === 'vnc'" class="field__note">
              The built-in VNC viewer isn't implemented yet — the session can be saved, but not opened.
            </p>
          </div>

          <!-- Two-column form -->
          <div class="form-grid">
            <div class="field field--span2">
              <label class="field__label">Session Name <span class="field__required">*</span></label>
              <input v-model="form.name" class="field__input" placeholder="e.g. prod-web-01" />
            </div>

            <template v-if="isSerial">
              <div class="field">
                <label class="field__label">Serial Port <span class="field__required">*</span></label>
                <div class="file-input">
                  <input v-model="form.host" class="field__input" list="serial-port-list" :placeholder="serialPlaceholder" />
                  <button class="file-input__browse" title="Rescan serial ports" @click="loadSerialPorts">
                    <RefreshCwIcon :size="12" :class="{ spin: serialPortsLoading }" />
                  </button>
                </div>
                <datalist id="serial-port-list">
                  <option v-for="p in serialPorts" :key="p.name" :value="p.name">{{ p.description }}</option>
                </datalist>
                <span v-if="serialPortsError" class="field__error">{{ serialPortsError }}</span>
              </div>

              <div class="field">
                <label class="field__label">Baud Rate</label>
                <input v-model.number="form.port" class="field__input" type="number" min="1" list="baud-rate-list" />
                <datalist id="baud-rate-list">
                  <option v-for="b in SERIAL_BAUD_RATES" :key="b" :value="b" />
                </datalist>
              </div>
            </template>

            <template v-else>
              <div class="field field--span2">
                <label class="field__label">Host / IP Address <span class="field__required">*</span></label>
                <input v-model="form.host" class="field__input" placeholder="192.168.1.1 or hostname.example.com" />
              </div>

              <div class="field">
                <label class="field__label">Port</label>
                <input v-model.number="form.port" class="field__input" type="number" />
              </div>

              <div v-if="hasUsername" class="field">
                <label class="field__label">Username</label>
                <input v-model="form.username" class="field__input" placeholder="root" />
              </div>
            </template>

            <template v-if="form.type === 'ssh' || form.type === 'sftp'">
              <div class="field field--span2">
                <label class="field__label">Authentication</label>
                <div class="auth-tabs">
                  <button
                    v-for="a in ['password', 'key']"
                    :key="a"
                    class="auth-tab"
                    :class="{ 'auth-tab--active': authMode === a }"
                    @click="setAuthMode(a as 'password' | 'key')"
                  >{{ a === 'password' ? 'Password' : 'Private Key' }}</button>
                </div>
              </div>

              <div v-if="authMode === 'password'" class="field field--span2">
                <label class="field__label">Password</label>
                <input v-model="form.password" class="field__input" type="password" placeholder="••••••••" />
              </div>

              <div v-else class="field field--span2">
                <label class="field__label">Private Key Path</label>
                <div class="file-input">
                  <input v-model="form.keyPath" class="field__input" placeholder="~/.ssh/id_rsa" />
                  <button class="file-input__browse" @click="browseKeyFile">Browse</button>
                </div>
              </div>

              <div v-if="authMode === 'key'" class="field field--span2">
                <label class="field__label">Key Passphrase <span class="field__hint">optional — asked on connect if empty</span></label>
                <input v-model="form.password" class="field__input" type="password" placeholder="••••••••" autocomplete="off" />
              </div>

              <div class="field field--span2">
                <label class="field__label">Jump Host <span class="field__hint">connect through another saved SSH session</span></label>
                <select v-model="jumpSessionId" class="field__input">
                  <option value="">None — connect directly</option>
                  <option v-for="j in jumpOptions" :key="j.id" :value="j.id">{{ j.label }}</option>
                </select>
              </div>
            </template>

            <div v-if="form.type === 'rdp'" class="field field--span2">
              <label class="field__label">Password</label>
              <input v-model="form.password" class="field__input" type="password" placeholder="••••••••" autocomplete="off" />
            </div>

            <template v-if="form.type === 'ftp'">
              <div class="field field--span2">
                <label class="anon-label">
                  <input type="checkbox" v-model="ftpAnonymous" class="anon-checkbox" @change="onAnonChange" />
                  Anonymous login
                </label>
              </div>
              <div v-if="!ftpAnonymous" class="field field--span2">
                <label class="field__label">Password</label>
                <input v-model="form.password" class="field__input" type="password" placeholder="••••••••" />
              </div>
              <div class="field field--span2">
                <label class="anon-label">
                  <input type="checkbox" v-model="ftpTls" class="anon-checkbox" />
                  Encrypt with TLS (explicit FTPS)
                </label>
                <label v-if="ftpTls" class="anon-label">
                  <input type="checkbox" v-model="ftpAcceptInvalid" class="anon-checkbox" />
                  Accept an untrusted certificate (self-signed servers)
                </label>
                <span v-if="ftpTls && ftpAcceptInvalid" class="field__error">
                  The connection is encrypted, but the server's identity isn't checked.
                </span>
              </div>
            </template>

            <div class="field">
              <label class="field__label">Group</label>
              <select v-model="form.group" class="field__input">
                <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.label }}</option>
              </select>
            </div>

            <div class="field">
              <label class="field__label">Description</label>
              <input v-model="form.description" class="field__input" placeholder="Optional note" />
            </div>
          </div>

          <!-- SSH port forwarding -->
          <div v-if="form.type === 'ssh'" class="rdp-section">
            <h3 class="rdp-section__title">Port Forwarding</h3>
            <div v-for="(f, i) in forwards" :key="i" class="fwd-row">
              <select v-model="f.kind" class="field__input fwd-row__kind" :title="FORWARD_HINTS[f.kind]">
                <option value="local">Local</option>
                <option value="remote">Remote</option>
                <option value="dynamic">SOCKS</option>
              </select>
              <input
                v-model.number="f.bindPort"
                class="field__input fwd-row__port"
                type="number" min="0" max="65535"
                :placeholder="f.kind === 'remote' ? 'server port' : 'local port'"
              />
              <template v-if="f.kind !== 'dynamic'">
                <span class="fwd-row__arrow">→</span>
                <input
                  v-model="f.destHost"
                  class="field__input fwd-row__host"
                  :placeholder="f.kind === 'local' ? 'host (as seen by server)' : 'localhost'"
                />
                <span class="fwd-row__colon">:</span>
                <input v-model.number="f.destPort" class="field__input fwd-row__port" type="number" min="1" max="65535" placeholder="port" />
              </template>
              <span v-else class="fwd-row__note">SOCKS5 proxy on 127.0.0.1</span>
              <button class="fwd-row__remove" title="Remove" @click="forwards.splice(i, 1)"><XIcon :size="12" /></button>
            </div>
            <p v-if="forwards.length" class="fwd-hint">{{ FORWARD_HINTS[forwards[forwards.length - 1].kind] }}</p>
            <button class="fwd-add" @click="addForward"><PlusIcon :size="12" /> Add forward</button>
          </div>

          <!-- Serial line settings -->
          <div v-if="isSerial" class="rdp-section">
            <h3 class="rdp-section__title">Serial Line</h3>
            <div class="form-grid">
              <div class="field">
                <label class="field__label">Data Bits</label>
                <select v-model.number="serial.dataBits" class="field__input">
                  <option v-for="n in [5, 6, 7, 8]" :key="n" :value="n">{{ n }}</option>
                </select>
              </div>
              <div class="field">
                <label class="field__label">Parity</label>
                <select v-model="serial.parity" class="field__input">
                  <option value="none">None</option>
                  <option value="odd">Odd</option>
                  <option value="even">Even</option>
                </select>
              </div>
              <div class="field">
                <label class="field__label">Stop Bits</label>
                <select v-model.number="serial.stopBits" class="field__input">
                  <option :value="1">1</option>
                  <option :value="2">2</option>
                </select>
              </div>
              <div class="field">
                <label class="field__label">Flow Control</label>
                <select v-model="serial.flowControl" class="field__input">
                  <option value="none">None</option>
                  <option value="software">XON/XOFF (software)</option>
                  <option value="hardware">RTS/CTS (hardware)</option>
                </select>
              </div>
            </div>
          </div>

          <!-- RDP-specific settings -->
          <div v-if="form.type === 'rdp'" class="rdp-section">
            <h3 class="rdp-section__title">Remote Desktop Options</h3>

            <div class="form-grid">
              <div class="field">
                <label class="field__label">Domain</label>
                <input v-model="rdp.domain" class="field__input" placeholder="Optional" />
              </div>

              <div class="field">
                <label class="field__label">Color Depth</label>
                <select v-model.number="rdp.colorDepth" class="field__input">
                  <option :value="15">15 bit</option>
                  <option :value="16">16 bit</option>
                  <option :value="24">24 bit</option>
                  <option :value="32">32 bit</option>
                </select>
              </div>

              <div class="field field--span2 rdp-checks">
                <label class="chk-label">
                  <input type="checkbox" v-model="rdp.fullScreen" class="anon-checkbox" />
                  Full screen
                </label>
                <label class="chk-label">
                  <input type="checkbox" v-model="rdp.adminSession" class="anon-checkbox" />
                  Admin / console session
                </label>
                <label class="chk-label">
                  <input type="checkbox" v-model="rdp.ignoreCertificate" class="anon-checkbox" />
                  Ignore certificate errors
                </label>
                <label class="chk-label" title="Open in mstsc (Windows) or xfreerdp (Linux) instead of the built-in viewer">
                  <input type="checkbox" v-model="rdp.externalClient" class="anon-checkbox" />
                  External client
                </label>
              </div>

              <div class="field field--span2 rdp-checks">
                <label class="chk-label">
                  <input type="checkbox" v-model="rdp.redirectClipboard" class="anon-checkbox" />
                  Clipboard
                </label>
                <label class="chk-label">
                  <input type="checkbox" v-model="rdp.redirectDrives" class="anon-checkbox" />
                  Drives
                </label>
                <label class="chk-label">
                  <input type="checkbox" v-model="rdp.redirectPrinters" class="anon-checkbox" />
                  Printers
                </label>
                <label class="chk-label">
                  <input type="checkbox" v-model="rdp.redirectAudio" class="anon-checkbox" />
                  Audio
                </label>
              </div>

              <div class="field field--span2">
                <label class="chk-label">
                  <input type="checkbox" v-model="rdpUseGateway" class="anon-checkbox" />
                  Use RD Gateway
                </label>
              </div>

              <template v-if="rdpUseGateway">
                <div class="field field--span2">
                  <label class="field__label">Gateway Host</label>
                  <input v-model="rdp.gatewayHost" class="field__input" placeholder="gateway.example.com" />
                </div>
                <div class="field">
                  <label class="field__label">Gateway Port</label>
                  <input v-model.number="rdp.gatewayPort" class="field__input" type="number" placeholder="443" />
                </div>
                <div class="field">
                  <label class="field__label">Gateway Username</label>
                  <input v-model="rdp.gatewayUsername" class="field__input" />
                </div>
                <div class="field field--span2">
                  <label class="field__label">Gateway Password</label>
                  <input v-model="rdp.gatewayPassword" class="field__input" type="password" placeholder="••••••••" />
                </div>
              </template>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="dialog__footer">
          <button class="btn btn--ghost" @click="closeDialog">Cancel</button>
          <template v-if="isEditMode">
            <button class="btn btn--primary" :disabled="!canSubmit" @click="saveEdit">
              <EditIcon :size="13" />
              Save Changes
            </button>
          </template>
          <template v-else>
            <button class="btn btn--secondary" @click="saveAndClose">Save Only</button>
            <button class="btn btn--primary" :disabled="!canSubmit" @click="saveAndConnect">
              <ZapIcon :size="13" />
              Save & Connect
            </button>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import {
  XIcon, PlusCircleIcon, ZapIcon, PencilIcon as EditIcon,
  TerminalIcon, MonitorIcon, FolderOpenIcon, RadioIcon, GlobeIcon, RefreshCwIcon, PlusIcon,
} from 'lucide-vue-next'
import type { SessionType, SessionGroup, RdpOptions, SerialOptions, PortForward } from '@/types'
import { SESSION_DEFAULTS, SERIAL_BAUD_RATES } from '@/types'
import { useUiStore } from '@/stores/ui'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'

const ui = useUiStore()
const sessions = useSessionsStore()
const tabs = useTabsStore()

const isEditMode = computed(() => ui.editSessionId !== null)

const authMode    = ref<'password' | 'key'>('password')
const ftpAnonymous = ref(true)
const ftpTls = ref(false)
const ftpAcceptInvalid = ref(false)

function currentFtpOptions() {
  if (form.value.type !== 'ftp' || !ftpTls.value) return undefined
  return { tls: true, acceptInvalidCerts: ftpAcceptInvalid.value || undefined }
}

// The password field doubles as the key passphrase in key mode —
// don't let a server password silently become a passphrase or vice versa
function setAuthMode(mode: 'password' | 'key') {
  if (authMode.value === mode) return
  authMode.value = mode
  form.value.password = ''
}

function defaultRdp(): Required<RdpOptions> {
  return {
    domain: '', fullScreen: false, colorDepth: 32,
    adminSession: false, ignoreCertificate: false, externalClient: false,
    redirectClipboard: true, redirectDrives: false, redirectPrinters: false, redirectAudio: false,
    gatewayHost: '', gatewayPort: 443, gatewayUsername: '', gatewayPassword: '',
  }
}

const rdp = ref(defaultRdp())
const rdpUseGateway = ref(false)

function defaultSerial(): Required<SerialOptions> {
  return { dataBits: 8, parity: 'none', stopBits: 1, flowControl: 'none' }
}

const serial = ref(defaultSerial())

// ── Jump host & port forwarding (SSH) ─────────────────────────────────────
const jumpSessionId = ref('')
const forwards = ref<PortForward[]>([])

const FORWARD_HINTS: Record<PortForward['kind'], string> = {
  local:   'Local: a port on this computer reaches host:port from the server — like ssh -L.',
  remote:  'Remote: a port on the server reaches host:port on this computer — like ssh -R.',
  dynamic: 'SOCKS: a SOCKS5 proxy on this computer that goes out through the server — like ssh -D.',
}

const jumpOptions = computed(() =>
  sessions.allSessions
    .filter(s => s.type === 'ssh' && s.id !== ui.editSessionId)
    .map(s => ({ id: s.id, label: `${s.name} — ${s.username ? s.username + '@' : ''}${s.host}:${s.port}` })))

function addForward() {
  forwards.value.push({ kind: 'local', bindPort: 0, destHost: '', destPort: undefined })
}

function currentForwards(): PortForward[] | undefined {
  if (form.value.type !== 'ssh') return undefined
  const valid = forwards.value
    .filter(f => f.bindPort > 0 || f.kind === 'remote')
    .filter(f => f.kind === 'dynamic' || (f.destPort ?? 0) > 0)
    .map(f => ({
      kind: f.kind,
      bindPort: Number(f.bindPort) || 0,
      ...(f.kind === 'dynamic' ? {} : { destHost: f.destHost?.trim() || undefined, destPort: Number(f.destPort) }),
    }))
  return valid.length ? valid : undefined
}

function currentJump(): string | undefined {
  return (form.value.type === 'ssh' || form.value.type === 'sftp') && jumpSessionId.value
    ? jumpSessionId.value
    : undefined
}
const serialPorts = ref<{ name: string; description: string }[]>([])
const serialPortsLoading = ref(false)
const serialPortsError = ref('')

function buildGroupOptions(list: SessionGroup[], depth = 0): { id: string; label: string }[] {
  return list.flatMap(g => [
    { id: g.id, label: '　'.repeat(depth) + (depth ? '↳ ' : '') + g.name },
    ...buildGroupOptions(g.children ?? [], depth + 1),
  ])
}
const groupOptions = computed(() => buildGroupOptions(sessions.groups))

const form = ref({
  name: '',
  type: 'ssh' as SessionType,
  host: '',
  port: 22,
  username: '',
  password: '',
  keyPath: '',
  group: ui.presetGroup ?? sessions.groups[0]?.id ?? '',
  description: '',
})

const isSerial    = computed(() => form.value.type === 'serial')
// Telnet logs in inside the terminal; serial and VNC have no user name
const hasUsername = computed(() => !['telnet', 'serial', 'vnc'].includes(form.value.type))

const serialPlaceholder = computed(() =>
  serialPorts.value[0]?.name ?? (navigator.userAgent.includes('Windows') ? 'COM3' : '/dev/ttyUSB0'))

async function loadSerialPorts() {
  if (!('__TAURI_INTERNALS__' in window)) return
  serialPortsLoading.value = true
  serialPortsError.value = ''
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    serialPorts.value = await invoke('serial_list_ports')
    if (!form.value.host && serialPorts.value.length) form.value.host = serialPorts.value[0].name
    if (!serialPorts.value.length) serialPortsError.value = 'No serial ports found'
  } catch (e) {
    serialPortsError.value = String(e)
  } finally {
    serialPortsLoading.value = false
  }
}

watch(() => ui.editSessionId, (id) => {
  if (!id) return
  const s = sessions.allSessions.find(s => s.id === id)
  if (!s) return
  form.value = {
    name: s.name,
    type: s.type,
    host: s.host,
    port: s.port,
    username: s.username ?? '',
    password: s.password ?? '',
    keyPath: s.keyPath ?? '',
    group: s.group ?? sessions.groups[0]?.id ?? '',
    description: s.description ?? '',
  }
  authMode.value = s.authMode ?? 'password'
  rdp.value = { ...defaultRdp(), ...s.rdpOptions }
  rdpUseGateway.value = !!s.rdpOptions?.gatewayHost
  serial.value = { ...defaultSerial(), ...s.serialOptions }
  jumpSessionId.value = s.jumpSessionId ?? ''
  ftpTls.value = !!s.ftpOptions?.tls
  ftpAcceptInvalid.value = !!s.ftpOptions?.acceptInvalidCerts
  forwards.value = (s.forwards ?? []).map(f => ({ ...f }))
  if (s.type === 'serial') loadSerialPorts()
}, { immediate: true })

onMounted(() => {
  if (!isEditMode.value) {
    if (ui.presetGroup) form.value.group = ui.presetGroup
    if (ui.presetType) selectType(ui.presetType)
  }
})

const sessionTypes = [
  { type: 'ssh' as SessionType,    label: 'SSH',    icon: TerminalIcon   },
  { type: 'rdp' as SessionType,    label: 'RDP',    icon: MonitorIcon    },
  { type: 'vnc' as SessionType,    label: 'VNC',    icon: MonitorIcon    },
  { type: 'sftp' as SessionType,   label: 'SFTP',   icon: FolderOpenIcon },
  { type: 'ftp' as SessionType,    label: 'FTP',    icon: GlobeIcon      },
  { type: 'telnet' as SessionType, label: 'Telnet', icon: RadioIcon      },
  { type: 'serial' as SessionType, label: 'Serial', icon: RadioIcon      },
]

function selectType(type: SessionType) {
  const wasSerial = form.value.type === 'serial'
  form.value.type = type
  form.value.port = SESSION_DEFAULTS[type]
  // A COM port name is not a host and vice versa
  if (wasSerial !== (type === 'serial')) form.value.host = ''
  if (!hasUsername.value) form.value.username = ''
  if (type === 'serial') loadSerialPorts()
  if (type === 'ftp' && ftpAnonymous.value) {
    form.value.username = 'anonymous'
    form.value.password = ''
  }
}

function onAnonChange() {
  if (ftpAnonymous.value) {
    form.value.username = 'anonymous'
    form.value.password = ''
  } else {
    form.value.username = ''
  }
}

const canSubmit = computed(() => form.value.name.trim() && form.value.host.trim())

async function browseKeyFile() {
  if (!('__TAURI_INTERNALS__' in window)) return
  const { open } = await import('@tauri-apps/plugin-dialog')
  const filePath = await open({
    title: 'Select Private Key',
    filters: [
      { name: 'Private Keys', extensions: ['pem', 'key', 'ppk'] },
      { name: 'All Files',    extensions: ['*'] },
    ],
    multiple: false,
    directory: false,
  })
  if (filePath) form.value.keyPath = filePath as string
}

function closeDialog() {
  ui.showNewSession = false
  ui.editSessionId = null
  ui.presetType = null
  ui.presetGroup = null
}

function resetForm() {
  form.value = {
    name: '', type: 'ssh', host: '', port: 22,
    username: '', password: '', keyPath: '',
    group: sessions.groups[0]?.id ?? '', description: '',
  }
  authMode.value = 'password'
  rdp.value = defaultRdp()
  rdpUseGateway.value = false
  serial.value = defaultSerial()
  jumpSessionId.value = ''
  forwards.value = []
  ftpTls.value = false
  ftpAcceptInvalid.value = false
}

function currentSerialOptions(): SerialOptions | undefined {
  return form.value.type === 'serial' ? { ...serial.value } : undefined
}

function currentRdpOptions(): RdpOptions | undefined {
  if (form.value.type !== 'rdp') return undefined
  return {
    ...rdp.value,
    gatewayHost: rdpUseGateway.value ? rdp.value.gatewayHost : undefined,
    gatewayPort: rdpUseGateway.value ? rdp.value.gatewayPort : undefined,
    gatewayUsername: rdpUseGateway.value ? rdp.value.gatewayUsername : undefined,
    gatewayPassword: rdpUseGateway.value ? rdp.value.gatewayPassword : undefined,
  }
}

function saveEdit() {
  if (!canSubmit.value || !ui.editSessionId) return
  sessions.updateSession(ui.editSessionId, { ...form.value, authMode: authMode.value, rdpOptions: currentRdpOptions(), serialOptions: currentSerialOptions(), jumpSessionId: currentJump(), forwards: currentForwards(), ftpOptions: currentFtpOptions() })
  closeDialog()
}

function saveAndClose() {
  if (!canSubmit.value) return
  sessions.addSession({ ...form.value, authMode: authMode.value, rdpOptions: currentRdpOptions(), serialOptions: currentSerialOptions(), jumpSessionId: currentJump(), forwards: currentForwards(), ftpOptions: currentFtpOptions() })
  closeDialog()
  resetForm()
}

function saveAndConnect() {
  if (!canSubmit.value) return
  const id = `s${Date.now()}`
  const session = { ...form.value, id, authMode: authMode.value, rdpOptions: currentRdpOptions(), serialOptions: currentSerialOptions(), jumpSessionId: currentJump(), forwards: currentForwards(), ftpOptions: currentFtpOptions(), status: 'idle' as const }
  sessions.addSession(session)
  const stored = sessions.allSessions.find(s => s.id === id) ?? session as any
  tabs.open(stored)
  closeDialog()
  resetForm()
}
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,.6);
  backdrop-filter: blur(3px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  animation: fade-in var(--ease-normal);
}

.dialog {
  width: 560px;
  max-height: 88vh;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  display: flex;
  flex-direction: column;
  box-shadow: 0 24px 80px rgba(0,0,0,.5);
  overflow: hidden;
  animation: fade-in var(--ease-normal);
}

/* Header */
.dialog__header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 18px 20px 16px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.dialog__header-icon {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-active);
  border: 1px solid var(--accent-blue-dim);
  border-radius: var(--r-md);
  color: var(--accent-blue);
  flex-shrink: 0;
}

.dialog__title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.dialog__subtitle {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 1px;
}

.dialog__close {
  margin-left: auto;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.dialog__close:hover { color: var(--text-primary); background: var(--bg-hover); }

/* Body */
.dialog__body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

/* Type grid */
.type-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
}

.type-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 10px 6px 8px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-md);
  cursor: pointer;
  transition: all var(--ease-fast);
}
.type-card:hover { border-color: var(--border-emphasis); background: var(--bg-hover); }
.type-card--active {
  border-color: var(--accent-blue) !important;
  background: var(--bg-active) !important;
}

.type-card__icon {
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
}
.icon--ssh    { background: var(--type-ssh-bg);  color: var(--type-ssh-text); }
.icon--rdp    { background: var(--type-rdp-bg);  color: var(--type-rdp-text); }
.icon--vnc    { background: var(--type-vnc-bg);  color: var(--type-vnc-text); }
.icon--sftp   { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.icon--ftp    { background: var(--type-ftp-bg);  color: var(--type-ftp-text); }
.icon--telnet { background: var(--type-tel-bg);  color: var(--type-tel-text); }
.icon--serial { background: var(--type-ser-bg);  color: var(--type-ser-text); }

.type-card__label { font-size: 11px; font-weight: 600; color: var(--text-primary); }
.type-card__port  { font-size: 10px; color: var(--text-muted); font-family: var(--font-mono); }

/* Form grid */
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.field { display: flex; flex-direction: column; gap: 5px; }
.field--span2 { grid-column: 1 / -1; }

.field__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary);
}

.field__required { color: var(--color-danger); }
.field__hint { font-weight: 400; color: var(--text-muted); margin-left: 4px; }
.field__note { margin-top: 8px; font-size: 11px; color: var(--color-warning); }

/* Port forwarding rows */
.fwd-row { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.fwd-row .field__input { height: 30px; }
.fwd-row__kind { width: 88px; flex-shrink: 0; }
.fwd-row__port { width: 82px; flex-shrink: 0; }
.fwd-row__host { flex: 1; min-width: 0; }
.fwd-row__arrow, .fwd-row__colon { color: var(--text-muted); font-size: 12px; }
.fwd-row__note { flex: 1; font-size: 11px; color: var(--text-muted); }
.fwd-row__remove {
  display: flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; flex-shrink: 0;
  border-radius: var(--r-xs); color: var(--text-muted);
}
.fwd-row__remove:hover { color: var(--color-danger); background: var(--bg-hover); }
.fwd-hint { margin: 2px 0 8px; font-size: 11px; color: var(--text-muted); }
.fwd-add {
  display: inline-flex; align-items: center; gap: 5px;
  height: 28px; padding: 0 10px;
  border-radius: var(--r-sm); border: 1px dashed var(--border-default);
  font-size: 12px; color: var(--text-secondary);
}
.fwd-add:hover { color: var(--accent-blue); border-color: var(--accent-blue); }
.field__error { font-size: 11px; color: var(--color-danger); }
.spin { animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.field__input {
  height: 32px;
  padding: 0 10px;
  width: 100%;
}

/* Anonymous checkbox */
.anon-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-primary);
  cursor: pointer;
  user-select: none;
}
.anon-checkbox {
  width: 15px;
  height: 15px;
  accent-color: var(--accent-blue);
  cursor: pointer;
}

/* RDP section */
.rdp-section {
  border-top: 1px solid var(--border-subtle);
  padding-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rdp-section__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  letter-spacing: .04em;
  text-transform: uppercase;
}

.rdp-checks {
  flex-direction: row;
  flex-wrap: wrap;
  gap: 14px !important;
}

.chk-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-primary);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}

/* Auth tabs */
.auth-tabs {
  display: flex;
  gap: 4px;
}

.auth-tab {
  height: 28px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-default);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-secondary);
  transition: all var(--ease-fast);
}
.auth-tab:hover { border-color: var(--border-emphasis); color: var(--text-primary); }
.auth-tab--active {
  border-color: var(--accent-blue);
  background: var(--bg-active);
  color: var(--text-primary);
}

/* File input */
.file-input { display: flex; gap: 6px; }
.file-input .field__input { flex: 1; }
.file-input__browse {
  height: 32px;
  padding: 0 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-default);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-secondary);
  flex-shrink: 0;
  transition: all var(--ease-fast);
}
.file-input__browse:hover { border-color: var(--border-emphasis); color: var(--text-primary); }

/* Footer */
.dialog__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 14px 20px;
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.btn {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 16px;
  border-radius: var(--r-sm);
  font-size: 13px;
  font-weight: 500;
  transition: all var(--ease-fast);
}

.btn--ghost {
  color: var(--text-secondary);
  background: transparent;
}
.btn--ghost:hover { color: var(--text-primary); background: var(--bg-hover); }

.btn--secondary {
  color: var(--text-primary);
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
}
.btn--secondary:hover { border-color: var(--border-emphasis); background: var(--bg-hover); }

.btn--primary {
  color: #fff;
  background: var(--accent-blue);
}
.btn--primary:hover:not(:disabled) { opacity: .85; }
.btn--primary:disabled { opacity: .4; cursor: not-allowed; }
</style>
