<script setup lang="ts">
import type { useWorkList } from './daily-work'
defineProps<{list:ReturnType<typeof useWorkList>; unit:string; empty:string}>()
</script>
<template>
  <div class="desk-card daily-table" :aria-busy="list.busy.value">
    <div class="daily-tools"><slot name="tools"/></div>
    <p v-if="list.error.value" role="alert" class="daily-failure">
      {{ list.error.value }}
      <button class="desk-link" :disabled="list.busy.value" @click="list.retry()">重试加载</button>
    </p>
    <template v-if="list.data.value?.items.length">
      <div class="daily-scroll"><slot /></div>
      <footer class="daily-pager">
        <span>第 {{ list.page.value }} 页 · 每页 {{ list.size }} {{ unit }}</span>
        <span v-if="list.busy.value" role="status">正在加载…</span>
        <span v-else-if="!list.data.value.hasMore">已显示全部</span>
        <nav aria-label="列表翻页">
          <button class="daily-button" :disabled="list.busy.value || list.page.value===1" @click="list.flip(list.page.value-1)">上一页</button>
          <button class="daily-button" :disabled="list.busy.value || !list.data.value.hasMore" @click="list.flip(list.page.value+1)">下一页</button>
        </nav>
      </footer>
    </template>
    <p v-else-if="!list.error.value" class="daily-empty" role="status">{{list.busy.value?'正在加载…':empty}}</p>
  </div>
</template>
