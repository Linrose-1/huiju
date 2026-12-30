<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import DeskIcon from './DeskIcon.vue'
import ReviewDecision from './ReviewDecision.vue'
import { useReviewQueue } from './review-queue'

const props = defineProps<{
  readOnly?: boolean
  group: string; name: string; token: string; permissions: string[]; actor: string
  initial?: string; counts: Partial<Record<string,number>>; target?: string; hasMembers?: boolean; fees?: boolean
}>()
const emit = defineEmits<{ denied:[status:number]; changed:[]; count:[key:string,value:number]; members:[]; viewMember:[id?:string] }>()
const { allowed, current, joined, paid, rows, selected, more, loading, saving, target, error, notice, problem,
  full, defaultTitle, proof, proofBusy, proofRead, confirm, canApprove, load, choose, select, viewProof, decide, submit } =
    useReviewQueue(props, emit)
const proofLoaded = ref(false)
const list = ref<globalThis.HTMLElement>()
watch(proof, () => { proofLoaded.value = false })
watch(rows, () => { if (list.value) list.value.scrollTop = 0 })
const status = computed(() => paid.value ? '待核对' : '待审核')
const tip = computed(() => {
  if (props.readOnly) return '社群处于保留期，仅可查看申请，暂不能审核。'
  if (selected.value?.ownApplication) return '这是你本人的申请，请由其他有审核权限的管理员处理。'
  if (joined.value) return '通过后加入' + props.name + '，成为普通成员，不占用正式会员名额。'
  if (full.value) return '正式会员名额已满，暂不能通过。申请继续保留，名额释放或增购后可重新核对。'
  const existing = selected.value?.alreadyRegistered ? '已在册，无法退回申请。本次核准不重复占用名额，保留现有职务。' : ''
  if (paid.value) return existing + '申请金额不代表实际到账。请先查看原凭证，并在收款账户核实到账后再通过。'
  if (existing) return existing
  const title = defaultTitle.value
  return '通过后成为正式在册会员，占用 1 个名额。' + (title ?
    '将自动分配「' + title + '」作为主职。' : title === '' ? '当前未开启自动分配职务。' : '')
})

function closeProof(read = false) {
  proofRead.value = proofLoaded.value && read
  proof.value = ''
}
function brokenProof() {
  closeProof()
  problem.value = '凭证图片无法打开，请重新查看。'
}
function refresh() {
  if (!confirm.value && !proof.value && !saving.value && !loading.value) return load()
}
defineExpose({ refresh })
</script>

<template>
  <section
    v-if="current"
    class="review-desk"
    aria-label="入群与在册审核"
  >
    <div class="review-tools">
      <span v-if="fees" class="fee-shared">
        与会员管理共用同一份收费在册申请，处理一次即可。
        <button class="desk-link" :disabled="saving || loading || proofBusy" @click="emit('viewMember',selected?.id)">在会员管理中查看 ›</button>
      </span>
      <div
        v-else
        class="review-switch"
        role="group"
        aria-label="申请类型"
      >
        <button
          v-for="entry in allowed"
          :key="entry.key"
          :aria-pressed="current.key===entry.key"
          type="button"
          :disabled="saving"
          @click="entry.key!==current.key && choose(entry.key)"
        >
          {{ entry.label }}<span>{{ counts[entry.key] ?? '—' }}</span>
        </button>
      </div>
      <button
        v-if="target"
        class="desk-link"
        type="button"
        :disabled="saving"
        @click="choose(current.key)"
      >
        查看该类全部申请
      </button>
      <span v-else>按申请时间排序 · 最新在前</span>
    </div>

    <el-alert
      v-if="notice"
      type="success"
      :title="notice"
      class="notice"
      show-icon
      @close="notice=''"
    />
    <div class="review-layout">
      <article class="desk-card review-queue">
        <header>
          <h3>{{ status }}申请</h3>
          <span>{{ target ? '指定申请' : '共 ' + (counts[current.key] ?? '—') + ' 条' }}</span>
        </header>
        <div
          ref="list"
          class="review-list"
          :aria-busy="loading"
        >
          <button
            v-for="row in rows"
            :key="row.id"
            class="review-row"
            type="button"
            :disabled="saving"
            :aria-pressed="selected===row"
            @click="selected!==row && select(row)"
          >
            <span class="portrait">{{ Array.from(row.name)[0] }}</span>
            <span class="applicant"><b>{{ row.name }}</b><small>{{ row.number }}</small></span>
            <time>{{ row.time.slice(5) }}</time><DeskIcon name="right" />
          </button>
          <div
            class="review-end"
            role="status"
          >
            <span v-if="loading">{{ rows.length ? '正在加载更多…' : '正在加载申请…' }}</span>
            <template v-else-if="error">
              <span class="issue">{{ error }}</span>
              <button
                type="button"
                class="desk-link"
                @click="load(!!rows.length)"
              >
                重试加载
              </button>
            </template>
            <button
              v-else-if="more"
              class="desk-link"
              type="button"
              :disabled="saving"
              @click="load(true)"
            >
              加载更多申请
            </button>
            <span v-else-if="!rows.length">{{ target ? '未找到该待审申请' : '当前没有待处理的申请' }}</span>
            <span v-else-if="!target">已显示全部申请</span>
          </div>
        </div>
      </article>

      <article class="desk-card review-detail">
        <template v-if="selected">
          <header>
            <h3>{{ current.label }}申请</h3><span class="review-status" :class="{pending:fees}">{{ status }}</span>
          </header>
          <div class="review-main">
            <div class="who">
              <span class="portrait">{{ Array.from(selected.name)[0] }}</span>
              <div><h2>{{ selected.name }}</h2><small>平台用户编号&emsp;{{ selected.number }}</small></div>
            </div>
            <dl>
              <dt>申请社群</dt><dd>{{ name }}</dd>
              <dt>申请时间</dt><dd>{{ selected.time }}</dd>
              <template v-if="joined">
                <dt>申请来源</dt><dd>{{ selected.source }}</dd>
              </template>
              <template v-else-if="paid">
                <dt>申请金额</dt><dd><b>¥ {{ selected.amount }}</b></dd>
              </template>
              <template v-else>
                <dt>申请方式</dt><dd>免费入会</dd>
              </template>
            </dl>
            <button
              v-if="paid"
              class="review-proof"
              type="button"
              :disabled="saving || proofBusy"
              @click="viewProof"
            >
              <DeskIcon name="badge" /><span><b>缴费凭证</b><small>申请人上传 · 1 张</small></span>
              <span>{{ proofBusy ? '读取中…' : proofRead ? '再次查看' : '查看凭证' }}<DeskIcon name="right" /></span>
            </button>
            <p
              v-if="problem"
              class="issue"
              role="alert"
            >
              {{ problem }}
            </p>
            <div
              class="review-tip"
              :class="{full}"
            >
              <DeskIcon name="info" />{{ tip }}
            </div>
          </div>
          <footer>
            <button
              type="button"
              class="reject"
              :disabled="readOnly || saving || proofBusy || selected.alreadyRegistered || selected.ownApplication"
              @click="decide(false)"
            >
              {{ joined ? '拒绝入群' : '不通过' }}
            </button>
            <button
              type="button"
              class="approve"
              :disabled="readOnly || !canApprove || saving || proofBusy"
              @click="decide(true)"
            >
              {{ joined ? '通过入群' : paid ? '核对并通过' : '通过在册申请' }}
            </button>
          </footer>
        </template>
        <div
          v-else
          class="review-empty"
        >
          <template v-if="problem || error">
            <p>{{ problem || '申请加载失败，请重试' }}</p>
            <button
              type="button"
              class="desk-link"
              @click="refresh"
            >
              刷新申请
            </button>
          </template>
          <span v-else-if="loading">正在加载申请…</span>
          <template v-else-if="target">
            <h3>这条申请已处理或状态已变化</h3>
            <button
              type="button"
              class="desk-link"
              @click="choose(current.key)"
            >
              查看该类全部申请
            </button>
          </template>
          <template v-else>
            <DeskIcon name="check" /><h3>这一类申请已处理完</h3>
            <span v-if="allowed.length>1">可切换其他类型继续处理。</span>
            <button
              v-if="hasMembers"
              type="button"
              class="desk-link"
              @click="emit('members')"
            >
              查看会员名单
            </button>
          </template>
        </div>
      </article>
    </div>
    <ReviewDecision
      v-if="confirm"
      :decision="confirm"
      :group="group"
      :actor="actor"
      :name="name"
      :saving="saving"
      @cancel="!saving && (confirm=undefined)"
      @submit="submit"
    />
    <el-dialog
      v-if="proof && selected && paid"
      :model-value="true"
      title="查看缴费凭证"
      align-center
      width="min(660px,94vw)"
      @update:model-value="closeProof()"
    >
      <div class="proof-details">
        <b>{{ selected.name }}</b>&emsp;{{ selected.number }} · 申请金额 ¥ {{ selected.amount }}
        <img
          :src="proof"
          alt="申请人上传的缴费凭证"
          @load="proofLoaded=true"
          @error="brokenProof"
        >
        凭证限获授权的审核人查看。请在收款账户另行核实到账。
      </div>
      <template #footer>
        <el-button
          size="large"
          type="primary"
          :disabled="!proofLoaded"
          @click="closeProof(true)"
        >
          返回核对
        </el-button>
      </template>
    </el-dialog>
  </section>
  <p v-else>
    当前没有入群与在册审核权限
  </p>
</template>

<style scoped src="./review-desk.css"></style>
