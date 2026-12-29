<script setup lang="ts">
import DeskIcon from './DeskIcon.vue'
defineProps<{hint:string}>()
const search=defineModel<string>({required:true})
defineEmits<{submit:[]}>()
</script>
<template>
  <label class="admin-search">
    <DeskIcon name="search"/>
    <input v-model="search" :placeholder="hint" :aria-label="hint" maxlength="100" autocomplete="off" @keydown.enter.prevent="!$event.isComposing && $emit('submit')">
    <button v-if="search" type="button" @click="search='';$emit('submit')">清空</button>
  </label>
</template>
<style scoped>
.admin-search{box-sizing:border-box;background:white;border:1px solid #ccddd7;border-radius:6px;padding:0 13px;display:flex;align-items:center;gap:9px;min-height:41px;min-width:0;color:#415363}
.admin-search:focus-within{border-color:#43876a}
.admin-search input{width:100%;min-width:0;font:inherit;font-size:15px;background:transparent;border:0;outline:none;color:#111f2b;padding:0}
.admin-search button{border:0;background:none;white-space:nowrap;color:#066844;cursor:pointer}
.admin-search svg{flex:none;width:19px;height:19px}
</style>
