<script setup lang="ts">
import { onUnmounted,ref,watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { officeError } from '../../services/office'
import { renderRegistrationTableExport } from '../activities/registration-image-export'

type Format='excel'|'image'
type Sheet={columns:string[];cells:string[][];file?:string}
const props=defineProps<{columns:string[];title:string;request:(format:Format,fields:number[])=>Promise<Sheet>;csv?:boolean}>()
const open=ref(false),busy=ref(false),error=ref(''),selected=ref<number[]>([])
let generation=0
watch(()=>props.columns,()=>{
  generation++
  busy.value=open.value=false
  selected.value=props.columns.map((_,index)=>index)
},{immediate:true})
onUnmounted(()=>{generation++})
function csvFile(data:Sheet,stem:string) {
  const quote=(value:string)=>'"'+(/^[\s\uFEFF]*[=+@-]/.test(value)?"'":'')+value.replaceAll('"','""')+'"'
  const text=[data.columns,...data.cells].map(row=>row.map(quote).join(',')).join('\r\n')
  return {filename:stem+'.csv',blob:new globalThis.Blob(['\uFEFF'+text],{type:'text/csv;charset=utf-8'})}
}
async function save(format:Format|'csv') {
  if(busy.value || !selected.value.length) return
  const current=generation
  busy.value=true;error.value=''
  try {
    const ok=await ElMessageBox.confirm('将导出全部匹配记录的 '+selected.value.length+' 列，请妥善保管。','确认导出',{confirmButtonText:'导出',cancelButtonText:'取消'}).then(()=>true,()=>false)
    if (!ok || current!==generation) return
    const data=await props.request(format==='csv'?'image':format,[...selected.value].sort((a,b)=>a-b))
    if(current!==generation) return
    const stem=props.title.replace(/[\\/:*?"<>|]/g,'-')
    const file=format==='csv'?csvFile(data,stem):format==='image'?await renderRegistrationTableExport({headers:data.columns,rows:data.cells,filenameStem:stem},{title:props.title,statusLabel:'全部匹配记录'}):
      {filename:stem+'.xlsx',blob:new globalThis.Blob([Uint8Array.from(globalThis.atob(data.file!),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})}
    if(current!==generation) return
    const link=globalThis.document.createElement('a')
    const url=globalThis.URL.createObjectURL(file.blob)
    link.href=url;link.download=file.filename;link.click()
    globalThis.setTimeout(()=>globalThis.URL.revokeObjectURL(url),1500)
    open.value=false
  } catch(e) { if(current===generation) error.value=officeError(e) }
  finally { if(current===generation) busy.value=false }
}
</script>
<template>
  <el-button :disabled="busy" @click="open=true"><slot>选择列并导出</slot></el-button>
  <el-dialog v-model="open" title="导出全部匹配记录" width="min(480px,92%)" append-to-body :close-on-click-modal="false">
    <el-button link :disabled="busy" @click="selected=selected.length===columns.length?[]:columns.map((_,i)=>i)">{{selected.length===columns.length?'取消全选':'全选'}}</el-button>
    <el-checkbox-group v-model="selected" :disabled="busy">
      <el-checkbox v-for="(column,i) in columns" :key="i" :value="i">{{column}}</el-checkbox>
    </el-checkbox-group>
    <el-alert v-if="error" type="error" :title="error"/>
    <template #footer>
      <el-button v-if="csv" :disabled="busy || !selected.length" @click="save('csv')">导出 CSV</el-button>
      <el-button :disabled="busy || !selected.length" @click="save('image')">导出图片</el-button>
      <el-button type="primary" :disabled="busy || !selected.length" @click="save('excel')">导出 Excel</el-button>
    </template>
  </el-dialog>
</template>
