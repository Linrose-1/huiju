<script setup lang="ts">
import { routes } from '@/services/navigation'

function browseGatherings() {
  uni.switchTab({ url: routes.activity })
}
</script>

<template>
  <view class="membership-note">
    <view class="note-title">暂不能发起活动</view>
    <view class="note-copy">只有本社群的在册会员可以发起活动。你目前尚未登记为在册会员，仍可浏览活动并报名参加向你开放的活动。</view>
    <view class="note-copy">如果你已加入社群，可联系社群管理员确认在册身份。</view>
    <button class="primary note-action" @click="browseGatherings">返回浏览活动</button>
  </view>
</template>

<style scoped>
.membership-note { padding: 36rpx; border: 1rpx solid #dce7e0; border-radius: 24rpx; background: #fff; }
.note-title { color: #183d30; font-size: 36rpx; font-weight: 600; }
.note-copy { margin-top: 20rpx; color: #435c51; font-size: 28rpx; line-height: 1.65; }
.note-action { margin: 32rpx 0 0; font-size: 28rpx; }
</style>
