<script setup lang="ts">
defineProps<{ title: string; subtitle: string }>()

const windowInfo = uni.getWindowInfo?.() ?? uni.getSystemInfoSync()
const reportedStatusHeight = windowInfo.statusBarHeight ?? 0
const capsule = uni.getMenuButtonBoundingClientRect?.()
const hasCapsule = capsule?.width > 0 && capsule.height > 0 && capsule.top >= reportedStatusHeight
// 状态栏高度缺失时，不能把胶囊到屏幕顶部的全部距离再留在胶囊下方。
const gap = hasCapsule ? Math.min(8, capsule.top - reportedStatusHeight) : 0
const barHeight = hasCapsule ? Math.max(40, capsule.height + 2 * gap) : 44
const statusHeight = hasCapsule ? Math.max(0, capsule.top - (barHeight - capsule.height) / 2) : reportedStatusHeight
const sideInset = hasCapsule ? windowInfo.windowWidth - capsule.left + 4 : 92
</script>

<template>
  <view :style="{ height: (statusHeight + barHeight) + 'px' }">
    <view class="tab-header" :style="{ paddingTop: statusHeight + 'px' }">
      <view class="tab-header-content" :style="{ height: barHeight + 'px', margin: '0 ' + sideInset + 'px' }">
        <text class="tab-header-title">{{ title }}</text>
        <text class="tab-header-subtitle">{{ subtitle }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.tab-header {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10;
  background: #fff;
}
.tab-header-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
}
.tab-header-title { color: #17231e; font-size: 34rpx; font-weight: 500; line-height: 1.2; }
.tab-header-subtitle { color: #59655f; font-size: 22rpx; line-height: 1.2; }
</style>
