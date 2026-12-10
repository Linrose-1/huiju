<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { legalBlocks, renderLegalBlocks } from './legal-rich-text'

const props = defineProps<{ body: string }>()
const host = ref<globalThis.HTMLElement>()
watchEffect(() => { if (host.value) renderLegalBlocks(host.value, legalBlocks(props.body)) })
</script>

<template>
  <div
    ref="host"
    class="legal-document-body"
  />
</template>

<style>
.legal-document-body{color:#1b3027;line-height:1.75;overflow-wrap:anywhere;white-space:pre-wrap}
.legal-document-body p{margin:0 0 .75em}
.legal-document-body p:last-child{margin-bottom:0}
.legal-document-body h2{margin:1.15em 0 .45em;font-size:1.3em;font-weight:700}
.legal-document-body h3{margin:1em 0 .35em;font-size:1.1em;font-weight:700}
.legal-document-body :is(h2,h3):first-child{margin-top:0}
.legal-document-body ul,.legal-document-body ol{padding-inline-start:1.5em;margin:0 0 .75em}
.legal-document-body li{display:list-item;margin:.2em 0}
.legal-document-body ul{list-style:disc}
.legal-document-body ol{list-style:decimal}
.legal-document-body strong{font-weight:700}
.legal-document-body a{color:#116447;text-decoration:underline;text-underline-offset:.16em}
</style>
