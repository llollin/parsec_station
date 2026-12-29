<script lang="ts">
import { Server, Database, Cloud, Globe, House, Shield, Terminal, Network, HardDrive, Box, Laptop, Star } from 'lucide-vue-next'
export const icons = { Server, Database, Cloud, Globe, House, Shield, Terminal, Network, HardDrive, Box, Laptop, Star }
</script>

<script setup lang="ts">
defineProps<{ value: string }>()
</script>

<template>
  <component v-if="Object.prototype.hasOwnProperty.call(icons, value)" :is="icons[value as keyof typeof icons]" class="symbol" :size="15" />
  <img v-else-if="/^data:image\/(png|jpeg|webp);base64,/.test(value)" class="symbol" :src="value" alt="" draggable="false" />
</template>

<style scoped>
.symbol { flex: none; width: 15px; height: 15px; object-fit: contain; color: var(--accent-blue); }
</style>
