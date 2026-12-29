<script setup lang="ts">
import { onUnmounted,ref,watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { officeError } from '../../services/office'
import { renderRegistrationTableExport } from '../activities/registration-image-export'
import DeskIcon from './DeskIcon.vue'

type Format='excel'|'image'
type Sheet={columns:string[];cells:string[][];file?:string}
const props=defineProps<{columns:string[];title:string;request:(format:Format,fields:number[])=>Promise<Sheet>;csv?:boolean
  daily?:{ label:string; note:string; csv:()=>Promise<Sheet> }}>()
const formatChoice=ref<Format|'csv'>('excel')
const open=ref(false),busy=ref(false),error=ref(''),selected=ref<number[]>([])
watch(formatChoice,value=>{
  if (value==='csv') selected.value=props.columns.map((_,i)=>i)
})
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
    const ok=!!props.daily || await ElMessageBox.confirm('将导出全部匹配记录的 '+selected.value.length+' 列，请妥善保管。','确认导出',{confirmButtonText:'导出',cancelButtonText:'取消'}).then(()=>true,()=>false)
    if (!ok || current!==generation) return
    const data=format==='csv' && props.daily ? await props.daily.csv() : await props.request(format==='csv'?'image':format,[...selected.value].sort((a,b)=>a-b))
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
  <button v-if="daily" class="daily-button primary" :disabled="busy" @click="error='';open=true"><DeskIcon name="download"/>{{daily.label}}</button>
  <el-button v-else :disabled="busy" @click="open=true"><slot>选择列并导出</slot></el-button>
  <el-dialog v-model="open" :title="daily?.label ?? '导出全部匹配记录'" width="min(520px,92%)" append-to-body :close-on-click-modal="false"
    :show-close="!busy" :close-on-press-escape="!busy">
    <div v-if="daily" class="export-options">
      <b>导出范围</b><span>{{title}} · 全部匹配记录</span>
      <b>文件格式</b>
      <el-radio-group v-model="formatChoice" :disabled="busy" aria-label="文件格式">
        <el-radio-button value="excel">Excel</el-radio-button>
        <el-radio-button value="image">图片</el-radio-button>
        <el-radio-button value="csv">CSV</el-radio-button>
      </el-radio-group>
    </div>
    <span v-if="daily && formatChoice==='csv'">全部已授权字段</span>
    <el-button v-else link :disabled="busy" @click="selected=selected.length===columns.length?[]:columns.map((_,i)=>i)">{{selected.length===columns.length?'取消全选':'全选'}}</el-button>
    <el-checkbox-group v-model="selected" :disabled="busy || (!!daily && formatChoice==='csv')">
      <el-checkbox v-for="(column,i) in columns" :key="i" :value="i">{{column}}</el-checkbox>
    </el-checkbox-group>
    <p v-if="daily">{{daily.note}}请妥善保管文件，仅限本社群管理使用。</p>
    <el-alert v-if="error" type="error" :title="error" :closable="false"/>
    <template #footer>
      <template v-if="daily">
        <el-button :disabled="busy" @click="open=false">取消</el-button>
        <el-button type="primary" :loading="busy" :disabled="!selected.length" @click="save(formatChoice)">确认导出</el-button>
      </template>
      <template v-else>
      <el-button v-if="csv" :disabled="busy || !selected.length" @click="save('csv')">导出 CSV</el-button>
      <el-button :disabled="busy || !selected.length" @click="save('image')">导出图片</el-button>
      <el-button type="primary" :disabled="busy || !selected.length" @click="save('excel')">导出 Excel</el-button>
      </template>
    </template>
  </el-dialog>
</template>
<style scoped>
.export-options { display:grid; grid-template-columns:78px minmax(0,1fr); gap:16px; align-items:center; margin-bottom:20px; line-height:1.6; overflow-wrap:anywhere }
.el-checkbox-group { margin:10px 0; max-height:36vh; overflow:auto }
.el-checkbox-group :deep(.el-checkbox) { height:auto; padding:7px 0; white-space:normal; max-width:100%; overflow-wrap:anywhere }
</style>
