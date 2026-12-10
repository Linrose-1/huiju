<script setup lang="ts">
import { computed } from 'vue'
import { legalDocumentRows } from '@/services/legal-rich-text'

const props = defineProps<{ body: string; richBody?: string }>()
const rows = computed(() => legalDocumentRows(props.richBody))

function copyLink(href?: string) {
  if (!href) return
  uni.setClipboardData({
    data: href,
    fail: () => uni.showToast({ title: '链接复制失败，请重试', icon: 'none' }),
  })
}
</script>

<template>
  <view class="legal-body">
    <template v-if="rows">
      <view
        v-for="(row, index) in rows"
        :key="index"
        class="legal-row"
        :class="'legal-row--' + row.type"
      >
        <text
          v-if="row.marker"
          class="legal-marker"
          aria-hidden="true"
        >
          {{ row.marker }}
        </text>
        <text
          class="legal-content"
          :aria-role="row.type === 'h2' || row.type === 'h3' ? 'heading' : undefined"
        >
          <template
            v-for="(segment, segmentIndex) in row.content"
            :key="segmentIndex"
          >
            <text
              v-if="segment.href"
              class="legal-link"
              :class="{ 'legal-bold': segment.bold }"
              aria-role="link"
              :aria-label="segment.text + '，复制链接'"
              @tap.stop="copyLink(segment.href)"
            >
              {{ segment.text }}
            </text><text
              v-else
              :class="{ 'legal-bold': segment.bold }"
            >
              {{ segment.text }}
            </text>
          </template>
        </text>
      </view>
    </template>
    <text
      v-else
      class="legal-content"
      selectable
    >
      {{ body }}
    </text>
  </view>
</template>

<style scoped>
.legal-body{font-size:30rpx;line-height:1.8;color:#24352c}
.legal-row+.legal-row{margin-top:14rpx}
.legal-content{min-width:0;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.legal-row--h2,.legal-row--h3{color:#1b3729;font-weight:700}
.legal-row--h2{font-size:36rpx}
.legal-row--h3{font-size:32rpx}
.legal-row+.legal-row--h2,.legal-row+.legal-row--h3{margin-top:28rpx}
.legal-row--item{display:flex;gap:12rpx;padding-left:12rpx}
.legal-row--item+.legal-row--item{margin-top:6rpx}
.legal-marker{flex:none;min-width:28rpx}
.legal-bold{font-weight:700}
.legal-link{color:#07583f;text-decoration:underline}
</style>
