<template>
  <Teleport to="body">
    <div class="overlay" v-on="backdrop">
      <div class="card" role="dialog" aria-modal="true" aria-labelledby="whats-new-title">
        <div class="card__header">
          <img class="card__logo" :src="logoUrl" alt="" draggable="false" />
          <h2 id="whats-new-title" class="card__title">{{ t('whatsNew.title') }}</h2>
          <span class="card__version">v{{ APP_VERSION }}</span>
          <button class="card__close" :title="t('settings.closeEsc')" @click="close"><XIcon :size="14" /></button>
        </div>

        <ul class="card__list">
          <li v-for="item in changes" :key="item.title" class="card__item">
            <span class="card__item-title">{{ item.title }}</span>
            <span class="card__item-desc">{{ item.desc }}</span>
          </li>
        </ul>

        <div class="card__footer">
          <button class="btn btn--primary" @click="close">{{ t('whatsNew.continue') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { XIcon } from 'lucide-vue-next'
import { useBackdropClose } from '@/composables/useBackdropClose'
import { useUiStore } from '@/stores/ui'
import { WHATS_NEW, type ChangeItem } from '@/whatsNew'
import type { Locale } from '@/i18n'
import { APP_VERSION } from '@/appVersion'
import logoUrl from '@/assets/logo.png'

const { t, locale } = useI18n()
const ui = useUiStore()
const backdrop = useBackdropClose(close)

const changes = computed<ChangeItem[]>(() =>
  WHATS_NEW[APP_VERSION]?.[locale.value as Locale]
    ?? [{ title: t('whatsNew.fallbackTitle'), desc: t('whatsNew.fallbackText') }])

function close() {
  ui.showWhatsNew = false
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, .55);
  backdrop-filter: blur(3px);
  animation: fade-in var(--ease-normal);
}
.card {
  width: 440px;
  max-width: calc(100vw - 32px);
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 24px 80px rgba(0, 0, 0, .5);
}
.card__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border-subtle);
}
.card__logo { width: 20px; height: 20px; }
.card__title { font-size: 14px; font-weight: 600; color: var(--text-primary); }
.card__version {
  padding: 1px 7px;
  border-radius: 8px;
  background: var(--bg-active);
  font-size: 11px;
  color: var(--accent-blue);
}
.card__close {
  margin-left: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: var(--r-sm);
  color: var(--text-muted);
}
.card__close:hover { color: var(--text-primary); background: var(--bg-hover); }
.card__list { padding: 6px 16px; overflow-y: auto; list-style: none; }
.card__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 0;
}
.card__item + .card__item { border-top: 1px solid var(--border-subtle); }
.card__item-title { font-size: 13px; font-weight: 600; color: var(--text-primary); }
.card__item-desc { font-size: 12.5px; line-height: 1.5; color: var(--text-secondary); }
.card__footer {
  display: flex;
  justify-content: flex-end;
  padding: 12px 16px;
  border-top: 1px solid var(--border-subtle);
}
.btn {
  height: 30px;
  padding: 0 16px;
  border-radius: var(--r-sm);
  font-size: 13px;
  font-weight: 500;
}
.btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.btn--primary:hover { opacity: .85; }
</style>
