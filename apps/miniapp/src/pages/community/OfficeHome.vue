<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import type {OfficeList} from '@/services/api/types'
import {canOpenPanel,workMenu} from './work-menu'
import ServiceNotice from './ServiceNotice.vue'
import OfficeOverview from './OfficeOverview.vue'
const props=defineProps<{row:OfficeList['items'][number];role:string;busy:boolean}>()
const emit=defineEmits<{open:[panel:string,target?:string,section?:string];invite:[];switch:[]}>()
const board=computed(()=>props.row.permissions.includes('board.entry'))
const chair=computed(()=>props.row.role==='chair')
const deadline=ref('')
const overviewKey=computed(()=>[props.row.communityId,props.row.revision,props.row.role,props.row.permissions.join(',')].join(':'))
watch(overviewKey,()=>{deadline.value=''}, {flush:'sync'})
const archived=computed(()=>props.row.restriction?.status==='已归档')
const menu=computed(()=>archived.value ? [] : workMenu(props.row.permissions))
const areas={会员:'members',活动:'events',商友圈:'posts',会费:'fees'}
const links=computed(()=>[
  {name:'管理员与权限',icon:'shield',panel:'admins',show:chair.value},
  {name:'社群设置',icon:'settings',panel:'settings',show:props.row.owner},
  {name:'社群服务与套餐',icon:'package',panel:'plan',show:chair.value && board.value},
  {name:'电脑端管理',icon:'',panel:'computer',show:canOpenPanel('computer','','',props.row)},
].filter(t=>t.show && (!archived.value || t.panel==='plan' || t.panel==='computer')))
function open(panel:string,target='',section=''){emit('open',panel,target,section)}
</script>
<template>
  <view class="inner">
    <view class="office-home-head">
      <image class="lake" src="/static/self-ui/lake.png" mode="scaleToFill" />
      <view class="sky"></view><view class="sun"></view>
      <view class="line home-line">
        <text class="main org">{{row.name}}</text>
        <button class="link switcher" :disabled="busy" @click="emit('switch')">
          <image class="switch-icon" src="/static/self-ui/switch.png"/>切换
        </button>
      </view>
      <view class="row home-line office-meta">
        <text class="badge">{{row.owner?'负责人 · ':''}}{{role}}</text>
        <text>{{row.operatingMode==='private'?'独立私域':'开放运营'}}</text>
      </view>
      <view class="line home-line member">
        <text>我的会员状态 · {{row.registered?'正式在册':row.joined?'普通成员':'未加入'}}</text>
        <button v-if="row.permissions.length" class="link cluster invite" :disabled="busy || !!row.restriction" @click="emit('invite')">
          {{row.joined?'邀请成员':'本人加入或邀请成员'}}<image class="arrow" src="/static/self-ui/right.png"/>
        </button>
      </view>
    </view>
    <ServiceNotice
      v-if="row.restriction"
      :row="row"
      @plan="open('plan')"
    />
    <OfficeOverview
      v-if="board && !archived"
      :key="overviewKey"
      :group="row.communityId"
      :chair="chair"
      :permissions="row.permissions"
      @open="open"
      @deadline="deadline=$event"
    />
    <view v-if="!row.permissions.length" class="hint">暂未分配管理权限，请联系会长管理员</view>
    <template v-if="menu.length">
      <view class="heading daily">日常管理</view>
      <view class="block tools">
        <button v-for="item in menu" :key="item.area" class="action tool" @click="open(areas[item.area])">
          <image class="tool-icon" :src="'/static/self-ui/'+item.icon+'.png'"/>
          <view>{{item.area}}管理</view>
        </button>
      </view>
    </template>
    <view v-if="links.length" class="block divided power">
      <button class="jump manage-link" v-for="item in links" :key="item.panel" @click="open(item.panel)">
        <view v-if="item.panel==='computer'" class="icon screen-icon" aria-hidden="true"/>
        <image v-else class="icon" :src="'/static/self-ui/'+item.icon+'.png'"/>
        <view class="main service-line">
          <text class="strong">{{ item.name }}</text>
          <text
            v-if="item.panel==='plan' && deadline"
            class="deadline"
          >{{ deadline }}</text>
        </view>
        <image class="arrow" src="/static/self-ui/right.png"/>
      </button>
    </view>
    <view v-else-if="!archived && row.permissions.length" class="hint end">{{menu.length || board?'已显示本社群授权给你的全部功能':'暂未分配可用的管理页面，请联系会长管理员'}}</view>
  </view>
</template>
<style scoped>
@import './office-scenes.css';
.office-home-head{position:relative;padding:12rpx 0 10rpx;line-height:1.4;font-size:25rpx;color:#616d7d}
.lake,.sky{position:absolute;right:-30rpx;bottom:0;width:534rpx;height:194rpx;pointer-events:none}
.lake{opacity:.22}
.sky{background:linear-gradient(180deg,#fdfdfc,rgba(253,253,252,.6) 21%,transparent 58%,#fdfdfc)}
.sun{position:absolute;right:176rpx;top:22rpx;width:28rpx;height:28rpx;border-radius:50%;background:linear-gradient(#f16a3b,#fafaf7)}
.home-line{position:relative}
.org{font-size:37rpx;font-weight:700;color:#172832}
.switcher{gap:15rpx;font-weight:600}
.switch-icon{width:32rpx;height:32rpx}
.office-meta{gap:23rpx;min-height:46rpx}
.badge{border-radius:8rpx;background:#edf5f1;color:#15533f;padding:4rpx 15rpx;font-size:24rpx}
.member{min-height:58rpx;gap:6rpx;flex-wrap:wrap}
.invite{font-size:25rpx;min-height:64rpx}
.daily{margin:30rpx 0 12rpx}
.tools{display:flex;align-items:center;padding:0 6rpx}
.tool{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12rpx;height:150rpx;font-size:26rpx;color:#172832}
.tool-icon{width:51rpx;height:51rpx}
.power{margin-top:26rpx;padding:0 26rpx}
.manage-link{min-height:97rpx;gap:25rpx}
.service-line{display:flex;align-items:center;justify-content:space-between;gap:4rpx 14rpx;flex-wrap:wrap}
.deadline{color:#b14e32;font-size:25rpx;white-space:nowrap}
.screen-icon{position:relative;box-sizing:border-box;height:30rpx;margin-bottom:8rpx;border:4rpx solid #15533f;border-radius:5rpx}
.screen-icon::before,.screen-icon::after{content:'';position:absolute;bottom:-11rpx;left:50%;transform:translateX(-50%);background:#f16a3b;width:19rpx;height:3rpx}
.screen-icon::after{width:4rpx;height:8rpx}
.end{text-align:center;margin-top:44rpx}
</style>
