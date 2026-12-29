<template>
  <div
    class="session-item"
    :data-move="session.id"
    :data-parent="parentId"
    :aria-selected="selected.has(session.id)"
    :style="{ borderLeft: session.color ? '3px solid ' + session.color : undefined }"
    :class="[`session-item--${session.status}`]"
    @dblclick="tabs.open(session)"
    @contextmenu.prevent="openMenu"
  >
    <span class="session-item__dot" :class="`dot--${session.status}`" />

    <TreeIcon v-if="session.icon" :value="session.icon" />
    <div class="session-item__info">
      <span class="session-item__name truncate">{{ session.name }}</span>
      <span class="session-item__meta truncate mono">
        {{ session.username ? session.username + '@' : '' }}{{ session.host }}:{{ session.port }}
      </span>
    </div>

    <span v-if="auth" class="auth" :title="auth" :aria-label="auth">
      <KeyRoundIcon v-if="usesKey" :size="12" />
      <LockIcon v-else :size="12" />
    </span>
    <span class="session-item__type" :class="`type--${session.type}`">
      {{ SESSION_LABELS[session.type] }}
    </span>

    <div class="session-item__actions">
      <button class="session-item__action-btn" :title="t('common.connect')" @click.stop="tabs.open(session)">
        <PlayIcon :size="12" />
      </button>
      <button
        v-if="altMode"
        class="session-item__action-btn"
        :title="altMode === 'sftp' ? t('mode.openSftp') : t('mode.openSsh')"
        @click.stop="tabs.open(session, altMode)"
      >
        <FolderOpenIcon v-if="altMode === 'sftp'" :size="12" />
        <SquareTerminalIcon v-else :size="12" />
      </button>
      <button
        class="session-item__action-btn"
        :title="session.isFavorite ? t('sessionItem.removeFavorite') : t('sessionItem.addFavorite')"
        @click.stop="sessionsStore.toggleFavorite(session.id)"
      >
        <StarIcon :size="12" :fill="session.isFavorite ? 'currentColor' : 'none'" :class="{ 'star--active': session.isFavorite }" />
      </button>
      <button class="session-item__action-btn" :title="t('sessionItem.moreActions')" @click.stop="openMenuFromButton($event)">
        <MoreHorizontalIcon :size="12" />
      </button>
    </div>
  </div>

  <!-- Context menu via Teleport -->
  <Teleport to="body">
    <div v-if="showMenu" class="ctx-backdrop" @mousedown.self="closeMenu" />
    <div
      v-if="showMenu"
      ref="menuEl"
      class="ctx-menu"
      :style="menuStyle"
      @keydown.esc="closeMenu"
    >
      <template v-if="altMode">
        <button class="ctx-item" @click="onConnect('ssh')">
          <SquareTerminalIcon :size="13" class="ctx-item__icon" :class="{ 'ctx-item__icon--green': session.type === 'ssh' }" />
          {{ t('mode.terminal') }}
        </button>
        <button class="ctx-item" @click="onConnect('sftp')">
          <FolderOpenIcon :size="13" class="ctx-item__icon" :class="{ 'ctx-item__icon--green': session.type === 'sftp' }" />
          {{ t('mode.fileManager') }}
        </button>
      </template>
      <button v-else class="ctx-item" @click="onConnect()">
        <PlayIcon :size="13" class="ctx-item__icon ctx-item__icon--green" />
        {{ t('common.connect') }}
      </button>

      <div class="ctx-divider" />

      <button class="ctx-item" @click="onEdit">
        <PencilIcon :size="13" class="ctx-item__icon" />
        {{ t('common.edit') }}
      </button>

      <ColorPicker :model-value="session.color" @update:model-value="color => sessionsStore.updateSession(session.id, { color })" />
      <button class="ctx-item" @click="onDuplicate">
        <CopyIcon :size="13" class="ctx-item__icon" />
        {{ t('sessionItem.duplicate') }}
      </button>

      <button class="ctx-item" @click="onToggleFavorite">
        <StarIcon
          :size="13"
          class="ctx-item__icon"
          :class="{ 'ctx-item__icon--yellow': session.isFavorite }"
          :fill="session.isFavorite ? 'currentColor' : 'none'"
        />
        {{ session.isFavorite ? t('sessionItem.removeFavorite') : t('sessionItem.addFavorite') }}
      </button>

      <div class="ctx-divider" />

      <template v-if="!confirmingDelete">
        <button class="ctx-item ctx-item--danger" @click="confirmingDelete = true">
          <Trash2Icon :size="13" class="ctx-item__icon" />
          {{ t('common.delete') }}
        </button>
      </template>
      <template v-else>
        <div class="ctx-confirm">
          <span class="ctx-confirm__label">{{ t('sessionItem.confirmDelete', { name: session.name }) }}</span>
          <div class="ctx-confirm__actions">
            <button class="ctx-confirm__btn ctx-confirm__btn--cancel" @click="confirmingDelete = false">{{ t('sessionItem.no') }}</button>
            <button class="ctx-confirm__btn ctx-confirm__btn--ok" @click="onDelete">{{ t('sessionItem.yesDelete') }}</button>
          </div>
        </div>
      </template>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { inject, ref, computed, nextTick, onMounted, onUnmounted } from 'vue'
import {
  KeyRoundIcon, LockIcon, PlayIcon, StarIcon, MoreHorizontalIcon, PencilIcon, Trash2Icon, CopyIcon, FolderOpenIcon, SquareTerminalIcon,
} from 'lucide-vue-next'
import ColorPicker from './ColorPicker.vue'
import TreeIcon from './TreeIcon.vue'
import type { Session, SessionType } from '@/types'
import { SESSION_LABELS } from '@/types'
import { useTabsStore, alternateMode } from '@/stores/tabs'
import { useSessionsStore } from '@/stores/sessions'
import { useUiStore } from '@/stores/ui'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ session: Session; parentId?: string }>()
const selected = inject('sessionSelection', ref(new Set<string>()))

const tabs = useTabsStore()
const sessionsStore = useSessionsStore()
const ui = useUiStore()
const { t } = useI18n()

const usesKey = computed(() => ['ssh', 'sftp'].includes(props.session.type) && props.session.authMode === 'key')
const auth = computed(() => {
  const s = props.session
  if (['serial', 'local', 'telnet'].includes(s.type) || (s.type === 'ftp' && s.username === 'anonymous')) return ''
  return usesKey.value ? t('sessionDialog.privateKey') : t('common.password')
})

const showMenu = ref(false)
const confirmingDelete = ref(false)
const menuEl = ref<HTMLElement | null>(null)
const menuPos = ref({ x: 0, y: 0 })

const MENU_W = 200
const MENU_H = 282

/** SSH sessions also open as a file manager and SFTP ones as a terminal */
const altMode = computed(() => alternateMode(props.session.type))

const menuStyle = computed(() => {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const x = menuPos.value.x + MENU_W > vw ? vw - MENU_W - 8 : menuPos.value.x
  const y = menuPos.value.y + MENU_H > vh ? vh - MENU_H - 8 : menuPos.value.y
  return { left: `${x}px`, top: `${y}px` }
})

function openMenu(e: MouseEvent) {
  menuPos.value = { x: e.clientX, y: e.clientY }
  confirmingDelete.value = false
  showMenu.value = true
  nextTick(() => menuEl.value?.focus())
}

function openMenuFromButton(e: MouseEvent) {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  menuPos.value = { x: rect.left, y: rect.bottom + 4 }
  confirmingDelete.value = false
  showMenu.value = true
  nextTick(() => menuEl.value?.focus())
}

function closeMenu() {
  showMenu.value = false
  confirmingDelete.value = false
}

function onConnect(as?: SessionType) {
  closeMenu()
  tabs.open(props.session, as)
}

function onEdit() {
  closeMenu()
  ui.openEditSession(props.session.id)
}

function onDuplicate() {
  closeMenu()
  const copy = sessionsStore.duplicateSession(props.session.id)
  // A copy usually differs in host or name — open it for editing right away
  if (copy) ui.openEditSession(copy.id)
}

function onToggleFavorite() {
  sessionsStore.toggleFavorite(props.session.id)
  closeMenu()
}

function onDelete() {
  sessionsStore.removeSession(props.session.id)
  closeMenu()
}

function onDocClick(e: MouseEvent) {
  if (showMenu.value && menuEl.value && !menuEl.value.contains(e.target as Node)) {
    closeMenu()
  }
}

onMounted(() => document.addEventListener('mousedown', onDocClick))
onUnmounted(() => document.removeEventListener('mousedown', onDocClick))
</script>

<style scoped>
.session-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px 5px calc(20px + var(--depth, 0) * 14px);
  border-radius: var(--r-xs);
  cursor: pointer;
  transition: background var(--ease-fast);
  position: relative;
}
.session-item[aria-selected=true] { background: var(--bg-active); outline: 1px solid var(--accent-blue-dim); }
.session-item:hover { background: var(--bg-hover); }
.session-item:hover .session-item__actions, .session-item__actions:focus-within { opacity: 1; pointer-events: auto; }
.session-item:hover .session-item__type { opacity: 0; }

/* Status dot */
.session-item__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot--connected   { background: var(--status-connected); box-shadow: 0 0 5px var(--status-connected); }
.dot--connecting  { background: var(--status-connecting); animation: pulse-dot 1.4s infinite; }
.dot--idle        { background: var(--status-idle); }
.dot--error       { background: var(--status-error); }

/* Info */
.session-item__info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.session-item__name {
  font-size: 13px;
  color: var(--text-primary);
  font-weight: 450;
}

.session-item__meta {
  font-size: 10px;
  color: var(--text-muted);
  letter-spacing: .01em;
}

.auth { display: flex; color: var(--text-muted); }
.session-item:hover .auth { opacity: 0; }
.session-item:hover .session-item__actions { background: var(--bg-hover); }
/* Type badge */
.session-item__type {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  letter-spacing: .04em;
  transition: opacity var(--ease-fast);
  flex-shrink: 0;
}
.type--ssh    { background: var(--type-ssh-bg);  color: var(--type-ssh-text); }
.type--rdp    { background: var(--type-rdp-bg);  color: var(--type-rdp-text); }
.type--vnc    { background: var(--type-vnc-bg);  color: var(--type-vnc-text); }
.type--sftp   { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.type--telnet { background: var(--type-tel-bg);  color: var(--type-tel-text); }
.type--serial { background: var(--type-ser-bg);  color: var(--type-ser-text); }
.type--local  { background: var(--type-local-bg); color: var(--type-local-text); }

/* Actions (revealed on hover) */
.session-item__actions {
  position: absolute;
  pointer-events: none;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity var(--ease-fast);
}

.session-item__action-btn {
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-secondary);
  transition: background var(--ease-fast), color var(--ease-fast);
}
.session-item__action-btn:hover { background: var(--bg-elevated); color: var(--text-primary); }

.star--active { color: var(--color-warning); }

/* ── Context menu ─────────────────────────────────────────────────────── */
.ctx-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1998;
}

.ctx-menu {
  position: fixed;
  z-index: 1999;
  min-width: 192px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-md);
  box-shadow: 0 8px 32px rgba(0,0,0,.45);
  padding: 4px;
  outline: none;
  animation: fade-in 80ms ease;
}

.ctx-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 6px 10px;
  border-radius: var(--r-xs);
  font-size: 13px;
  color: var(--text-primary);
  text-align: left;
  transition: background var(--ease-fast);
}
.ctx-item:hover { background: var(--bg-hover); }
.ctx-item--danger { color: var(--color-danger); }
.ctx-item--danger:hover { background: rgba(var(--color-danger-rgb, 239,68,68), .12); }

.ctx-item__icon { color: var(--text-muted); flex-shrink: 0; }
.ctx-item__icon--green  { color: var(--status-connected); }
.ctx-item__icon--yellow { color: var(--color-warning); }

.ctx-divider {
  height: 1px;
  background: var(--border-subtle);
  margin: 3px 6px;
}

/* Delete confirmation inline */
.ctx-confirm {
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ctx-confirm__label {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.4;
}

.ctx-confirm__actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}

.ctx-confirm__btn {
  height: 26px;
  padding: 0 12px;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: all var(--ease-fast);
}
.ctx-confirm__btn--cancel {
  color: var(--text-secondary);
  background: var(--bg-hover);
}
.ctx-confirm__btn--cancel:hover { color: var(--text-primary); }
.ctx-confirm__btn--ok {
  color: #fff;
  background: var(--color-danger);
}
.ctx-confirm__btn--ok:hover { opacity: .85; }
</style>
