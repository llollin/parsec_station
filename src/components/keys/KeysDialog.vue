<template>
  <Teleport to="body">
    <div class="overlay" v-on="backdrop" @keydown.esc="close">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="keys-title">
        <div class="dialog__header">
          <div class="dialog__header-icon"><KeyRoundIcon :size="18" /></div>
          <div>
            <h2 id="keys-title" class="dialog__title">{{ t('keys.title') }}</h2>
            <p class="dialog__subtitle">{{ t('keys.subtitle') }}</p>
          </div>
          <button class="dialog__close" :title="t('settings.closeEsc')" @click="close"><XIcon :size="16" /></button>
        </div>

        <div class="dialog__body">
          <!-- Install target -->
          <div class="target">
            <span class="target__label">{{ t('keys.installTo') }}</span>
            <select v-model="targetTabId" class="field__input target__select" :disabled="!targets.length">
              <option v-if="!targets.length" value="">{{ t('keys.noTargets') }}</option>
              <option v-for="tb in targets" :key="tb.id" :value="tb.id">
                {{ tb.title }} — {{ tb.username ? tb.username + '@' : '' }}{{ tb.host }}
              </option>
            </select>
          </div>

          <!-- Keys in ~/.ssh -->
          <div v-if="loading" class="empty">{{ t('files.loading') }}</div>
          <div v-else-if="!keys.length" class="empty">{{ t('keys.none') }}</div>
          <div v-for="k in keys" :key="k.path" class="key">
            <div class="key__head">
              <span class="key__name mono">{{ k.name }}</span>
              <span v-if="k.algorithm" class="key__badge">{{ shortAlgo(k.algorithm) }}</span>
              <span v-if="k.ppk" class="key__badge">PuTTY</span>
              <span v-if="k.encrypted" class="key__badge key__badge--lock" :title="t('keys.encrypted')"><LockIcon :size="10" /></span>
              <span class="key__comment">{{ k.comment }}</span>
            </div>
            <div v-if="k.fingerprint" class="key__fp mono">{{ k.fingerprint }}</div>
            <div v-else class="key__fp">{{ t('keys.noPublic') }}</div>
            <div class="key__actions">
              <button class="kbtn" :disabled="!k.publicKey" @click="copy(k)">
                <CopyIcon :size="12" /> {{ t('keys.copyPublic') }}
              </button>
              <button class="kbtn" :disabled="!k.publicKey || !targetTabId || installing" @click="install(k)">
                <UploadIcon :size="12" /> {{ t('keys.install') }}
              </button>
            </div>
          </div>

          <!-- Generate -->
          <section class="section">
            <h3 class="section__title">{{ t('keys.generate') }}</h3>
            <div class="grid">
              <label class="field">
                <span class="field__label">{{ t('keys.type') }}</span>
                <select v-model="gen.algorithm" class="field__input" @change="suggestName">
                  <option value="ed25519">Ed25519</option>
                  <option value="ecdsa">ECDSA P-256</option>
                  <option value="rsa">RSA 3072</option>
                </select>
              </label>
              <label class="field">
                <span class="field__label">{{ t('keys.fileName') }}</span>
                <input v-model.trim="gen.name" class="field__input mono" spellcheck="false" />
              </label>
              <label class="field">
                <span class="field__label">{{ t('keys.passphrase') }}</span>
                <input v-model="gen.passphrase" class="field__input" type="password" autocomplete="new-password" :placeholder="t('keys.passphraseHint')" />
              </label>
              <label class="field">
                <span class="field__label">{{ t('keys.comment') }}</span>
                <input v-model="gen.comment" class="field__input" spellcheck="false" />
              </label>
            </div>
            <p v-if="nameTaken" class="field__error">{{ t('keys.nameTaken') }}</p>
            <button class="btn btn--primary gen-btn" :disabled="!gen.name || nameTaken || generating" @click="generate">
              <PlusIcon :size="13" /> {{ generating ? t('keys.generating') : t('keys.create') }}
            </button>
          </section>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { useI18n } from 'vue-i18n'
import { KeyRoundIcon, XIcon, CopyIcon, UploadIcon, LockIcon, PlusIcon } from 'lucide-vue-next'
import { useBackdropClose } from '@/composables/useBackdropClose'
import { useUiStore } from '@/stores/ui'
import { useTabsStore } from '@/stores/tabs'
import { notify } from '@/utils/dialogs'
import { backendError } from '@/utils/backendError'

interface KeyInfo {
  path: string; name: string; algorithm: string; fingerprint: string
  comment: string; encrypted: boolean; publicKey: string; ppk: boolean
}

const { t } = useI18n()
const ui = useUiStore()
const tabs = useTabsStore()
const backdrop = useBackdropClose(close)
const hasTauri = '__TAURI_INTERNALS__' in window

const keys = ref<KeyInfo[]>([])
const loading = ref(true)
const installing = ref(false)
const generating = ref(false)

/** Open SSH/SFTP connections the key can be installed through (the active one first) */
const targets = computed(() => tabs.tabs
  .filter(tb => (tb.type === 'ssh' || tb.type === 'sftp') && tb.status === 'connected')
  .sort((a, b) => Number(b.isActive) - Number(a.isActive)))
const targetTabId = ref(targets.value[0]?.id ?? '')

const gen = ref({ algorithm: 'ed25519', name: 'id_ed25519', passphrase: '', comment: '' })
const nameTaken = computed(() => keys.value.some(k => k.name === gen.value.name))

function close() { ui.showKeys = false }

function shortAlgo(a: string) {
  return a.replace(/^ssh-/, '').replace(/^ecdsa-sha2-nistp/, 'ecdsa-').toUpperCase()
}

/** id_ed25519, or id_ed25519_2… when taken */
function suggestName() {
  const base = `id_${gen.value.algorithm}`
  let name = base
  for (let i = 2; keys.value.some(k => k.name === name); i++) name = `${base}_${i}`
  gen.value.name = name
}

async function load() {
  loading.value = true
  try {
    keys.value = hasTauri ? await invoke<KeyInfo[]>('ssh_keys_list') : []
  } finally {
    loading.value = false
  }
}

function copy(k: KeyInfo) {
  navigator.clipboard.writeText(k.publicKey)
    .then(() => ui.toast(t('keys.copied', { name: k.name }), 'success'))
    .catch(() => {})
}

async function install(k: KeyInfo) {
  const tab = tabs.tabs.find(tb => tb.id === targetTabId.value)
  if (!tab) return
  installing.value = true
  try {
    const added = await invoke<boolean>('ssh_install_key', { tabId: tab.id, publicKey: k.publicKey })
    ui.toast(t(added ? 'keys.installed' : 'keys.alreadyInstalled', { name: k.name, host: tab.host }), 'success')
  } catch (e) {
    notify(t('keys.installFailed', { error: backendError(e) }))
  } finally {
    installing.value = false
  }
}

async function generate() {
  generating.value = true
  try {
    const key = await invoke<KeyInfo>('ssh_keygen', { ...gen.value })
    await load()
    ui.toast(t('keys.created', { path: key.path }), 'success')
    gen.value.passphrase = ''
    suggestName()
  } catch (e) {
    notify(backendError(e))
  } finally {
    generating.value = false
  }
}

onMounted(async () => {
  await load()
  suggestName()
  // user@computer, like ssh-keygen's default comment
  const me = hasTauri ? await invoke<{ user: string; host: string }>('local_identity').catch(() => null) : null
  if (me && !gen.value.comment) gen.value.comment = `${me.user}@${me.host}`
})
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, .6);
  backdrop-filter: blur(3px);
  animation: fade-in var(--ease-normal);
}
.dialog {
  width: 600px;
  max-width: calc(100vw - 32px);
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 24px 80px rgba(0, 0, 0, .5);
}
.dialog__header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-subtle);
}
.dialog__header-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: var(--r-sm);
  background: var(--bg-active);
  color: var(--accent-blue);
}
.dialog__title { font-size: 15px; font-weight: 600; color: var(--text-primary); }
.dialog__subtitle { font-size: 12px; color: var(--text-muted); }
.dialog__close {
  margin-left: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--r-sm);
  color: var(--text-muted);
}
.dialog__close:hover { color: var(--text-primary); background: var(--bg-hover); }
.dialog__body { padding: 12px 20px 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }

.target { display: flex; align-items: center; gap: 10px; margin-bottom: 4px; }
.target__label { font-size: 12px; color: var(--text-secondary); white-space: nowrap; }
.target__select { flex: 1; min-width: 0; }

.empty { padding: 16px 0; text-align: center; font-size: 12px; color: var(--text-muted); }

.key {
  padding: 10px 12px;
  background: var(--bg-panel);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-sm);
}
.key__head { display: flex; align-items: center; gap: 6px; min-width: 0; }
.key__name { font-size: 13px; font-weight: 600; color: var(--text-primary); }
.key__badge {
  display: inline-flex;
  align-items: center;
  font-size: 9px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  background: var(--bg-active);
  color: var(--accent-blue);
  letter-spacing: .04em;
}
.key__badge--lock { color: var(--color-warning); background: #d2992222; }
.key__comment { margin-left: auto; font-size: 11px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.key__fp { margin-top: 4px; font-size: 11px; color: var(--text-muted); word-break: break-all; }
.key__actions { display: flex; gap: 6px; margin-top: 8px; }
.kbtn {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  font-size: 12px;
  color: var(--text-secondary);
}
.kbtn:hover:not(:disabled) { color: var(--text-primary); background: var(--bg-hover); }
.kbtn:disabled { opacity: .4; }

.section { margin-top: 8px; }
.section__title {
  margin-bottom: 10px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--text-muted);
}
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.field__label { font-size: 12px; font-weight: 500; color: var(--text-secondary); }
.field__input {
  height: 32px;
  padding: 0 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  font-size: 13px;
  color: var(--text-primary);
}
.field__input:focus { outline: none; border-color: var(--accent-blue); }
.field__error { margin-top: 6px; font-size: 11px; color: var(--color-danger); }
.btn {
  height: 32px;
  padding: 0 16px;
  border-radius: var(--r-sm);
  font-size: 13px;
  font-weight: 500;
}
.btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.btn--primary:hover:not(:disabled) { opacity: .85; }
.btn--primary:disabled { opacity: .5; }
.gen-btn { display: flex; align-items: center; gap: 6px; margin-top: 12px; margin-left: auto; }
.mono { font-family: var(--font-mono); }
</style>
