<template>
  <div
    class="session-item"
    :class="[`session-item--${session.status}`]"
    @dblclick="tabs.open(session)"
    @contextmenu.prevent="showMenu = true"
  >
    <span class="session-item__dot" :class="`dot--${session.status}`" />

    <div class="session-item__info">
      <span class="session-item__name truncate">{{ session.name }}</span>
      <span class="session-item__meta truncate mono">
        {{ session.username ? session.username + '@' : '' }}{{ session.host }}:{{ session.port }}
      </span>
    </div>

    <span class="session-item__type" :class="`type--${session.type}`">
      {{ SESSION_LABELS[session.type] }}
    </span>

    <div class="session-item__actions">
      <button class="session-item__action-btn" title="Connect" @click.stop="tabs.open(session)">
        <PlayIcon :size="12" />
      </button>
      <button class="session-item__action-btn" title="Toggle favorite" @click.stop="sessionsStore.toggleFavorite(session.id)">
        <StarIcon :size="12" :fill="session.isFavorite ? 'currentColor' : 'none'" />
      </button>
      <button class="session-item__action-btn session-item__action-btn--more" title="More">
        <MoreHorizontalIcon :size="12" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { PlayIcon, StarIcon, MoreHorizontalIcon } from 'lucide-vue-next'
import type { Session } from '@/types'
import { SESSION_LABELS } from '@/types'
import { useTabsStore } from '@/stores/tabs'
import { useSessionsStore } from '@/stores/sessions'

defineProps<{ session: Session }>()

const tabs = useTabsStore()
const sessionsStore = useSessionsStore()
const showMenu = ref(false)
</script>

<style scoped>
.session-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px 5px 20px;
  border-radius: var(--r-xs);
  cursor: pointer;
  transition: background var(--ease-fast);
  position: relative;
}
.session-item:hover { background: var(--bg-hover); }
.session-item:hover .session-item__actions { opacity: 1; }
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

/* Actions (revealed on hover) */
.session-item__actions {
  position: absolute;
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
</style>
