<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Decision } from './review-queue'
import { useOfficeDraft } from './office-draft'

const props = defineProps<{ decision: Decision; group: string; actor: string; name: string; saving: boolean }>()
const emit = defineEmits<{ cancel: []; submit: [decision: Decision, reason: string, clear?: () => void] }>()
const { kind, approve, applicant, label } = props.decision
const joined = kind === 'members.join', paid = kind === 'fees.review'
const needsReason = !approve && !joined
const reason = ref(''), editing = ref(needsReason)
const draft = needsReason ? useOfficeDraft(props, 'reject:' + kind + ':' + applicant.id, reason) : undefined
const count = computed(() => Array.from(reason.value).length)
const ready = computed(() => !draft || (draft.ready.value && !!reason.value.trim() && count.value <= 500))
const title = computed(() => editing.value ? '在册申请不通过' : joined ? (approve ? '通过入群' : '拒绝入群') :
  (approve ? '通过在册申请' : '确认不通过'))
const message = joined ?
  (approve ? '将成为本社群普通成员，不自动在册。' : '拒绝此次入群申请，对方不会加入本群。') :
  approve ? (paid ? '请确认收款账户已实际到账。' : '') +
    (applicant.alreadyRegistered ? '已在册，本次核准不重复占用名额，保留现有职务。' : '通过后占用 1 个正式会员名额。') :
    '不占用在册名额，保留原申请记录。' + (paid ? '此操作不会自动退款。' : '')
const action = approve ? (paid ? '已核实到账，确认通过' : '确认通过') : joined ? '确认拒绝' : '确认不通过'
function next() {
  if (props.saving || !ready.value) return
  if (editing.value) editing.value = false
  else emit('submit', props.decision, reason.value, draft?.clear)
}
</script>

<template>
  <el-dialog
    v-if="!draft || draft.ready.value"
    :model-value="true"
    :title="title"
    width="min(536px,94vw)"
    align-center
    :close-on-click-modal="false"
    :show-close="!saving"
    :close-on-press-escape="!saving"
    @update:model-value="emit('cancel')"
  >
    <div class="review-confirm">
      <div class="who">
        <span>{{ Array.from(applicant.name)[0] }}</span><strong>{{ applicant.name }}</strong>
        <small>{{ applicant.number }} · {{ label }}申请</small>
      </div>
      <template v-if="editing">
        <label for="return-note">未通过原因（必填）</label>
        <el-input
          id="return-note"
          v-model="reason"
          type="textarea"
          :rows="4"
          :disabled="!draft?.ready.value"
          maxlength="500"
          resize="vertical"
          placeholder="请说明未通过的原因，方便申请人修改后重新申请"
        />
        <div class="help">
          申请人会在小程序看到原因，可修改后重新申请。<span>{{ count }} / 500</span>
        </div>
        <el-alert
          v-if="draft?.warning.value"
          :title="draft.warning.value"
          type="warning"
          :closable="false"
        />
      </template>
      <template v-else>
        <dl>
          <dt>申请社群</dt><dd>{{ name }}</dd>
          <dt>申请时间</dt><dd>{{ applicant.time }}</dd>
          <template v-if="paid">
            <dt>申请金额</dt><dd>¥ {{ applicant.amount }}</dd>
          </template>
          <template v-if="needsReason">
            <dt>未通过原因</dt><dd>{{ reason.trim() }}</dd>
          </template>
        </dl>
        <div class="effect">
          {{ message }}
        </div>
      </template>
    </div>
    <template #footer>
      <el-button
        size="large"
        :disabled="saving"
        @click="needsReason && !editing ? editing=true : emit('cancel')"
      >
        {{ needsReason && !editing ? '上一步' : '取消' }}
      </el-button>
      <el-button
        size="large"
        :type="approve || editing ? 'primary' : 'danger'"
        :loading="saving"
        :disabled="!ready"
        @click="next"
      >
        {{ editing ? '下一步' : action }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.review-confirm { font-size:15px; line-height:1.6; color:var(--ink); overflow-wrap:anywhere; }
.who,.help { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.who { margin:4px 0 18px; }
.who strong { font-size:17px; }
.who span { width:34px; line-height:34px; text-align:center; color:var(--pine); background:var(--mint); border-radius:50%; font-weight:700; }
small,.help,dt { font-size:14px; color:var(--secondary); }
.help { margin-top:7px; justify-content:space-between; }
label { display:block; margin-bottom:8px; }
dl { display:grid; grid-template-columns:95px 1fr; row-gap:12px; }
dd { white-space:pre-wrap; margin:0; max-height:28vh; overflow-y:auto; }
.effect { margin:16px 0 4px; background:#f5f8f7; padding:13px; border-radius:6px; }
</style>
