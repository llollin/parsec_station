<template>
  <div v-if="countdown.secondsLeft !== null" class="countdown">
    {{ t('terminal.reconnectingIn', { n: countdown.secondsLeft, attempt: countdown.attempt, max: settings.reconnectAttempts }) }}
    <button @click="$emit('cancel')">{{ t('common.cancel') }}</button>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useSettingsStore } from '@/stores/settings'

defineProps<{ countdown: { attempt: number; secondsLeft: number | null } }>()
defineEmits<{ cancel: [] }>()
const { t } = useI18n()
const { settings } = useSettingsStore()
</script>

<style scoped>
.countdown { color: var(--text-secondary); font-size: 13px; }
button { padding: 5px 10px; color: var(--accent-blue); }
button:hover { text-decoration: underline; }
</style>
