<script setup lang="ts">
import { computed, onScopeDispose } from 'vue'
import { officeApi } from '../../services/office'
import { accessError, exportFields, type DailyScope, type WorkQuery } from './daily-work'
import TableDownload from './TableDownload.vue'

const props=defineProps<{scope:DailyScope; query:WorkQuery; title:string; columns:string[]}>()
const emit=defineEmits<{denied:[status:number];stale:[]}>()
const api=officeApi(props.scope.token)
const roster=computed(()=>props.query.section==='registrations')
const fields=computed(()=>exportFields(props.columns,roster.value))
let alive=true
onScopeDispose(()=>{alive=false})
async function fetchRows(format?:'excel'|'image',selected?:number[]) {
  const query={...props.query}
  const expected=[...fields.value]
  const cells:string[][]=[]
  let offset=0
  try {
    while (alive) {
      const result=await api.officeWork(props.scope.group,{...query,download:true,format,fields:selected,expected,offset,limit:100})
      if (!alive) break
      if (format) return {columns:result.columns,file:result.file,cells:result.items.map(row=>row.cells)}
      if (JSON.stringify(result.columns)!==JSON.stringify(expected) || (result.hasMore && !result.items.length)) {
        emit('stale')
        throw new Error('导出内容已变化')
      }
      for (const row of result.items) cells.push(row.cells)
      if (!result.hasMore) return {columns:expected,cells}
      offset+=result.items.length
    }
    throw new Error('已离开本页')
  } catch(e) {
    if (alive && !accessError(e,status=>emit('denied',status)) && (e as {status?:number})?.status===409) emit('stale')
    throw e
  }
}
</script>
<template>
  <TableDownload :title="title" :columns="fields" :request="fetchRows"
    :daily="{label:roster?'导出名单':'导出明细',note:roster?'不导出主要身份。':'申请金额不代表实际到账。',csv:()=>fetchRows()}" />
</template>
