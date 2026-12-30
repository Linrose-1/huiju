<script setup lang="ts">
import { computed, onScopeDispose,ref,watch } from 'vue'
import { officeApi, OfficeError } from '../../services/office'
import ReviewDesk from './ReviewDesk.vue'

const props=defineProps<{
  readOnly?: boolean
  group:string;name:string;token:string;actor:string;permissions:string[]
  initial?:string;target?:string;visible:boolean;hasMembers:boolean;fees?:boolean
}>()
const emit=defineEmits<{denied:[status:number];members:[];total:[value?:number];viewMember:[id?:string]}>()
const api=officeApi(props.token)
const queue=ref<InstanceType<typeof ReviewDesk>>()
const keys=(['members.join','members.free','fees.review'] as const).filter(k=>props.permissions.includes(k))
const counts=ref<Record<string,number>>({})
const total=computed(()=>keys.every(key=>counts.value[key]!=null)
  ?keys.reduce((n,key)=>n+counts.value[key]!,0):undefined)
watch(total,value=>emit('total',value),{immediate:true})
const pending=new Map<string,number>()
let serial=0
function count(key:string,value:number) {
  pending.delete(key)
  counts.value[key]=value
}
function recount() {
  for(const section of keys) {
    const request=++serial
    pending.set(section,request)
    const result=section==='members.join'?api.joinQueue(props.group,0,1)
      :api.officeWork(props.group,{section,offset:0,limit:1})
    void result.then(page=>{
      if(pending.get(section)!==request) return
      if(page.total!=null) count(section,page.total)
      else delete counts.value[section]
    }).catch(e=>{
      if(pending.get(section)!==request) return
      delete counts.value[section]
      if(e instanceof OfficeError && (e.status===401 || e.status===403)) emit('denied',e.status)
    })
  }
}
function refresh() { recount();queue.value?.refresh() }
defineExpose({refresh})
onScopeDispose(()=>pending.clear())
recount()
</script>
<template>
  <ReviewDesk
    v-if="visible"
    ref="queue"
    :read-only="readOnly"
    :group="group"
    :name="name"
    :token="token"
    :actor="actor"
    :permissions="permissions"
    :initial="initial"
    :target="target"
    :counts="counts"
    :has-members="hasMembers"
    :fees="fees"
    @view-member="emit('viewMember',$event)"
    @members="emit('members')"
    @denied="emit('denied',$event)"
    @count="count"
    @changed="recount"
  />
</template>
