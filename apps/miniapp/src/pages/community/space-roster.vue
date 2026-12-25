<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { api, ApiError } from '@/services/api'
import type { SpaceRoster } from '@/services/api/types'
import { requireProfile, routes } from '@/services/navigation'
import { useSpaceList } from './space-list'

const name = ref('')
let id = ''
onLoad(options => { id = String(options?.id || '') })
const { rows, busy, error, loaded, more, load } = useSpaceList<SpaceRoster['items'][number]>(async (offset, current) => {
  if (!offset) {
    name.value = ''
    if (!/^c[a-f0-9]{24}$/.test(id)) throw new Error('社群链接无效')
    if (!await requireProfile(routes.spaceRoster + '?id=' + id) || !current()) return
    const space = await api.space(id)
    if (!current()) return
    if (!space.canViewRoster) throw new ApiError('FORBIDDEN', '你暂无权查看本社群成员', 403)
    name.value = space.name
  }
  return api.spaceRoster(id, offset)
}, row => row.number)
</script>

<template>
  <view class="spaces-page">
    <view v-if="loaded" class="line scope">
      <image class="icon" src="/static/self-ui/building.png" />
      <text class="stretch">{{ name }}</text>
    </view>
    <view v-if="rows.length" class="surface roster">
      <view v-for="item in rows" :key="item.number" class="wide person">
        <view class="mark">{{ item.name.slice(0, 1) }}</view>
        <view class="stretch">
          <view class="wide">
            <view class="hd stretch">{{ item.name }}</view>
            <view class="badge" :class="{ neutral: !item.registered }">{{ item.registered ? '正式在册会员' : '普通成员' }}</view>
          </view>
          <view class="description">会员编号 {{ item.number }}</view>
          <view v-if="item.titles.length" class="title-line">{{ item.titles.join('、') }}</view>
        </view>
      </view>
    </view>
    <view v-if="busy" class="footnote">{{ loaded ? '正在加载更多…' : '正在加载成员…' }}</view>
    <button v-else-if="error" class="link-btn retry" @click="load(loaded)">{{ error }} · 重试</button>
    <button v-else-if="more" class="link-btn" @click="load(true)">加载更多成员</button>
    <view v-else-if="loaded" class="footnote">{{ rows.length ? '已显示全部成员' : '该社群暂无成员' }}</view>
  </view>
</template>
<style scoped src="./spaces.css"></style>
<style scoped>
.scope { margin-bottom: 24rpx; word-break: break-all; }
.roster { padding: 0 26rpx; }
.person { padding: 32rpx 0; align-items: flex-start; }
.person + .person { border-top: 1rpx solid #d9e0dd; }
.mark { border-radius: 50%; font-size: 34rpx; font-weight: 600; color: #15533f; }
.title-line { margin-top: 12rpx; font-weight: 500; word-break: break-all; }
</style>
