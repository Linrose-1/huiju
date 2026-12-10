<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import RequestState from '@/components/base/RequestState.vue'
import { api, errorMessage } from '@/services/api'
import type { LegalDocuments } from '@/services/api/types'
import { useSessionStore } from '@/stores/session'

const emit = defineEmits<{ (event: 'accepted'): void; (event: 'cancel'): void }>()
const session = useSessionStore(), token = session.token, epoch = session.epoch
const documents = ref<LegalDocuments | null>(null)
const kinds = ['terms', 'privacy'] as const
const expanded = ref<'terms' | 'privacy' | null>(null)
const loading = ref(false), accepting = ref(false), loadError = ref(''), message = ref('')
let active = true
const current = () => active && session.token === token && session.epoch === epoch

async function load() {
  if (loading.value || !current()) return
  loading.value = true
  loadError.value = ''
  documents.value = null
  expanded.value = null
  try {
    const result = await api.legalDocuments()
    if (current()) documents.value = result
  } catch (e) {
    if (current()) loadError.value = errorMessage(e)
  } finally {
    if (current()) loading.value = false
  }
}
async function accept() {
  const shown = documents.value
  if (!shown || accepting.value || !current()) return
  accepting.value = true
  message.value = ''
  try {
    await api.acceptLegal({ termsVersion: shown.terms.version, privacyVersion: shown.privacy.version })
    if (current()) { active = false; emit('accepted') }
  } catch (e) {
    if (!current()) return
    if ((e as { code?: string } | null)?.code === 'LEGAL_CONSENT_REQUIRED') {
      message.value = '协议刚刚更新，请阅读新版本后再次确认。'
      await load()
    } else message.value = errorMessage(e)
  } finally {
    if (current()) accepting.value = false
  }
}
function cancel() {
  if (!current() || accepting.value) return
  active = false
  emit('cancel')
}
onMounted(load)
onUnmounted(() => { active = false })
</script>

<template>
  <view class="review">
    <view class="heading">
      请确认当前协议
    </view>
    <view class="hint">
      阅读用户协议和隐私政策后，可以继续刚才的操作。
    </view>
    <RequestState
      :loading="loading"
      :error="loadError"
      @retry="load"
    />
    <template v-if="documents">
      <view
        v-if="documents.development"
        class="hint"
      >
        开发测试文本
      </view>
      <view
        v-for="kind in kinds"
        :key="kind"
        class="document"
      >
        <button
          class="document-toggle"
          :aria-expanded="expanded === kind"
          @click="expanded = expanded === kind ? null : kind"
        >
          <text>{{ documents[kind].title }}</text>
          <text class="toggle-label">
            {{ expanded === kind ? '收起' : '阅读' }}
          </text>
        </button>
        <view class="version">
          版本 {{ documents[kind].version }}
        </view>
        <text
          v-if="expanded === kind"
          class="body"
          selectable
        >
          {{ documents[kind].body }}
        </text>
      </view>
    </template>
    <view
      v-if="message"
      class="error"
    >
      {{ message }}
    </view>
    <button
      class="primary"
      :disabled="!documents || accepting"
      :loading="accepting"
      @click="accept"
    >
      同意并继续
    </button>
    <button
      class="text-button cancel"
      :disabled="accepting"
      @click="cancel"
    >
      暂不同意，返回资料
    </button>
  </view>
</template>
<style scoped>
.review{padding:32rpx;background:#fff;border-radius:22rpx}.heading{font-size:34rpx;font-weight:650}.hint,.version{color:#65746b;font-size:25rpx;line-height:1.6}.hint{margin:16rpx 0 24rpx}.document{padding:12rpx 0 20rpx;border-top:1rpx solid #dce5de}.document-toggle{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:78rpx;padding:0;background:transparent;color:#184d39;text-align:left;font-size:30rpx}.document-toggle::after{border:0}.toggle-label{font-size:25rpx}.version{overflow-wrap:anywhere}.body{display:block;margin-top:16rpx;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75;font-size:29rpx}.review .primary{margin-top:24rpx;width:100%}.cancel{margin:12rpx auto}
</style>
