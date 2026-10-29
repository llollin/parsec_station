<template>
  <div class="unsupported">
    <MonitorOffIcon :size="36" class="unsupported__icon" />
    <h3 class="unsupported__title">{{ t('unsupported.title', { type: SESSION_LABELS[tab.type] }) }}</h3>
    <i18n-t keypath="unsupported.text" tag="p" class="unsupported__text" scope="global">
      <template #address><span class="mono">{{ tab.host }}:{{ tab.port }}</span></template>
      <template #type>{{ SESSION_LABELS[tab.type] }}</template>
    </i18n-t>
    <button class="unsupported__btn" @click="tabs.close(tab.id)">{{ t('common.closeTab') }}</button>
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { MonitorOffIcon } from 'lucide-vue-next'
import type { Tab } from '@/types'
import { SESSION_LABELS } from '@/types'
import { useTabsStore } from '@/stores/tabs'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ tab: Tab }>()
const tabs = useTabsStore()
const { t } = useI18n()

// Nothing is connecting — don't leave the tab spinning
onMounted(() => tabs.setStatus(props.tab.id, 'idle'))
</script>

<style scoped>
.unsupported {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
  background: var(--bg-terminal);
  color: var(--text-secondary);
}
.unsupported__icon { color: var(--text-muted); }
.unsupported__title { font-size: 15px; font-weight: 600; color: var(--text-primary); }
.unsupported__text { max-width: 420px; font-size: 12px; line-height: 1.6; }
.unsupported__btn {
  height: 30px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  transition: background var(--ease-fast);
}
.unsupported__btn:hover { background: var(--bg-hover); }
.mono { font-family: var(--font-mono); }
</style>
