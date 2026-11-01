<template>
  <Teleport to="body">
    <div class="overlay" v-on="backdrop">
      <div
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        @keydown.ctrl.f.prevent="focusSearch"
      >
        <div class="dialog__header">
          <div class="dialog__header-icon"><CircleHelpIcon :size="18" /></div>
          <h2 id="help-title" class="dialog__title">{{ t('help.title') }}</h2>
          <button class="dialog__close" :title="t('settings.closeEsc')" @click="close"><XIcon :size="16" /></button>
        </div>

        <div class="help">
          <nav class="help__nav">
            <div class="help__search">
              <input
                ref="searchInput"
                v-model="query"
                class="help__search-input"
                :placeholder="t('help.search')"
                spellcheck="false"
                @keydown.enter.exact.prevent="stepMatch(1)"
                @keydown.shift.enter.prevent="stepMatch(-1)"
                @keydown.esc="onSearchEscape"
              />
              <div v-if="searching" class="help__search-stat">
                <template v-if="matchCount">{{ t('help.matches', { i: matchIndex + 1, n: matchCount }) }}</template>
                <template v-else>{{ t('help.noMatches') }}</template>
              </div>
            </div>

            <button
              v-for="p in nav"
              :key="p.id"
              class="help__nav-item"
              :class="{ 'help__nav-item--on': activePage === p.id && (!searching || hits[p.id]), 'help__nav-item--dim': searching && !hits[p.id] }"
              @click="pickPage(p.id)"
            >
              <component :is="ICONS[p.id]" :size="14" />
              <span class="help__nav-label">{{ p.title }}</span>
              <span v-if="searching && hits[p.id]" class="help__nav-hits">{{ hits[p.id] }}</span>
            </button>
          </nav>

          <div ref="contentEl" class="help__content" :class="{ 'help__content--search': searching }">
            <p v-if="searching && !matchCount" class="help__empty">{{ t('help.nothingFor', { query: query.trim() }) }}</p>

            <div v-for="p in pages" v-show="shown(p.id)" :key="p.id" class="help__page" :data-page="p.id">
              <h2 class="help__title">{{ p.title }}</h2>
              <div v-for="(b, i) in p.blocks" :key="i" class="help__section">
                <h3 v-if="b.title" class="help__sub">{{ b.title }}</h3>
                <div class="help__text" v-html="b.html" />
              </div>
            </div>

            <div v-show="shown('shortcuts')" class="help__page" data-page="shortcuts">
              <h2 class="help__title">{{ t('help.shortcuts') }}</h2>
              <div class="help__section">
                <table class="help__text">
                  <tr v-for="h in HOTKEYS" :key="h.labelKey">
                    <td class="help__keys"><kbd v-for="k in h.keys" :key="k">{{ k }}</kbd></td>
                    <td>{{ t(h.labelKey) }}</td>
                  </tr>
                </table>
                <p class="help__note">{{ t('welcome.shortcutsHint') }}</p>
              </div>
            </div>

            <div v-show="shown('about')" class="help__page" data-page="about">
              <h2 class="help__title">{{ t('help.about') }}</h2>
              <div class="help__section about">
                <img class="about__logo" :src="logoUrl" alt="" draggable="false" />
                <div>
                  <div class="about__name">Parsec <span class="about__version">{{ t('help.version', { version: APP_VERSION }) }}</span></div>
                  <p class="help__text">{{ t('help.description') }}</p>
                </div>
              </div>
              <div class="help__section">
                <div class="about__actions">
                  <button class="btn" :disabled="updater.status === 'checking'" @click="updater.checkNow(true)">
                    <RefreshCwIcon :size="13" :class="{ spin: updater.status === 'checking' }" />
                    {{ t('help.checkUpdates') }}
                  </button>
                  <button class="btn" @click="openWhatsNew">
                    <SparklesIcon :size="13" />
                    {{ t('help.whatsNew') }}
                  </button>
                  <span class="about__status">{{ updateStatus }}</span>
                </div>
              </div>
              <div class="help__section">
                <div class="about__links">
                  <a href="#" @click.prevent="openLink(SITE)"><GlobeIcon :size="13" /> {{ t('help.site') }}: llollin.ru</a>
                  <a href="#" @click.prevent="openLink(`mailto:${EMAIL}`)"><MailIcon :size="13" /> {{ t('help.writeUs') }}: {{ EMAIL }}</a>
                </div>
              </div>
              <div class="help__section">
                <h3 class="help__sub">{{ t('help.builtWith') }}</h3>
                <div class="about__pills">
                  <span v-for="x in STACK" :key="x" class="about__pill">{{ x }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  CircleHelpIcon, XIcon, RocketIcon, LayoutPanelLeftIcon, ServerIcon, SquareTerminalIcon, FolderOpenIcon,
  MonitorIcon, ShieldCheckIcon, PaletteIcon, KeyboardIcon, InfoIcon, RefreshCwIcon, SparklesIcon, GlobeIcon, MailIcon,
} from 'lucide-vue-next'
import { useBackdropClose } from '@/composables/useBackdropClose'
import { HOTKEYS } from '@/composables/useHotkeys'
import { useUiStore } from '@/stores/ui'
import { useUpdaterStore } from '@/stores/updater'
import { helpPages, type HelpPageId } from '@/help'
import type { Locale } from '@/i18n'
import { APP_VERSION } from '@/appVersion'
import logoUrl from '@/assets/logo.png'

const SITE = 'https://llollin.ru'
const EMAIL = 'support@llollin.ru'
const STACK = ['Tauri', 'Rust', 'Vue 3', 'xterm.js', 'russh', 'IronRDP']

const ICONS: Record<HelpPageId, Component> = {
  start: RocketIcon,
  interface: LayoutPanelLeftIcon,
  sessions: ServerIcon,
  terminal: SquareTerminalIcon,
  files: FolderOpenIcon,
  desktop: MonitorIcon,
  security: ShieldCheckIcon,
  appearance: PaletteIcon,
  shortcuts: KeyboardIcon,
  about: InfoIcon,
}

const { t, locale } = useI18n()
const ui = useUiStore()
const updater = useUpdaterStore()
const backdrop = useBackdropClose(close)

const pages = computed(() => helpPages(locale.value as Locale))
const nav = computed<{ id: HelpPageId; title: string }[]>(() => [
  ...pages.value.map(p => ({ id: p.id, title: p.title })),
  { id: 'shortcuts', title: t('help.shortcuts') },
  { id: 'about', title: t('help.about') },
])

const activePage = ref<HelpPageId>(ui.helpPage)

const updateStatus = computed(() => {
  switch (updater.status) {
    case 'checking': return t('help.checking')
    case 'upToDate': return t('help.upToDate')
    case 'available': return t('help.available', { version: updater.version })
    case 'downloading': return updater.progress === null
      ? t('updates.downloadingUnknown')
      : t('updates.downloading', { n: updater.progress })
    case 'ready': return t('updates.readyTitle', { version: updater.version })
    default: return ''
  }
})

function close() {
  ui.showHelp = false
}

async function openLink(url: string) {
  if (!('__TAURI_INTERNALS__' in window)) { window.open(url, '_blank'); return }
  const { open } = await import('@tauri-apps/plugin-shell')
  await open(url).catch(console.warn)
}

function openWhatsNew() {
  close()
  ui.showWhatsNew = true
}

// ── Search ──────────────────────────────────────────────────────────────────
//
// The help text is rendered HTML, so the search runs over the DOM: while
// searching, every page is shown and sections without matches are hidden.
// Matches are painted with the CSS Custom Highlight API — it doesn't touch
// the nodes Vue owns and is removed in one call.
const HL = 'help-search'
const HL_CURRENT = 'help-search-current'

const query = ref('')
const searchInput = ref<HTMLInputElement>()
const contentEl = ref<HTMLElement>()
const hits = ref<Partial<Record<HelpPageId, number>>>({})
const matchCount = ref(0)
const matchIndex = ref(0)
let ranges: Range[] = []

// Ё and Е are one letter for the search; replacing keeps the string length,
// so positions in the normalized text match the original
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
const needle = computed(() => norm(query.value.trim()))
const searching = computed(() => needle.value.length >= 2)

const shown = (id: HelpPageId) => searching.value || activePage.value === id

const highlights = () => (globalThis.CSS as { highlights?: Map<string, unknown> } | undefined)?.highlights

function clearHighlight() {
  highlights()?.delete(HL)
  highlights()?.delete(HL_CURRENT)
  ranges = []
}

function runSearch() {
  const root = contentEl.value
  clearHighlight()
  if (!root) return

  const q = needle.value
  const counts: Partial<Record<HelpPageId, number>> = {}
  root.querySelectorAll<HTMLElement>('.help__page').forEach((page) => {
    let pageHits = 0
    page.querySelectorAll<HTMLElement>('.help__section').forEach((sec) => {
      const n = q ? findIn(sec, q) : 0
      sec.classList.toggle('help--miss', !!q && n === 0)
      pageHits += n
    })
    page.classList.toggle('help--miss', !!q && pageHits === 0)
    counts[page.dataset.page as HelpPageId] = pageHits
  })

  hits.value = counts
  matchCount.value = ranges.length
  matchIndex.value = 0
  if (q && ranges.length) {
    highlights()?.set(HL, new Highlight(...ranges))
    revealMatch()
  }
}

/**
 * Collects matches in the text nodes of a block. A match split by markup (half
 * a word in <strong>) is not found — a fair price for not merging nodes.
 */
function findIn(el: HTMLElement, q: string): number {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let n = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = norm(node.nodeValue ?? '')
    for (let at = text.indexOf(q); at !== -1; at = text.indexOf(q, at + q.length)) {
      const r = document.createRange()
      r.setStart(node, at)
      r.setEnd(node, at + q.length)
      ranges.push(r)
      n++
    }
  }
  return n
}

const pageOf = (r: Range) =>
  r.startContainer.parentElement?.closest<HTMLElement>('.help__page')?.dataset.page as HelpPageId | undefined

function revealMatch() {
  const r = ranges[matchIndex.value]
  const box = contentEl.value
  if (!r || !box) return
  // Remember the page of the current match: clearing the search stays there
  const page = pageOf(r)
  if (page) activePage.value = page
  highlights()?.set(HL_CURRENT, new Highlight(r))
  const at = r.getBoundingClientRect()
  const view = box.getBoundingClientRect()
  if (at.top < view.top + 40 || at.bottom > view.bottom - 40) {
    box.scrollTop += at.top - view.top - view.height / 3
  }
}

function stepMatch(dir: number) {
  if (!ranges.length) return
  matchIndex.value = (matchIndex.value + dir + ranges.length) % ranges.length
  revealMatch()
}

function pickPage(id: HelpPageId) {
  if (!searching.value) {
    activePage.value = id
    if (contentEl.value) contentEl.value.scrollTop = 0
    return
  }
  // While searching, a page in the list jumps to its first match
  const i = ranges.findIndex(r => pageOf(r) === id)
  if (i !== -1) { matchIndex.value = i; revealMatch() }
}

function onSearchEscape(e: KeyboardEvent) {
  // The first Escape clears the field, the second closes the help
  if (query.value) {
    e.stopPropagation()
    query.value = ''
  }
}

function focusSearch() {
  searchInput.value?.focus()
  searchInput.value?.select()
}

watch(needle, async () => {
  await nextTick()
  runSearch()
  if (!searching.value) {
    contentEl.value?.querySelectorAll('.help--miss').forEach(el => el.classList.remove('help--miss'))
    if (contentEl.value) contentEl.value.scrollTop = 0
  }
})

// The language may change while the help is open — search the new text
watch(locale, async () => {
  if (!searching.value) return
  await nextTick()
  runSearch()
})

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && !e.defaultPrevented) close()
}
onMounted(() => {
  searchInput.value?.focus()
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  clearHighlight()
  window.removeEventListener('keydown', onKey)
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
  width: 900px;
  max-width: calc(100vw - 32px);
  height: 82vh;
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
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-subtle);
}
.dialog__header-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: var(--r-sm);
  background: var(--bg-active);
  color: var(--accent-blue);
}
.dialog__title { font-size: 15px; font-weight: 600; color: var(--text-primary); }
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

.help { flex: 1; display: flex; min-height: 0; }

.help__nav {
  width: 220px;
  flex-shrink: 0;
  padding: 10px 8px;
  overflow-y: auto;
  border-right: 1px solid var(--border-subtle);
  background: var(--bg-app);
}
.help__search { padding: 0 2px 8px; margin-bottom: 6px; border-bottom: 1px solid var(--border-subtle); }
.help__search-input {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  font-size: 12px;
  color: var(--text-primary);
}
.help__search-input:focus { outline: none; border-color: var(--accent-blue); }
.help__search-stat { margin-top: 5px; font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; }

.help__nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border-radius: var(--r-sm);
  font-size: 12.5px;
  color: var(--text-secondary);
  text-align: left;
}
.help__nav-item:hover { background: var(--bg-hover); color: var(--text-primary); }
.help__nav-item--on { background: var(--bg-active); color: var(--text-primary); }
.help__nav-item--on svg { color: var(--accent-blue); }
.help__nav-item--dim { opacity: .45; }
.help__nav-label { flex: 1; min-width: 0; }
.help__nav-hits {
  padding: 0 6px;
  border-radius: 8px;
  background: var(--bg-elevated);
  font-size: 10px;
  color: var(--text-secondary);
}

.help__content { flex: 1; min-width: 0; padding: 18px 28px 28px; overflow-y: auto; }
.help__empty { padding: 32px 0; text-align: center; font-size: 13px; color: var(--text-muted); }
.help__content--search .help__page + .help__page:not(.help--miss) { margin-top: 28px; }
.help--miss { display: none !important; }

.help__title { margin-bottom: 14px; font-size: 18px; font-weight: 600; color: var(--text-primary); }
.help__section + .help__section { margin-top: 18px; }
.help__sub { margin-bottom: 6px; font-size: 13px; font-weight: 600; color: var(--text-primary); }
.help__note { margin-top: 10px; font-size: 12px; color: var(--text-muted); }

.help__text { font-size: 13px; line-height: 1.6; color: var(--text-secondary); }
.help__text :deep(p + p),
.help__text :deep(p + ul),
.help__text :deep(ul + p) { margin-top: 6px; }
.help__text :deep(ul) { padding-left: 18px; list-style: disc; }
.help__text :deep(li + li) { margin-top: 3px; }
.help__text :deep(strong) { color: var(--text-primary); font-weight: 600; }
.help__text :deep(code) {
  padding: 1px 5px;
  border-radius: var(--r-xs);
  background: var(--bg-elevated);
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-primary);
}
.help__text :deep(table),
table.help__text { border-collapse: collapse; width: 100%; }
.help__text :deep(td),
table.help__text td { padding: 5px 10px 5px 0; vertical-align: top; border-bottom: 1px solid var(--border-subtle); }
.help__text :deep(td:first-child) { white-space: nowrap; }
.help__text :deep(kbd),
.help__keys kbd {
  display: inline-block;
  padding: 0 5px;
  margin-right: 3px;
  border: 1px solid var(--border-default);
  border-bottom-width: 2px;
  border-radius: var(--r-xs);
  background: var(--bg-elevated);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  color: var(--text-primary);
}
.help__keys { width: 1%; }

.about { display: flex; align-items: flex-start; gap: 16px; }
.about__logo { width: 56px; height: 56px; flex-shrink: 0; }
.about__name { margin-bottom: 4px; font-size: 16px; font-weight: 600; color: var(--text-primary); }
.about__version { margin-left: 6px; font-size: 12px; font-weight: 400; color: var(--text-muted); }
.about__actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.about__status { font-size: 12px; color: var(--text-muted); }
.about__links { display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.about__links a { display: inline-flex; align-items: center; gap: 6px; color: var(--text-link); text-decoration: none; }
.about__links a:hover { text-decoration: underline; }
.about__pills { display: flex; flex-wrap: wrap; gap: 6px; }
.about__pill {
  padding: 2px 9px;
  border: 1px solid var(--border-default);
  border-radius: 10px;
  font-size: 11px;
  color: var(--text-secondary);
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  font-size: 12px;
  color: var(--text-secondary);
}
.btn:hover { color: var(--text-primary); background: var(--bg-hover); }
.btn:disabled { opacity: .6; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
</style>

<style>
::highlight(help-search) { background-color: color-mix(in srgb, var(--color-warning) 35%, transparent); color: inherit; }
::highlight(help-search-current) { background-color: color-mix(in srgb, var(--color-warning) 85%, transparent); color: #000; }
</style>
