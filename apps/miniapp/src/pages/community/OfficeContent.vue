<script setup lang="ts">
import {computed} from 'vue'
import type {OfficeList} from '@/services/api/types'
import {canOpenPanel} from './work-menu'
import OfficePeople from './OfficePeople.vue'
import OfficeOverview from './OfficeOverview.vue'
import OfficeMembers from './OfficeMembers.vue'
import OfficeFees from './OfficeFees.vue'
import OfficeDaily from './OfficeDaily.vue'
import OfficeReview from './OfficeReview.vue'
import BoardPanel from './BoardPanel.vue'
import WorkPanel from './WorkPanel.vue'
import DelegatePanel from './DelegatePanel.vue'
import PolicyPanel from './PolicyPanel.vue'
import ChairsPanel from './ChairsPanel.vue'
import SubscriptionPanel from './SubscriptionPanel.vue'

const props=defineProps<{row:OfficeList['items'][number];bottom:number;panel:string;target:string;section:string;tab:string;search:string;qualification:string}>()
const emit=defineEmits<{
  open:[panel:string,target?:string,section?:string]
  filter:[search:string,qualification:string]
  tab:[tab:string]
  picking:[value:boolean]
  reload:[]
}>()
const group=computed(()=>props.row.communityId)
const permissions=computed(()=>props.row.permissions)
const allowed=computed(()=>canOpenPanel(props.panel,props.section,props.target,props.row))
const area=computed(()=>props.panel==='events'?'活动':props.panel==='posts'?'商友圈':props.panel==='fees'?'会费':'会员')
function open(panel:string,target='',section=''){emit('open',panel,target,section)}
function filter(search:string,qualification:string){emit('filter',search,qualification)}
function review(section:string){open('review','',section)}
</script>
<template>
  <view>
    <view class="place"><image class="place-icon" src="/static/self-ui/building.png"/><text class="main">{{row.name}}</text></view>
    <view class="inner" v-if="!allowed">
      <view class="warn">当前社群没有这项权限，或页面信息已失效。请返回查看可用功能。</view>
    </view>
    <view v-else-if="panel==='tasks'" class="inner">
      <OfficeOverview :group="group" :chair="row.role==='chair'" :permissions="permissions" tasks-only @open="open"/>
    </view>
    <OfficeMembers v-else-if="panel==='members'" :group="group" :name="row.name" :permissions="permissions" :bottom="bottom"
      :tab="tab" :qualification="qualification" :search="search" @open="open" @filter="filter" @tab="emit('tab',$event)"/>
    <OfficePeople v-else-if="['titles','person','batch','edit'].includes(panel)" :group="group" :name="row.name" :permissions="permissions"
      :bottom="bottom" :mode="panel" :target="target" :section="section" @open="open" @filter="filter"/>
    <OfficeDaily v-else-if="(panel==='events' || panel==='posts') && !section" :panel="panel" :group="group" :permissions="permissions" @open="open"/>
    <OfficeFees v-else-if="panel==='fees' && !section" :group="group" :permissions="permissions" @open="open"/>
    <OfficeReview v-else-if="panel==='review' || (panel==='fees' && section==='fees.review')" :group="group" :name="row.name" :permissions="permissions" :bottom="bottom"
      :section="section" :target="target" @detail="open('review',$event,section)"/>
    <view v-else class="inner original">
      <template v-if="panel==='admins'">
        <DelegatePanel
          :key="'delegate-'+group"
          :bottom="bottom"
          :group="group"
          :name="row.name"
        />
        <ChairsPanel
          :key="'chair-'+group"
          :bottom="bottom"
          :group="group"
          :name="row.name"
          :owner="row.owner"
          @changed="emit('reload')"
        />
      </template>
      <PolicyPanel v-else-if="panel==='settings'" :group="group" @saved="emit('reload')"/>
      <BoardPanel v-else-if="panel==='board'" :group="group" :chair="row.role==='chair'" :permissions="permissions"
        :bottom="bottom" @review="review" @picking="emit('picking',$event)"/>
      <SubscriptionPanel v-else-if="panel==='plan'" :group="group" :bottom="bottom" @picking="emit('picking',$event)"/>
      <WorkPanel v-else :area="area" :group="group" :permissions="permissions" :initial="section" :upcoming="target==='upcoming'"
        :analysis="panel==='analysis'" :bottom="bottom" @review="review" @picking="emit('picking',$event)"/>
    </view>
  </view>
</template>
<style scoped>
@import './office-scenes.css';
.original{padding-top:24rpx}
</style>
