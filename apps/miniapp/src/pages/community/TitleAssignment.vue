<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { api as client, errorMessage } from '@/services/api'
import { API_BASE_URL } from '@/services/api/environment'
import type { OfficeTypes } from '@/services/api/types'
import { useSessionStore } from '@/stores/session'

const props = defineProps<{readOnly?:boolean; group:string;name:string;bottom:number;mode:string;target:string}>()
const emit = defineEmits<{
  (event:'open', mode:string, target?:string):void
  (event:'saved', count:number):void
}>()
type Person = OfficeTypes['TitleMember']
type Title = OfficeTypes['TitleName']
const session = useSessionStore()
const batch = computed(() => props.mode === 'batch')
const rows = ref<Person[]>([]), picked = ref<Person[]>([]), shortName = ref('')
const catalog = ref<OfficeTypes['TitleItem'][]>([]), selected = ref<Title[]>([])
const selectedIds = computed(() => selected.value.map(t => t.id))
const options = computed(() => catalog.value.filter(t => t.active && !selectedIds.value.includes(t.id)))
const pickedIds = computed(() => picked.value.map(p => p.memberId))
const solo = computed(() => picked.value.length === 1 ? picked.value[0] : undefined)
const editing = ref(false), confirming = ref(false), saving = ref(false), busy = ref(false)
const canClear = ref(false), stale = ref(false), more = ref(false), ready = ref(false)
const error = ref(''), warning = ref('')
const allowSave = computed(() => !props.readOnly && editing.value && ready.value && !busy.value && !stale.value && !saving.value &&
  (selected.value.length > 0 || canClear.value))
const summary = computed(() => selected.value.map((t,i) => (i ? '兼任 ' : '主要 ') + t.name).join('、') || '清空全部当前职务')
let turn = 0, version = 0, rosterOffset = 0, catalogOffset = 0, rosterMore = false

// 只存职务 ID。对象、角色目录版本、每位会员的职务修订号全部吻合才可恢复。
function draftKey() {
  const owner = session.member?.id
  if (!owner || !props.group || !picked.value.length || !API_BASE_URL) return ''
  const targets = picked.value.map(p => p.memberId + '.' + p.revision).sort().join(',')
  return ['huiju:office-titles',API_BASE_URL,owner,props.group,props.mode,version,targets].join(':')
}
function writeDraft(clear=false) {
  const key = draftKey()
  if (!key) { if (!clear) warning.value = '本机未保存草稿，请勿离开本页'; return }
  try {
    if (clear) uni.removeStorageSync(key)
    else uni.setStorageSync(key,{ ids:selectedIds.value })
    warning.value = ''
  } catch { warning.value = clear ? '本机未能清除草稿' : '本机未保存草稿，请勿离开本页' }
}
async function restore(id:number) {
  const key = draftKey()
  if (!key) return
  try {
    const ids:unknown = uni.getStorageSync(key)?.ids
    if (!Array.isArray(ids) || ids.length > 100 || ids.some(v => typeof v !== 'string') || new Set(ids).size !== ids.length) return
    const answer = await uni.showModal({ title:'恢复未保存的职务？', content:props.name + ' · ' +
      (solo.value ? solo.value.name + '（' + solo.value.number + '）' : '已选 ' + picked.value.length + ' 人') +
      '\n恢复后仍需确认保存。', confirmText:'恢复', cancelText:'放弃' })
    if (id !== turn) return
    if (!answer.confirm) { if (answer.cancel) writeDraft(true); return }
    const find = (key:string) => catalog.value.find(t => t.active && t.id === key)
    while (more.value && ids.some(key => !find(key))) {
      await nextCatalog(id)
      if (turn !== id || stale.value) return
    }
    const options = ids.map(key => find(key)).filter((item):item is OfficeTypes['TitleItem'] => !!item)
    if (options.length !== ids.length) { warning.value = '部分职务已停用，请重新选择'; return }
    selected.value = options
    canClear.value = !ids.length
  } catch { if (turn === id) warning.value = '暂时无法恢复草稿，请核对后重新选择' }
}
function reset() {
  turn++
  version = rosterOffset = catalogOffset = 0
  rows.value = []; catalog.value = []; picked.value = []; selected.value = []
  shortName.value = error.value = warning.value = ''
  rosterMore = busy.value = more.value = ready.value = editing.value = confirming.value = false
  saving.value = canClear.value = stale.value = false
}
function invalid(message:string) {
  stale.value = true
  more.value = false
  error.value = message
}
function failure(e:unknown) {
  const status = (e as {status?:number}).status
  if (status === 403 || status === 401) { reset(); invalid(errorMessage(e)) }
  else if (status === 409 || status === 404) invalid(errorMessage(e))
  else error.value = errorMessage(e)
}
async function nextCatalog(id:number) {
  const page = await client.titleCatalog(props.group,catalogOffset)
  if (turn !== id) return
  if (page.settings.version !== version) { invalid('职务名称已变更，请刷新后重新选择'); return }
  catalogOffset += page.items.length
  catalog.value.push(...page.items.filter(t => !catalog.value.some(item => item.id === t.id)))
  more.value = page.hasMore && !!page.items.length
}
async function load(append=false) {
  if (!props.group || saving.value || busy.value || confirming.value || (append && !more.value)) return
  if (!append && !editing.value) reset()
  busy.value = true
  error.value = ''
  const id = ++turn
  try {
    if (!editing.value) {
      const single = props.mode === 'edit'
      if (single && !props.target) { invalid('未找到当前会员，请返回名单'); return }
      const page = await client.titleRoster(props.group,rosterOffset,single ? props.target : undefined)
      if (turn !== id) return
      if (append && version !== page.version) { invalid('职务名称已变更，请刷新后重新选择'); return }
      version = page.version
      shortName.value = page.shortName || props.name
      rosterOffset += page.items.length
      rows.value.push(...page.items.filter(p => !rows.value.some(r => r.memberId === p.memberId)))
      rosterMore = more.value = page.hasMore && !!page.items.length
      if (!single) { ready.value = true; return }
      const target = rows.value.find(p => p.memberId === props.target)
      if (!target) { invalid('该会员已不在可调整的在册名单中'); return }
      picked.value = [target]
      start()
    }
    if (!append) { catalogOffset = 0; catalog.value = []; more.value = false }
    await nextCatalog(id)
    if (id !== turn || stale.value) return
    if (!append) await restore(id)
    if (id === turn) ready.value = !stale.value
  } catch (e) {
    if (turn === id) failure(e)
  } finally {
    if (turn === id) busy.value = false
  }
}
function pick(person:Person) {
  if (busy.value || stale.value || editing.value || !batch.value) return
  warning.value = ''
  if (pickedIds.value.includes(person.memberId)) picked.value = picked.value.filter(p => p.memberId !== person.memberId)
  else if (picked.value.length < 100) picked.value.push(person)
  else warning.value = '每次最多选择 100 人'
}
function start() {
  selected.value = solo.value ? [...solo.value.titles] : []
  editing.value = true
  error.value = warning.value = ''
  catalog.value = []
  more.value = ready.value = canClear.value = false
}
function startBatch() {
  if (!picked.value.length || busy.value || editing.value || stale.value || !batch.value) return
  start()
  uni.pageScrollTo({scrollTop:0,duration:0})
  void load()
}
function back() {
  if (saving.value) return
  if (!batch.value || !editing.value) { uni.navigateBack(); return }
  turn++
  busy.value = editing.value = confirming.value = false
  ready.value = true
  more.value = rosterMore
  catalog.value = []
  error.value = warning.value = ''
  if (stale.value) void load()
  uni.pageScrollTo({scrollTop:0,duration:0})
}
function select(title:Title,primary=false) {
  if (!editing.value || !ready.value || saving.value || stale.value || confirming.value || busy.value) return
  const rest = selected.value.filter(t => t.id !== title.id)
  if (rest.length !== selected.value.length) selected.value = primary ? [title,...rest] : rest
  else if (selected.value.length >= 100) { warning.value = '每次最多选择 100 项职务'; return }
  else if (options.value.some(t => t.id === title.id)) selected.value = primary ? [title,...rest] : [...rest,title]
  else return
  canClear.value = !selected.value.length
  writeDraft()
}
function clearAll() {
  if (!editing.value || !ready.value || busy.value || saving.value || stale.value || confirming.value) return
  selected.value = []
  canClear.value = true
  writeDraft()
}
function preview() {
  if (allowSave.value && picked.value.length) confirming.value = true
}
async function save() {
  if (!confirming.value || !allowSave.value || !picked.value.length) return
  const id = turn
  saving.value = true
  error.value = ''
  try {
    await client.titleAssign(props.group,{ version,ids:selectedIds.value,
      targets:picked.value.map(({ memberId,revision }) => ({ memberId,revision })) })
    if (id !== turn) return
    writeDraft(true)
    confirming.value = editing.value = false
    const count = picked.value.length
    reset()
    emit('saved',count)
  } catch (e) {
    if (turn !== id) return
    confirming.value = false
    const status = (e as {status?:number}).status
    if (!status || status >= 500) invalid('保存结果未确认，请重新加载核对当前职务后再操作。')
    else failure(e)
  } finally { if (turn === id) saving.value = false }
}
function retry() {
  if (stale.value) reset()
  void load(more.value && ready.value)
}
watch([() => props.group,() => props.mode,() => props.target],() => { reset(); void load() },{immediate:true})
watch(() => props.bottom,() => { if (!error.value) void load(true) })
watch(() => session.epoch, reset,{flush:'sync'})
onUnmounted(reset)
</script>
<template>
  <view class="people" :class="{ docked:batch || editing }">
    <template v-if="editing">
      <view v-if="solo" class="people-card">
        <view class="people-person header">
          <text class="people-portrait">{{ solo.name.slice(0,1) }}</text>
          <view class="people-info">
            <view class="people-name">{{ solo.name }}</view>
            <view class="people-secondary">会员编号 {{ solo.number }}</view>
          </view>
          <text class="people-badge formal">正式在册</text>
        </view>
      </view>
      <view v-else class="people-card batch-info">
        <view class="people-name">已选 {{ picked.length }} 名在册会员</view>
        <view class="people-secondary">统一替换这些会员的当前职务，保存前可逐一核对。</view>
      </view>
      <view class="people-heading heading-space">
        <text>已选职务</text><text class="people-secondary">{{ selected.length }} 项</text>
      </view>
      <view class="people-card">
        <view v-for="(title,index) in selected" :key="title.id" class="people-line title-row" :class="{'people-rule':index>0}">
          <text class="people-badge" :class="{main:index===0}">{{ index ? '兼任' : '主要' }}</text>
          <text class="people-info people-name">{{ title.name }}</text>
          <button v-if="index" class="people-btn people-next" :disabled="saving || busy || stale" @click="select(title,true)">设为主要</button>
          <button class="people-btn erase" :disabled="saving || busy || stale" @click="select(title)">移除</button>
        </view>
        <view v-if="!selected.length" class="people-line empty-titles">
          <text class="people-secondary people-info">{{ canClear ? '保存后会清空当前职务' : '请从下方添加职务' }}</text>
          <button v-if="!solo && !canClear" class="people-btn people-next" :disabled="busy || saving || stale" @click="clearAll">清空职务</button>
        </view>
      </view>
      <view v-if="selected.length>1" class="people-secondary explain">改设主要职务后，原主要职务转为兼任。</view>
      <template v-if="ready">
        <view class="people-heading heading-space"><text>添加职务</text><text class="people-secondary">可多选</text></view>
        <view class="options">
          <button v-for="option in options" :key="option.id" class="people-btn people-action add"
            :disabled="busy || saving || stale" @click="select(option)">
            <text class="plus">＋</text><text>{{ option.name }}</text>
          </button>
        </view>
        <view v-if="!options.length && !more" class="people-secondary">暂无其他可选职务</view>
        <view class="people-line people-secondary explain">
          <image class="people-arrow" src="/static/self-ui/info.png" />职务名称由社群在电脑后台维护。
        </view>
      </template>
    </template>
    <template v-else-if="mode !== 'edit'">
      <view class="people-heading">
        <text>{{ readOnly ? '在册会员职务' : batch ? '选择有权调整的在册会员' : '选择一名在册会员' }}</text>
        <button
          v-if="!batch"
          :class="{'is-locked':readOnly}"
          :disabled="readOnly"
          class="people-btn people-next"
          @click="emit('open','batch')"
        >
          批量设置职务<image class="people-arrow" src="/static/self-ui/right.png" />
        </button>
      </view>
      <view v-if="!batch && !readOnly" class="people-secondary intro">仅显示你有权调整职务的会员。</view>
      <view v-if="rows.length" class="people-card">
        <button
          v-for="(person,index) in rows"
          :key="person.memberId"
          class="people-btn people-person"
          :class="{'people-rule':index>0, 'batch-row':batch, 'is-locked':readOnly}"
          :disabled="readOnly || stale"
          hover-class="people-btn-hover"
          @click="batch ? pick(person) : emit('open','edit',person.memberId)"
        >
          <text v-if="!batch" class="people-portrait">{{ person.name.slice(0,1) }}</text>
          <view class="people-info">
            <view class="people-name">{{ person.name }}</view>
            <view class="people-secondary">会员编号 {{ person.number }}</view>
            <template v-if="!batch">
              <view v-if="!person.titles.length" class="people-extra">未设置职务</view>
              <view v-for="(title,idx) in person.titles" :key="title.id" :class="idx ? 'people-extra' : 'people-main'">
                {{ idx ? '兼任 ' : '' }}{{ shortName }}·{{ title.name }}
              </view>
            </template>
          </view>
          <view v-if="batch" class="tick" :class="{checked:pickedIds.includes(person.memberId)}">
            {{ pickedIds.includes(person.memberId) ? '✓' : '' }}
          </view>
          <view v-else-if="!readOnly" class="people-next single-next">调整职务<image class="people-arrow" src="/static/self-ui/right.png" /></view>
        </button>
      </view>
    </template>
    <view v-if="warning" class="people-error">{{ warning }}</view>
    <template v-if="error">
      <view class="people-error">{{ error }}</view>
      <button class="people-btn people-retry" :disabled="busy || saving" @click="retry">重新加载</button>
    </template>
    <view v-else-if="busy" class="people-tail">{{ ready ? '正在加载更多…' : '正在加载…' }}</view>
    <button v-else-if="more" class="people-btn people-retry" @click="load(true)">{{ editing ? '更多职务' : '更多在册会员' }}</button>
    <view v-else-if="!editing && ready" class="people-tail">{{ rows.length ? '已显示全部在册会员' : '暂无可调整职务的在册会员' }}</view>
    <view v-if="editing || batch" class="people-line dock">
      <button class="people-btn people-action cancel" :disabled="saving" @click="back">{{ batch && editing ? '重新选人' : '取消' }}</button>
      <button v-if="editing" class="people-btn people-action filled people-info" :class="{muted:!allowSave}"
        :disabled="!allowSave" @click="preview">保存职务</button>
      <button v-else class="people-btn people-action filled people-info" :class="{muted:!picked.length || stale}"
        :disabled="busy || !picked.length || stale" @click="startBatch">设置职务（{{ picked.length }}）</button>
    </view>
    <view v-if="confirming" class="dialog-cover">
      <view class="dialog">
        <view class="dialog-title">{{ selected.length ? '确认调整职务？' : '确认清空全部职务？' }}</view>
        <view class="people-secondary dialog-group">{{ name }}</view>
        <scroll-view scroll-y class="dialog-scroll" :aria-label="summary">
          <view v-if="!solo" class="people-name">已选 {{ picked.length }} 人</view>
          <view v-for="member in picked" :key="member.memberId" class="dialog-name">{{ member.name }} · {{ member.number }}</view>
          <view class="people-rule heading-space">
            <template v-if="selected.length">
              <view v-for="(title,index) in selected" :key="title.id" class="people-pair">
                <text class="people-label">{{ index ? '兼任职务' : '主要职务' }}</text>
                <text class="people-value">{{ title.name }}</text>
              </view>
            </template>
            <view v-else class="people-error">将清空所选会员在本社群的全部当前职务。</view>
          </view>
        </scroll-view>
        <view class="people-secondary explain">此次调整不改变在册资格、管理权限和会费。</view>
        <view class="people-line decision">
          <button class="people-btn people-action people-info" :disabled="saving" @click="confirming=false">返回修改</button>
          <button class="people-btn people-action filled people-info" :disabled="saving" @click="save">{{ saving ? '保存中…' : selected.length ? '确认保存' : '确认清空' }}</button>
        </view>
      </view>
    </view>
  </view>
</template>
<style scoped>
@import './people-base.css';
.people-next.is-locked { color:#616d7d }
.people-person.is-locked { opacity:1; background:transparent; color:#172832 }
.docked { padding-bottom: calc(180rpx + env(safe-area-inset-bottom)) }
.intro { margin: 0 0 20rpx }
.batch-row { align-items: center }
.single-next { margin-top: 4rpx; font-size: 25rpx }
.tick { width: 38rpx; height: 38rpx; border-radius: 10rpx; line-height: 38rpx; text-align: center; border: 2rpx solid #d9e0dd }
.tick.checked { background: #15533f; color: #fff; border-color: #15533f }
.heading-space { margin-top: 18rpx }
.batch-info, .empty-titles { padding-top: 24rpx; padding-bottom: 24rpx }
.title-row { min-height: 116rpx; gap: 18rpx }
.people-badge.main { color: white; background: #15533f }
.erase { display: flex; align-items: center; justify-content: flex-end; color: #616d7d; font-size: 26rpx; min-width: 74rpx; text-align: right; flex: none }
.explain { margin-top: 24rpx }
.options { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 14rpx }
.add { min-width: 0; min-height: 84rpx; padding: 10rpx; font-size: 26rpx; gap: 5rpx; font-weight: 500 }
.plus { color: #15533f; flex: none }
.dock {
  position: fixed; z-index: 3; left: 0; right: 0; bottom: 0; gap: 18rpx;
  background: #fff; border-top: 1rpx solid #ecefeb;
  padding: 22rpx 30rpx calc(22rpx + env(safe-area-inset-bottom));
}
.cancel { width: 208rpx }
.dialog-cover {
  display: flex; align-items: center; justify-content: center; background: rgba(23,40,50,.23);
  position: fixed; z-index: 5; top: 0; left: 0; right: 0; bottom: 0;
}
.dialog { width: 620rpx; box-sizing: border-box; border-radius: 24rpx; padding: 38rpx 30rpx; background: #fff }
.dialog-title { font-size: 36rpx; font-weight: 650; text-align: center }
.dialog-group { text-align: center; margin: 12rpx 0 }
.dialog-scroll { max-height: 42vh }
.dialog-name { font-size: 29rpx; font-weight: 600; text-align: center; padding: 6rpx 0 }
.decision { margin-top: 32rpx; gap: 18rpx }
</style>
