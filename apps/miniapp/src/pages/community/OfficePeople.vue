<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { api, errorMessage } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
import { useSessionStore } from '@/stores/session'
import TitleAssignment from './TitleAssignment.vue'

const props = defineProps<{readOnly?:boolean;
  group:string; name:string; permissions:string[]; bottom:number; mode:string; target:string
  section:string; search?:string; qualification?:string
}>()
const emit = defineEmits<{
  (event:'open', mode:string, target?:string, section?:string):void
  (event:'filter', search:string, qualification:string):void
}>()
const session = useSessionStore()
const sections = ['members.list','members.profile','members.register','members.revoke','members.remove'] as const
type Section = typeof sections[number]
type Qualification = 'registered' | 'ordinary' | ''
const section = computed(() => sections.find(s => s === (props.section || 'members.list') && props.permissions.includes(s)))
const can = (key:string) => props.permissions.includes('members.' + key)
const detail = computed(() => props.mode === 'person')
const titleMode = computed(() => ['titles','batch','edit'].includes(props.mode))
const filterable = computed(() => section.value === 'members.list' || section.value === 'members.profile')
// 只有某一项资格办理权限时，上方名单并不包括所有可调职的在册会员。
const assignmentEntry = computed(() => !can('title') ? undefined : filterable.value
  ? { mode:'batch', label:'批量设置职务' } : { mode:'titles', label:'调整会员职务' })
const actionLabel = computed(() => section.value === 'members.revoke' ? '可撤销在册的会员'
  : section.value === 'members.register' ? '可认定在册的普通成员'
  : section.value === 'members.remove' ? '可移出的普通成员' : '本群成员')

// 资料和联系方式列按权限变化。按列名读取，避免错把平台编号当作会员编号。
function readMember(row:OfficeTypes['WorkRow'], columns:string[], source:Section) {
  const cell = (column:string) => row.cells[columns.indexOf(column)] || ''
  const name = cell('名称') || '会员'
  const registered = cell('资格') === '正式在册'
  const profile = detail.value && source === 'members.profile' && can('profile')
  return {
    id:row.id, name, initial:Array.from(name)[0], number:cell('会员编号'), registered,
    titles:registered && (source === 'members.list' || source === 'members.profile') ? row.titles ?? [] : undefined,
    account:profile ? cell('用户编号') : '', industry:profile ? cell('行业') : '',
    phone:detail.value && can('contact') ? cell('绑定电话') : '',
  }
}
const items = ref<ReturnType<typeof readMember>[]>([])
const person = computed(() => items.value[0])
const total = ref<number>(), registered = ref<number>()
const criteria = computed(() => [
  { id:'', text:'全部', count:total.value },
  { id:'registered', text:'正式在册', count:registered.value },
  { id:'ordinary', text:'普通成员', count:total.value === undefined || registered.value === undefined ? undefined : total.value - registered.value },
] as const)
const input = ref(''), keyword = ref(''), activeQualification = ref<Qualification>('')
const busy = ref(false), saving = ref(false), more = ref(false), error = ref(''), notice = ref('')
let turn = 0, offset = 0
let searchTimer:ReturnType<typeof globalThis.setTimeout> | undefined
function resetRows() {
  offset = 0
  items.value = []
  more.value = false
  total.value = registered.value = undefined
}
async function load(append=false) {
  if (titleMode.value || saving.value || (append && (busy.value || !more.value || detail.value))) return
  const id = ++turn
  if (!append) resetRows()
  const area = section.value
  if (!area || !props.group || (detail.value && !props.target)) return
  const source = detail.value && filterable.value && can('profile') ? 'members.profile' : area
  busy.value = true
  error.value = notice.value = ''
  try {
    const page = await api.officeWork(props.group, {
      section:source, offset, limit:detail.value ? 1 : 20,
      ...(detail.value ? {target:props.target} : {search:keyword.value || undefined, qualification:activeQualification.value || undefined}),
    })
    if (turn !== id) return
    offset += page.items.length
    const members = page.items.filter(row => !detail.value || row.id === props.target)
    for (const row of members) {
      if (!items.value.some(current => current.id === row.id)) items.value.push(readMember(row,page.columns,source))
    }
    more.value = page.hasMore && !!page.items.length
    total.value = page.total
    registered.value = page.registered
  } catch (e) {
    if (turn !== id) return
    const status = (e as {status?:number}).status
    if (status === 401 || status === 403) clearRestricted()
    error.value = errorMessage(e)
  } finally {
    if (turn === id) busy.value = false
  }
}
function applyFilter(next:Qualification=activeQualification.value) {
  globalThis.clearTimeout(searchTimer)
  const value = input.value.trim()
  if (next === activeQualification.value && value === keyword.value) return
  keyword.value = value
  activeQualification.value = next
  emit('filter',value,next)
  void load()
}
function typeSearch(event:unknown) {
  const inputEvent = event as {detail?:{value:string};target?:{value?:string}}
  input.value = inputEvent.detail?.value ?? inputEvent.target?.value ?? ''
  globalThis.clearTimeout(searchTimer)
  searchTimer = globalThis.setTimeout(() => applyFilter(),320)
}
function clearSearch() {
  input.value = ''
  applyFilter()
}
function openTitles(mode:string,target?:string) {
  emit('open',mode,target)
}
function saved(count:number) {
  uni.showToast({title:'已更新 ' + count + ' 人的职务',icon:'none'})
  uni.navigateBack()
}
const operations = {
  register:['确认认定在册？','将成为本社群的正式在册会员，并占用一个在册名额。','已认定在册'],
  revoke:['确认撤销在册资格？','将释放在册名额，当前职务转入历史。重新入会不会自动恢复原职务。','已撤销在册资格'],
  remove:['确认移出社群？','此人将退出本社群，重新加入时需按社群规则办理。','已移出社群'],
}
async function change(action:keyof typeof operations) {
  const member = person.value
  if (props.readOnly || !detail.value || !member || busy.value || saving.value || !can(action) || member.registered !== (action === 'revoke')) return
  const id = turn, group = props.group
  const [title,description,success] = operations[action]
  saving.value = true
  notice.value = ''
  try {
    const consent = await uni.showModal({title,content:props.name+'\n'+member.name+' · '+member.number+'\n'+description,
      cancelText:'取消',confirmText:'确认'})
    if (!consent.confirm || turn !== id) return
    await api.officeAct(group,{action,target:member.id})
    if (turn !== id) return
    resetRows()
    uni.showToast({title:success,icon:'none'})
    uni.navigateBack()
  } catch (e) {
    if (turn !== id) return
    const failure = e as {status?:number}
    if (failure.status === 401 || failure.status === 403) {
      clearRestricted()
      error.value = errorMessage(e)
    } else if (!failure.status || failure.status >= 500 || failure.status === 409) {
      resetRows()
      error.value = failure.status && failure.status < 500 ? errorMessage(e) : '处理结果未确认，请重新查看会员状态后再操作'
    } else notice.value = errorMessage(e)
  } finally {
    if (turn === id) saving.value = false
  }
}
function stop() {
  turn++
  globalThis.clearTimeout(searchTimer)
  resetRows()
  busy.value = saving.value = false
  error.value = notice.value = ''
}
function clearRestricted() {
  stop()
  input.value = keyword.value = activeQualification.value = ''
  emit('filter','','')
}
watch([() => props.group,() => props.mode,() => props.target,() => props.section,() => props.permissions.join(',')],() => {
  stop()
  input.value = keyword.value = props.search || ''
  activeQualification.value = filterable.value && (props.qualification === 'registered' || props.qualification === 'ordinary') ? props.qualification : ''
  void load()
},{ immediate:true })
watch(() => session.epoch, clearRestricted, {flush:'sync'})
watch(() => props.bottom,() => { if (!error.value) void load(true) })
onUnmounted(stop)
</script>

<template>
  <TitleAssignment
    v-if="titleMode && can('title')"
    :read-only="readOnly"
    :group="group"
    :name="name"
    :bottom="bottom"
    :mode="mode"
    :target="target"
    @open="openTitles"
    @saved="saved"
  />
  <view v-else-if="titleMode || !section" class="people-tail">当前没有这项管理权限</view>
  <view v-else class="people">
    <template v-if="!detail">
      <view class="people-line search-box">
        <image class="search-icon" src="/static/self-ui/search.png" />
        <input class="search-input" :value="input" placeholder="搜索姓名或会员编号" placeholder-style="color:#616d7d"
          :maxlength="60" confirm-type="search" @input="typeSearch" @confirm="applyFilter()" />
        <button v-if="input" class="people-btn clear" aria-label="清空搜索" @click="clearSearch">×</button>
      </view>
      <view v-if="filterable" class="people-line filters">
        <button v-for="criterion in criteria" :key="criterion.id" class="people-btn filter"
          :class="{active:activeQualification === criterion.id}" @click="applyFilter(criterion.id)">
          {{ criterion.text }}<text v-if="criterion.count !== undefined" class="filter-number">{{ criterion.count }}</text>
        </button>
      </view>
      <view class="people-heading">
        <text>{{ actionLabel }}</text>
        <button
          v-if="assignmentEntry"
          :class="{'is-locked':readOnly && assignmentEntry.mode==='batch'}"
          :disabled="readOnly && assignmentEntry.mode==='batch'"
          class="people-btn people-next"
          @click="emit('open',assignmentEntry.mode)"
        >
          {{ assignmentEntry.label }}<image class="people-arrow" src="/static/self-ui/right.png" />
        </button>
      </view>
      <view v-if="items.length" class="people-card">
        <button v-for="(item,index) in items" :key="item.id" class="people-btn people-person" :class="{'people-rule':index>0}"
          hover-class="people-btn-hover" @click="emit('open','person',item.id,section)">
          <text class="people-portrait">{{ item.initial }}</text>
          <view class="people-info">
            <view class="people-heading row-heading">
              <text class="people-name">{{ item.name }}</text>
              <text class="people-badge" :class="{formal:item.registered}">{{ item.registered ? '正式在册' : '普通成员' }}</text>
            </view>
            <view class="people-secondary">会员编号 {{ item.number }}</view>
            <view v-if="item.titles?.length" class="people-main">{{ item.titles[0] }}</view>
            <view v-else-if="item.registered && item.titles" class="people-extra">暂无可见职务</view>
            <view v-if="item.titles && item.titles.length>1" class="people-extra">兼任 {{ item.titles.slice(1).join('、') }}</view>
          </view>
          <image class="people-arrow row-arrow" src="/static/self-ui/right.png" />
        </button>
      </view>
    </template>
    <template v-else-if="person">
      <view class="people-card">
        <view class="people-person header">
          <text class="people-portrait">{{ person.initial }}</text>
          <view class="people-info">
            <view class="people-name">{{ person.name }}</view>
            <view class="people-secondary">会员编号 {{ person.number }}</view>
          </view>
          <text class="people-badge" :class="{formal:person.registered}">{{ person.registered ? '正式在册' : '普通成员' }}</text>
        </view>
      </view>
      <view v-if="person.registered && (person.titles || can('title'))" class="people-card detail-block">
        <view class="people-heading">
          <text>本社群职务</text>
          <button
            v-if="can('title')"
            class="people-btn people-next"
            :class="{'is-locked':readOnly}"
            :disabled="readOnly || saving"
            @click="emit('open','edit',person.id)"
          >
            设置职务<image class="people-arrow" src="/static/self-ui/right.png" />
          </button>
        </view>
        <view v-if="person.titles" class="people-rule fields">
          <view class="people-pair"><text class="people-label">主要职务</text><text class="people-value">{{ person.titles[0] || '暂无可见职务' }}</text></view>
          <view v-if="person.titles.length>1" class="people-pair"><text class="people-label">兼任职务</text><text class="people-value">{{ person.titles.slice(1).join('、') }}</text></view>
        </view>
      </view>
      <view v-if="person.account || person.industry || person.phone" class="people-card detail-block">
        <view class="people-heading">会员资料</view>
        <view class="people-rule fields">
          <view v-if="person.account" class="people-pair"><text class="people-label">用户编号</text><text class="people-value">{{ person.account }}</text></view>
          <view v-if="person.industry" class="people-pair"><text class="people-label">行业</text><text class="people-value">{{ person.industry }}</text></view>
          <view v-if="person.phone" class="people-pair"><text class="people-label">绑定电话</text><text class="people-value">{{ person.phone }}</text></view>
        </view>
      </view>
      <view class="people-card detail-block">
        <view class="people-heading">在册资格</view>
        <view class="people-rule fields">
          <view class="people-pair"><text class="people-label">当前状态</text><text>{{ person.registered ? '正式在册' : '普通成员' }}</text></view>
          <button
            v-if="person.registered && can('revoke')"
            class="people-btn people-next revoke"
            :class="{'is-locked':readOnly}"
            :disabled="readOnly || saving"
            @click="change('revoke')"
          >
            撤销在册资格<image class="people-arrow" src="/static/self-ui/right.png" />
          </button>
          <template v-else-if="!person.registered && can('register')">
            <view v-if="can('title') && !readOnly" class="people-secondary">认定为正式在册会员后，可以为其设置职务。</view>
            <button
              class="people-btn people-action filled register"
              :class="{'is-locked':readOnly}"
              :disabled="readOnly || saving"
              @click="change('register')"
            >
              认定在册
            </button>
          </template>
        </view>
      </view>
      <button
        v-if="!person.registered && can('remove')"
        class="people-btn people-heading remove"
        :class="{'is-locked':readOnly}"
        :disabled="readOnly || saving"
        @click="change('remove')"
      >
        移出社群<image class="people-arrow" src="/static/self-ui/right.png" />
      </button>
      <view v-if="notice" class="people-error">{{ notice }}</view>
    </template>
    <template v-if="error">
      <view class="people-error">{{ error }}</view>
      <button class="people-btn people-retry" @click="load(!!items.length)">重新加载</button>
    </template>
    <view v-else-if="busy" class="people-tail">{{ items.length ? '正在加载更多…' : '正在加载…' }}</view>
    <view v-else-if="!items.length" class="people-tail">
      {{ detail ? '当前会员状态已变化或已不在此名单中，请返回刷新' : keyword || activeQualification ? '未找到符合条件的成员' : '暂无成员' }}
    </view>
    <view v-else-if="!detail && !more" class="people-tail">已显示全部成员</view>
  </view>
</template>

<style scoped>
@import './people-base.css';
.people-btn.is-locked { color:#616d7d; background:transparent }
.search-box { min-height: 76rpx; padding: 0 18rpx; background: #fff; border: 1rpx solid #d9e0dd; border-radius: 14rpx }
.search-icon { width: 34rpx; height: 34rpx; flex: none }
.search-input { flex: 1; min-width: 0; height: 74rpx; font-size: 27rpx }
.clear { min-width: 64rpx; text-align: center; font-size: 35rpx; color: #616d7d }
.filters { padding-top: 20rpx; gap: 8rpx }
.filter { flex: 1.25; padding: 14rpx 0; color: #616d7d; font-size: 26rpx; text-align: center; border-radius: 12rpx }
.filter-number { margin-left: 8rpx }
.filter:first-child { flex: 1 }
.filter.active { color: #15533f; background: #edf5f1; font-weight: 650 }
.row-heading { min-height: 0; align-items: flex-start }
.row-arrow { margin-top: 10rpx }
.detail-block { margin-top: 26rpx }
.fields { padding: 10rpx 0 18rpx }
.revoke { justify-content: flex-end; width: 100% }
.register { width: 100%; margin: 20rpx 0 6rpx }
.remove { margin-top: 26rpx; background: #fff; padding: 0 26rpx; border: 1rpx solid #ecefeb; width: 100%; border-radius: 18rpx; min-height: 106rpx; color: #172832; font-size: 28rpx; font-weight: 500 }
</style>
