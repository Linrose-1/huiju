<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from 'vue'
import { api as client, errorMessage as message } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
const props = defineProps<{group:string;bottom:number}>()
async function confirmAction(title:string,content:string) {
  return (await uni.showModal({title,content,confirmText:'确认',cancelText:'取消'})).confirm
}
type Person=OfficeTypes['TitleMember']
type Title=OfficeTypes['TitleName']
const rows=ref<Person[]>([]),catalog=ref<OfficeTypes['TitleItem'][]>([]),picked=ref<Person[]>([]),selected=ref<Title[]>([])
const open=ref(false),editing=ref(false),busy=ref(false),saving=ref(false),more=ref(false)
const error=ref(''),notice=ref(''),version=ref(0),loaded=ref(false)
const options=computed(()=>catalog.value.filter(t=>t.active))
const selectedIds=computed(()=>selected.value.map(t=>t.id))
const summary=computed(()=>selected.value.map((t,i)=>(i?'兼任 ':'主要 ')+t.name).join('、')||'清空所选会员的全部当前身份')
let active=true
onUnmounted(()=>{active=false})
async function load(append=false) {
  if (busy.value || saving.value || (append && !more.value)) return
  busy.value=true;error.value=''
  if (!append) {
    loaded.value=more.value=false
    if (editing.value) catalog.value=[]
    else {rows.value=[];picked.value=[];version.value=0}
  }
  try {
    if (editing.value) {
      const page=await client.titleCatalog(props.group,catalog.value.length)
      if (!active) return
      if (version.value!==page.settings.version) {error.value='职务名称已变更，请返回刷新名单';return}
      catalog.value.push(...page.items)
      more.value=page.hasMore
    } else {
      const page=await client.titleRoster(props.group,rows.value.length)
      if (!active) return
      if (append && version.value!==page.version) {error.value='职务名称已变更，请刷新名单';return}
      version.value=page.version
      rows.value.push(...page.items.filter(row=>!rows.value.some(r=>r.memberId===row.memberId)))
      more.value=page.hasMore
    }
    loaded.value=true
  } catch(e) { if (active) error.value=message(e) }
  finally { busy.value=false }
}
function show() {
  if (busy.value || saving.value) return
  open.value=!open.value
  notice.value=''
  if (open.value) void load()
}

function start(row?:Person) {
  if (busy.value || saving.value) return
  if (row) picked.value=[row]
  if (!picked.value.length) return
  selected.value=picked.value.length===1 ? [...picked.value[0].titles] : []
  editing.value=true;notice.value=''
  void load()
}
function select(title:Title,primary=false) {
  const old=selected.value
  const rest=old.filter(t=>t.id!==title.id)
  if (primary) selected.value=[title,...rest]
  else if (rest.length!==old.length) selected.value=rest
  else selected.value=[...rest,title]
}
function back() {
  editing.value=false;selected.value=[];catalog.value=[]
  void load()
}
async function save() {
  if (saving.value || busy.value || !loaded.value || !picked.value.length) return
  saving.value=true;error.value=''
  try {
    const who=picked.value.length===1?picked.value[0].name+'（'+picked.value[0].number+'）':'已选 '+picked.value.length+' 人'
    if (!await confirmAction('确认替换当前身份',who+' · '+summary.value+'。不改变管理权限和在册资格。') || !active) return
    await client.titleAssign(props.group,{version:version.value,ids:selected.value.map(t=>t.id),
      targets:picked.value.map(({memberId,revision})=>({memberId,revision}))})
    if (!active) return
    notice.value='已更新 '+picked.value.length+' 人的身份'
  } catch(e) { if (active) error.value=message(e); return }
  finally {saving.value=false}
  back()
}
watch(()=>props.bottom,()=>{if(open.value && !error.value) void load(true)})
</script>
<template>
  <view class="office-card">
    <view class="bar">
      <view class="title">会员身份</view>
      <button class="office-btn" v-if="!editing" :disabled="busy" @click="show">{{ open?'收起':'设置会员身份' }}</button>
    </view>
    <template v-if="open">
      <view v-if="notice" class="desc">{{ notice }}</view>
      <template v-if="editing">
        <view v-for="row in picked" :key="row.memberId" class="desc">{{ row.name }} · {{ row.number }}</view>
        <view class="desc">首项为主要身份。选为主要后，原主要身份转为兼任。移除主要身份后，下一项自动成为主要身份。</view>
        <view class="chosen">
          <view v-for="(title,index) in selected" :key="title.id" class="bar">
            <text>{{ index?'兼任':'主要' }} · {{ title.name }}</text>
            <button class="office-btn" v-if="index" :disabled="saving" @click="select(title,true)">设为主要</button>
            <button class="office-btn danger" :disabled="saving" @click="select(title)">移除</button>
          </view>
          <view v-if="!selected.length">未选职务。保存将清空当前身份。</view>
        </view>
        <view class="bar">
          <button class="office-btn primary" :disabled="busy || saving || !loaded" @click="save">保存身份</button>
          <button class="office-btn" :disabled="busy || saving" @click="back">返回名单</button>
        </view>
        <view class="desc">本社群职务</view>
        <view class="bar">
          <button class="office-btn" v-for="option in options" :key="option.id" :disabled="busy || saving"
            :class="{primary:selectedIds.includes(option.id)}" @click="select(option)">{{ selectedIds.includes(option.id)?'✓ ':'' }}{{ option.name }}</button>
        </view>
      </template>
      <template v-else>
        <view class="bar">
          <button class="office-btn" :disabled="busy" @click="load()">刷新名单</button>

        </view>
        <view v-for="person in rows" :key="person.memberId" class="entry">
          <view class="bar">

            <text>{{ person.name }} · {{ person.number }}</text>
            <button class="office-btn" :disabled="busy" @click="start(person)">调整身份</button>
          </view>
          <text v-if="!person.titles.length" class="desc">未设置身份</text>
          <text v-for="(title,index) in person.titles" :key="title.id" class="tag">{{ index?'兼任':'主要' }} · {{ title.name }}</text>
        </view>
      </template>
      <view v-if="error" class="note">{{ error }}</view>
      <view v-if="busy || saving" class="desc">{{ busy?'正在加载…':'正在保存…' }}</view>
      <button class="office-btn" v-else-if="more || !loaded" @click="load(more)">{{error?'重试':'加载更多'}}</button>
      <view v-else class="desc">{{ (editing?options.length:rows.length)?'已显示全部':editing?'没有可用的职务':'暂无在册会员' }}</view>
    </template>
  </view>
</template>
<style scoped>
@import "./office.css";
.office-card{overflow-wrap:anywhere;line-height:1.6}.bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:10px 0}
.entry{border-top:1px solid #e4ede7;padding:12px 0}.office-card .office-btn{min-height:80rpx;margin:0;padding:6px 12px;font-size:14px;line-height:1.65;background:#f0f6f3;border:0;border-radius:8px;color:#186849}
.office-card .office-btn::after{border:0}.office-card .office-btn.primary{background:#14684a;color:white}.office-card .office-btn.danger{background:#fff2ef;color:#9f3424}
.chosen{background:#f4f8f5;border-radius:10px;padding:12px}.tag{display:inline-block;background:#eef6f1;color:#245c45;padding:4px 10px;margin:4px;border-radius:6px;font-size:14px}.bar .office-input{width:auto}.bar .office-btn{max-width:100%;white-space:normal;overflow-wrap:anywhere}
</style>
