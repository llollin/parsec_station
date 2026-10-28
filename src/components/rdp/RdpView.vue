<template>
  <RdpExternal v-if="tab.rdpOptions?.externalClient" :tab="tab" />
  <RdpEmbedded v-else :tab="tab" />
</template>

<script setup lang="ts">
import type { Tab } from '@/types'
import RdpEmbedded from './RdpEmbedded.vue'
import RdpExternal from './RdpExternal.vue'

defineProps<{ tab: Tab }>()
</script>
