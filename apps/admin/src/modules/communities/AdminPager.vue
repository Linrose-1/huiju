<script setup lang="ts">
import { computed } from 'vue'
import { pages } from './member-roster'
const props=defineProps<{ page:number; busy:boolean; total:number; size:number; unit:string }>()
defineEmits<{change:[page:number]}>()
const links=computed(()=>pages(props.page,props.total,props.size))
</script>

<template>
  <footer class="admin-pages">
    <span>共 {{ total }} {{ unit }} &nbsp;·&nbsp; 每页 {{ size }} {{ unit }}</span>
    <nav v-if="links.length" aria-label="翻页">
      <button :disabled="busy||page<=1" @click="$emit('change',page-1)">上一页</button>
      <template v-for="(n,i) in links" :key="n">
        <span v-if="i>0 && n>links[i-1]!+1">…</span>
        <button :disabled="busy||page===n" :aria-current="page===n?'page':undefined" @click="$emit('change',n)">{{ n }}</button>
      </template>
      <button :disabled="busy||page*size>=total" @click="$emit('change',page+1)">下一页</button>
    </nav>
  </footer>
</template>

<style scoped>
.admin-pages,.admin-pages nav{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.admin-pages{justify-content:space-between;color:#475b65;padding:13px 22px;min-height:65px;border-top:1px solid #deebe5;font-size:14px}
.admin-pages button{background:white;min-width:32px;min-height:32px;border:1px solid #cbdbd6;padding:2px 9px;border-radius:6px;color:#076846;font:inherit;cursor:pointer}
.admin-pages button:disabled{color:#899794;cursor:default;background:#f6f8f7}
.admin-pages button[aria-current],.admin-pages button:not(:disabled):hover{background:#eaf6f2;color:#066844;border-color:#81aa9b;font-weight:600}
@media(max-width:660px){.admin-pages{padding:13px 12px;gap:12px}.admin-pages nav{gap:5px}.admin-pages button{padding:2px 6px}}
</style>
