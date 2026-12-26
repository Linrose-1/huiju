<script setup lang="ts">
import { computed } from 'vue'
import { pageSize, pages } from './member-roster'

const props=defineProps<{ page:number; busy:boolean; total?:number; more:boolean; unit:string }>()
defineEmits<{ change:[page:number] }>()
const numbers=computed(()=>pages(props.page,props.total??props.page*pageSize))
</script>

<template>
  <footer class="td-page">
    <span v-if="busy" role="status">正在加载…</span>
    <span v-else><template v-if="total!==undefined">共 {{ total }} {{ unit }} · </template>每页 {{ pageSize }} {{ unit }}</span>
    <nav v-if="numbers.length" aria-label="翻页">
      <button :disabled="busy || page===1" @click="$emit('change',page-1)">上一页</button>
      <template v-for="(n,i) in numbers" :key="n">
        <span v-if="i>0 && n-numbers[i-1]!>1">…</span>
        <button :aria-current="page===n?'page':undefined" :disabled="busy || page===n" @click="$emit('change',n)">{{ n }}</button>
      </template>
      <button :disabled="busy || !more" @click="$emit('change',page+1)">下一页</button>
    </nav>
  </footer>
</template>
