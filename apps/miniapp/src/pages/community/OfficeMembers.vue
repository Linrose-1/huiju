<script setup lang="ts">
import {computed,onUnmounted,ref,watch} from 'vue'
import {api,errorMessage} from '@/services/api'
import {memberMenu,tabs} from './work-menu'
import OfficePeople from './OfficePeople.vue'

const props=defineProps<{readOnly?:boolean; group:string;name:string;permissions:string[];bottom:number;tab:string;search:string;qualification:string}>()
const emit=defineEmits<{
  open:[panel:string,target?:string,section?:string]
  filter:[search:string,qualification:string]
  tab:[tab:string]
}>()
const menu=computed(()=>memberMenu(props.permissions))
const active=computed(()=>menu.value.pages.find(p=>p.key===props.tab)?.key ?? menu.value.pages[0]?.key)
const options=computed(()=>tabs.filter(t=>['members.register','members.remove','members.revoke'].includes(t.key) && props.permissions.includes(t.key)))
const action=ref('')
const selected=computed(()=>options.value.some(t=>t.key===action.value)?action.value:menu.value.list)
const reports=computed(()=>menu.value.stats.filter(t=>t.key!=='members.actions'||!props.permissions.includes('members.active')))
const memberCounts=ref<{name:string;value:number}[]>([])
const values=ref<Record<string,number>>({})
const error=ref(''),loading=ref(false)
const groups=computed(()=>[
  {name:'加入社群',items:menu.value.review.filter(r=>r.key==='members.join')},
  {name:'成为正式在册会员',items:menu.value.review.filter(r=>r.key!=='members.join')},
].filter(g=>g.items.length))
let generation=0
let timer:ReturnType<typeof globalThis.setInterval>|undefined
function open(panel:string,target='',section=''){emit('open',panel,target,section)}
function filter(search:string,qualification:string){emit('filter',search,qualification)}
async function load(){
  const id=++generation
  error.value=''
  loading.value=true
  try{
    if(active.value==='audits'){
      const entries=await Promise.allSettled(menu.value.review.map(async r=>{
        const page=r.key==='members.join'?await api.joinQueue(props.group,0)
          :await api.officeWork(props.group,{section:r.key,offset:0,limit:1})
        return [r.key,page.total??(!page.hasMore?page.items.length:undefined)] as const
      }))
      if(id!==generation)return
      const next:Record<string,number>={}
      for(const entry of entries){
        if(entry.status==='rejected')error.value=errorMessage(entry.reason)
        else if(entry.value[1]!==undefined)next[entry.value[0]]=entry.value[1]
      }
      values.value=next
    }else if(active.value==='stats' && props.permissions.includes('members.stats')){
      const data=await api.officeWork(props.group,{section:'members.stats',offset:0,limit:1})
      if(id!==generation)return
      const first=data.items[0]?.cells
      const all=Number(first?.[0]),registered=Number(first?.[1])
      if(!Number.isFinite(all)||!Number.isFinite(registered))throw new Error('当前成员数据暂不可用')
      memberCounts.value=[{name:'当前成员',value:all},{name:'正式在册',value:registered},{name:'普通成员',value:all-registered}]
    }
  }catch(e){if(id===generation)error.value=errorMessage(e)}
  finally{if(id===generation)loading.value=false}
}
watch(active,()=>{
  globalThis.clearInterval(timer)
  values.value={};memberCounts.value=[];action.value=''
  void load()
  if(active.value==='audits')timer=globalThis.setInterval(()=>{if(!loading.value&&!error.value)void load()},15000)
},{immediate:true})
onUnmounted(()=>{generation++;globalThis.clearInterval(timer)})
</script>
<template>
  <view>
    <view v-if="menu.pages.length>1" class="member-nav">
      <button class="action nav-item" v-for="p in menu.pages" :key="p.key" :class="{chosen:active===p.key}" @click="emit('tab',p.key)">{{p.label}}</button>
    </view>
    <template v-if="active==='list'||active==='titles'">
      <view v-if="!permissions.includes('members.list')&&!permissions.includes('members.profile')&&options.length>1" class="row alternatives">
        <button v-for="op in options" :key="op.key" class="link" :class="{chosen:op.key===selected}" @click="action=op.key">{{op.label}}</button>
      </view>
      <OfficePeople
        :key="selected"
        :read-only="readOnly"
        :mode="active"
        :group="group"
        :name="name"
        :permissions="permissions"
        :bottom="bottom"
        :section="selected"
        target=""
        :search="search"
        :qualification="qualification"
        @open="open"
        @filter="filter"
      />
    </template>
    <view v-else class="inner">
      <view class="warn" v-if="error">{{error}}<button class="link" @click="load">重试</button></view>
      <template v-if="active==='audits'">
        <view v-for="g in groups" :key="g.name">
          <view class="heading">{{g.name}}</view>
          <view class="block divided inset">
            <button v-for="r in g.items" :key="r.key" class="jump audit-row" @click="open('review','',r.key)">
              <view class="main"><view class="strong">{{r.name}}</view><view class="sub">{{r.hint}}</view></view>
              <text class="count">{{values[r.key] ?? '—'}}</text><image class="arrow" src="/static/self-ui/right.png"/>
            </button>
          </view>
        </view>
        <view v-if="permissions.includes('fees.review')" class="hint">收费申请也可在「会费管理」中核对。<view>同一份申请只需处理一次。</view></view>
      </template>
      <template v-if="active==='stats'">
        <view v-if="memberCounts.length" class="block measure stats">
          <view v-for="t in memberCounts" :key="t.name" class="metric">
            <view>{{t.name}}</view><text class="figure stat-value">{{t.value}}</text>
          </view>
        </view>
        <view v-else-if="loading" class="hint">正在读取会员统计…</view>
        <view class="block divided inset reports">
          <button v-for="t in reports" :key="t.key" class="jump" @click="open('analysis','',t.key)">
            <image class="icon" :src="'/static/self-ui/'+t.icon+'.png'"/>
            <view class="main">
              <view class="strong">{{t.label}}</view>
              <view class="sub">{{t.key==='members.active' && permissions.includes('members.actions')?'查看活跃及参与明细':t.hint}}</view>
            </view>
            <image class="arrow" src="/static/self-ui/right.png"/>
          </button>
        </view>
      </template>
    </view>
  </view>
</template>
<style scoped>
@import './office-scenes.css';
.member-nav{display:flex;background:white;border-bottom:1rpx solid #edf0ee}
.nav-item{position:relative;display:flex;align-items:center;justify-content:center;line-height:1.4;flex:1;height:94rpx;text-align:center;color:#616d7d;font-size:29rpx}
.chosen{font-weight:650;color:#15533f}
.nav-item.chosen::after{content:"";position:absolute;top:auto;bottom:6rpx;left:50%;width:118rpx;height:6rpx;transform:translateX(-50%);border:none;border-radius:6rpx;background:#15533f}
.inset{padding:0 24rpx}
.audit-row{min-height:144rpx}
.heading{margin-top:42rpx;margin-bottom:22rpx}
.stats{margin:35rpx 0 28rpx;padding:38rpx 0}
.stat-value{margin-top:7rpx;font-size:44rpx}
.reports{margin-top:30rpx}
.reports .jump{min-height:119rpx;gap:22rpx}
.alternatives{padding:12rpx 30rpx;justify-content:space-around}
</style>
