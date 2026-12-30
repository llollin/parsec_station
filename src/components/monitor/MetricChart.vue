<template>
  <section>
    <header>
      <strong>{{ title }}</strong>
      <span v-for="line in series" :key="line.field" :style="{ color: line.color }">
        {{ line.label }} {{ value(line.field) }}
      </span>
    </header>
    <svg viewBox="0 0 400 78" preserveAspectRatio="none" role="img" :aria-label="title"
         @pointermove="inspect" @pointerleave="hover = null">
      <path d="M0 5H400 M0 39H400 M0 73H400" class="grid" />
      <path v-for="line in series" :key="line.field" :d="path(line.field)" :stroke="line.color" />
      <path v-if="hover !== null" class="cursor" :d="'M' + x(index) + ' 0V78'" />
    </svg>
    <footer><span>{{ time(0) }}</span><span>{{ format(max) }} {{ unit }}</span><span>{{ time(index) }}</span></footer>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ServerStats } from '@/utils/serverStats'

type Field = 'cpuPct' | 'memoryPct' | 'rxMbps' | 'txMbps' | 'readMiB' | 'writeMiB'
const props = defineProps<{
  title: string
  unit: string
  history: ServerStats[]
  series: { field: Field; label?: string; color: string }[]
}>()
const { locale } = useI18n()
const hover = ref<number | null>(null)
const last = computed(() => props.history.length - 1)
const index = computed(() => hover.value === null ? last.value : Math.min(last.value, hover.value))
function sample(point: ServerStats, field: Field) {
  return field === 'memoryPct' ? point.memUsedGb / point.memTotalGb * 100 : point[field]
}
const max = computed(() => props.unit === '%' ? 100 : Math.max(.01, ...props.history.flatMap(p =>
  props.series.map(s => sample(p, s.field) ?? 0))))
function format(n: number) {
  return n.toLocaleString(locale.value, { maximumFractionDigits: props.unit === '%' ? 1 : 2 })
}
function value(field: Field) {
  const n = sample(props.history[index.value], field)
  return n === null ? '—' : format(n) + ' ' + props.unit
}
function time(i: number) {
  return new Date(props.history[i].at).toLocaleTimeString(locale.value, { hour12: false })
}
function x(i: number) {
  const start = props.history[0].at
  return 400 * (props.history[i].at - start) / Math.max(1, props.history[last.value].at - start)
}
function path(field: Field) {
  let d = '', move = true
  props.history.forEach((point, i) => {
    const n = sample(point, field)
    if (n === null) { move = true; return }
    const y = 73 - 68 * n / max.value
    d += (move ? 'M' : 'L') + x(i) + ' ' + y + (move ? 'h0.01' : '')
    move = false
  })
  return d
}
function inspect(e: PointerEvent) {
  const rect = (e.currentTarget as SVGElement).getBoundingClientRect()
  const target = 400 * (e.clientX - rect.left) / rect.width
  let nearest = 0
  for (let i = 1; i <= last.value; ++i) {
    if (Math.abs(x(i) - target) < Math.abs(x(nearest) - target)) nearest = i
  }
  hover.value = nearest
}
</script>

<style scoped>
section { padding: 12px 14px; border: 1px solid var(--border-default); border-radius: var(--r-md); background: var(--bg-panel); }
header, footer { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; font-variant-numeric: tabular-nums; }
strong { margin-right: auto; }
header span { font-size: 12px; font-weight: 600; }
svg { width: 100%; height: 82px; margin: 6px 0; display: block; cursor: crosshair; }
path { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.grid, .cursor { stroke: var(--border-default); stroke-width: 1; }
.cursor { stroke: var(--text-muted); stroke-dasharray: 3; }
footer { color: var(--text-muted); font-size: 10px; justify-content: space-between; }
</style>
