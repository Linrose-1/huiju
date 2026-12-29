import * as avatarArea from './avatar-area-fixture.mjs'
import activityImages from './activity-images-fixture.mjs'
import { pendingImageReviewFixture } from './pending-image-review-fixture.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { URL } from 'node:url'
import { reactive } from 'vue'
import ts from 'typescript'
import { spaceDependency } from './space-fixture.mjs'

const require = createRequire(import.meta.url)
const presentation = {}
const presentationSource = readFileSync(new URL('../src/services/presentation.ts', import.meta.url), 'utf8')
new Function('exports', ts.transpileModule(presentationSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(presentation)
class ApiError extends Error {
  constructor(code, message, status = 0) { super(message); this.code = code; this.status = status }
}
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const activity = overrides => ({
  id: 'activity-a', title: '交流活动', description: '一起交流', location: '会议室', consultationContact: '组织者微信',
  coverUrl: null, startsAt: '2099-10-01T01:00:12.123Z', endsAt: '2099-10-01T03:00:12.123Z',
  registrationDeadline: '2099-10-01T01:00:12.123Z', capacity: null, feeType: 'free', feeAmountCents: null,
  lifecycle: 'draft', moderation: 'normal', hasRegistrationEver: false, questions: [], ...overrides,
})
const script = readFileSync(new URL('../src/pages/activity/editor.vue', import.meta.url), 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
function harness({ loadOptions = {}, stagedDraft = null, storage = new Map(), showModal = options => options.success({ confirm: true }), record = activity(), apiOverrides = {}, chooseCover = async () => null, chooseImages = async () => [], chooseActivityLocation = async () => null, DateClass = Date, windowInfo = { windowWidth: 375 } } = {}) {
  const session = reactive({ token: 'token-a', epoch: 1, member: { id: 'member-a' } })
  const navigations = [], creates = [], updates = [], publishes = [], scrolls = []
  let onUnload
  const api = {
    communityAccess: async () => ({ isRegistered: true }),
    managedActivity: async () => record,
    createActivity: async input => {
      creates.push(input)
      return activity({ ...input, registrationDeadline: input.registrationDeadline || input.startsAt, questions: input.questions.map((question, index) => ({ ...question, id: 'question-' + index })) })
    },
    updateActivity: async (id, input) => { updates.push([id, input]); return activity({ ...input, id, registrationDeadline: input.registrationDeadline || input.startsAt }) },
    publishActivity: async id => { publishes.push(id); return activity({ id, lifecycle: 'published' }) },
    publishActivityForReview: async () => null,
    ...apiOverrides,
  }
  const dependencies = {
    '@/services/avatar-area': avatarArea, '@/components/business/AvatarActions.vue': {},
    '@dcloudio/uni-app': { onLoad(callback) { callback(loadOptions) }, onShow() {}, onHide() {}, onUnload(callback) { onUnload = callback } },
    '@/services/api': { api, ApiError, errorMessage: e => e.message },
    '@/services/activity-images': activityImages,
    '@/services/pending-image-review': pendingImageReviewFixture(ApiError, session),
    '@/services/ai-draft': { takeActivityDraft: () => stagedDraft },
    '@/services/circle': { newRequestId: randomUUID },
    '@/services/presentation': { ...presentation, feeDisclaimer: '', activityTimeRangeWeekday: (start,end) => start + ' — ' + end },
    '@/services/wechat': { chooseActivityImagePath: chooseCover, chooseActivityImagePaths: chooseImages, readActivityImage: async image => image, chooseActivityLocation },
    '@/services/api/environment': { mediaUrl: value => value },
    '@/services/navigation': {
      routes: { editor: '/pages/activity/editor', manage: '/pages/activity/manage', publicationReview: '/pages/publication/review' },
      requireProfile: async () => true, loginPage() {}, navigate: (...args) => navigations.push(args),
    },
    '@/stores/session': { useSessionStore: () => session },
  }
  const code = ts.transpileModule(script + '\nexport { pendingImage, retryImageUpload, optionalOnly, locationCoordinates, applyAiDraft, toggleAudience, previewAudience, optionRows, writeOption, addOption, addImages, promoteImage, questionLocked, visibilityDisabled, changeVisibility, commonQuestions, selectCommonQuestion, flushManualDraft, closeQuestion, selectQuestionTemplate, loadQuestionHistory, retryQuestionHistory, clearQuestionHistory, historyItems, historyHasMore, historyError, historyLoading, historyOpen, selectLocation, locationError, selectingLocation, descriptionDelta, registrationNotice, updateDescription, richValid, changeImage, removeImage, extraImages, cropper, coverUrl, coverSourceUrl, coverError, load, submit, timestamp, dateParts, id, form, source, questions, locked, editable, started, payload, loading, busy, error, membershipRequired, showForm, submitError, beginQuestion, saveQuestion, editingQuestion, questionError, removeQuestion, moveQuestion, setCapacityLimited, capacityLimited, startQuestionDrag, moveQuestionDrag, endQuestionDrag, step, changeStep, openDate, confirmDate, clearDeadline, pickerDate, pickerTime, dateField, customDeadline, reviewed, confirmPublish, previewTime, previewQuestionTypes };', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const page = {}
  new Function('require', 'exports', 'uni', 'Date', code)(
    name => name in dependencies ? dependencies[name] : spaceDependency(name) || require(name), page,
    { getStorageSync: key => storage.get(key), setStorageSync: (key,value) => storage.set(key,value), removeStorageSync: key => storage.delete(key), getWindowInfo: () => windowInfo, getSystemInfoSync: () => windowInfo, pageScrollTo: options => scrolls.push(options), navigateBack: () => navigations.push('back'), showModal }, DateClass,
  )
  page.cropper.value = { open: async path => path, cancel() {} }
  function fill() {
    Object.assign(page.form, { title: '交流活动', description: '一起交流', location: '会议室', consultationContact: '组织者微信', startDate: '2099-10-01', startTime: '09:00', endDate: '2099-10-01', endTime: '11:00' })
  }
  return { page, session, api, creates, updates, publishes, navigations, scrolls, fill, unload: () => onUnload() }
}

test('saving shows the first missing field and scrolls to it before writing', async () => {
  const h = harness()
  await h.page.load()
  await h.page.submit()
  assert.equal(h.page.submitError.value, '请填写活动标题')
  assert.equal(h.scrolls.at(-1)?.selector, '#activity-title')
  h.page.form.title = '园区夜谈'
  await h.page.submit()
  assert.equal(h.page.submitError.value, '请填写活动介绍')
  assert.equal(h.scrolls.at(-1)?.selector, '#activity-description')
  assert.equal(h.creates.length, 0)
  h.unload()
})

test('retry after a saved draft failed to publish preserves explicit preset markers', async () => {
  const h = harness({ apiOverrides: { publishActivity: async () => { throw new ApiError('CONTENT_CHECK_UNAVAILABLE', '暂不可用', 503) } } })
  await h.page.load()
  h.fill()
  for (const preset of [true, false]) {
    h.page.beginQuestion()
    if (preset) h.page.selectCommonQuestion('职位')
    else h.page.editingQuestion.value.prompt = '职位'
    h.page.editingQuestion.value.requirementConfirmed = true
    h.page.saveQuestion()
  }
  await h.page.submit(true)
  assert.equal(h.page.submitError.value, '暂不可用')
  await h.page.submit(true)
  assert.equal(h.creates.length, 1)
  assert.deepEqual(h.updates[0][1].questions.map(q => q.commonField), ['position', null])
  h.unload()
})

test('an activity with a cover enters review from one publication request', async () => {
  const submitted = []
  const h = harness({ apiOverrides: { publishActivityForReview: async id => {
    submitted.push(id)
    return { id: 'review-a', state: 'pending' }
  } } })
  await h.page.load()
  h.fill()
  h.page.coverUrl.value = '/uploaded-cover.jpg'
  await h.page.submit(true)
  assert.deepEqual(submitted, ['activity-a'])
  assert.deepEqual(h.publishes, [])
  assert.deepEqual(h.navigations, [['/pages/publication/review?id=review-a', true]])
  h.unload()
})

test('publish validation returns to the question in signup settings', async () => {
  const h = harness()
  await h.page.load()
  h.fill()
  h.page.questions.value = [{ key: 15, type: 'single', prompt: '准备分享什么？', options: '', required: true }]
  h.page.changeStep(2)
  h.page.reviewed.value = true
  await h.page.confirmPublish()
  assert.equal(h.page.step.value, 1)
  assert.match(h.page.submitError.value, /不同选项/)
  assert.equal(h.scrolls.at(-1)?.selector, '#activity-question-15')
  assert.equal(h.creates.length, 0)
  h.unload()
})

test('known server field failures scroll while connection failures keep the current step', async () => {
  const h = harness({apiOverrides: {createActivity: async () => { throw new ApiError('INVALID_ACTIVITY_LOCATION', '请重新选择有效的地图位置', 400) }}})
  await h.page.load()
  h.fill()
  h.page.changeStep(2)
  h.page.reviewed.value = true
  await h.page.confirmPublish()
  assert.equal(h.page.step.value, 0)
  assert.equal(h.scrolls.at(-1)?.selector, '#activity-location')
  h.api.createActivity = async () => { throw new Error('网络连接失败') }
  const scrollCount = h.scrolls.length
  await h.page.submit()
  assert.equal(h.page.submitError.value, '网络连接失败')
  assert.equal(h.scrolls.length, scrollCount)
  h.unload()
})

test('registration scope defaults to both groups and editing preserves the saved choice independently of audience', async () => {
  for (const scope of [undefined, 'registered', 'unregistered']) {
    const h = harness({ record: activity({ registrationScope: scope, audienceTypes: ['other'], audienceOther: '本地创业者' }) })
    h.page.id.value = 'activity-a'
    await h.page.load()
    assert.equal(h.page.form.registrationScope, scope ?? 'all')
    h.page.form.registrationScope = 'unregistered'
    const body = h.page.payload()
    assert.equal(body.registrationScope, 'unregistered')
    assert.deepEqual(body.audienceTypes, ['other'])
    h.unload()
  }
})

test('再聚一次 opens a new editable event without old times, participants or question IDs', async () => {
  const old = activity({ id:'old-event', startsAt:'2020-01-01T01:00:00Z', endsAt:'2020-01-01T03:00:00Z',
    lifecycle:'published', hasRegistrationEver:true, activeRegistrationCount:9, registrationScope:'unregistered',
    capacity:20, feeType:'paid', feeAmountCents:1200, coverUrl:'https://example.com/old.jpg',
    questions:[{id:'old-question',prompt:'饮食偏好',type:'short_text',required:true,publicToParticipants:false}] })
  const h = harness({ loadOptions:{repeatOf:old.id}, record:old })
  await h.page.load()
  assert.equal(h.page.error.value,'')
  assert.equal(h.page.source.value,null)
  assert.equal(h.page.id.value,'')
  assert.equal(h.page.form.registrationScope,'unregistered')
  assert.equal(h.page.form.capacity,'20')
  assert.equal(h.page.form.amount,'12.00')
  assert.equal(h.page.coverUrl.value,old.coverUrl)
  assert.equal(h.page.locked.value,false)
  assert.equal(h.page.questions.value[0].id,undefined)
  for (const field of ['startDate','startTime','endDate','endTime','deadlineDate','deadlineTime']) assert.equal(h.page.form[field],'')
  await h.page.submit(true)
  assert.equal(h.creates.length,0)
  Object.assign(h.page.form,{startDate:'2099-11-01',endDate:'2099-11-01',startTime:'10:00',endTime:'12:00',title:'本期活动'})
  await h.page.load()
  assert.equal(h.page.form.title,'本期活动')
  await h.page.submit(true)
  assert.deepEqual(h.updates,[])
  assert.equal(h.creates.length,1)
  const input=h.creates[0]
  assert.equal(input.repeatOfActivityId,old.id)
  assert.equal(input.registrationDeadline,null)
  assert.equal(input.questions[0].prompt,'饮食偏好')
  for (const key of ['id','hasRegistrationEver','activeRegistrationCount','registrations','specialInviteCodes']) assert.equal(Object.hasOwn(input,key),false)
  assert.equal(Object.hasOwn(input.questions[0],'id'),false)
  assert.deepEqual(h.publishes,['activity-a'])
  h.unload()
})

test('question dragging without simulator width moves by a finite row height', async () => {
  const h = harness({ windowInfo: {} })
  await h.page.load()
  h.page.questions.value = [1,2,3].map(key => ({key,prompt:'题'+key,type:'short_text',required:false,options:''}))
  h.page.startQuestionDrag(2,{touches:[{clientY:200}]})
  h.page.moveQuestionDrag({touches:[{clientY:140}]})
  await h.page.endQuestionDrag()
  assert.deepEqual(h.page.questions.value.map(q=>q.key),[1,3,2])
  h.unload()
})

test('leaving editor before drag reset completes prevents delayed reordering', async () => {
  const h = harness()
  await h.page.load()
  h.page.questions.value = [1,2].map(key => ({ key, prompt: '题'+key, type: 'short_text', required: false, options: '' }))
  h.page.startQuestionDrag(1, { touches: [{ clientY: 200 }] })
  h.page.moveQuestionDrag({ touches: [{ clientY: 140 }] })
  const pending = h.page.endQuestionDrag()
  h.unload()
  await pending
  assert.deepEqual(h.page.questions.value.map(q => q.key), [1,2])
})

test('editor date conversion uses Beijing time independently of local date getters and preserves seconds', () => {
  class NoLocalDate extends Date {
    constructor(...args) { if (args.length > 1) throw new Error('local date constructor'); super(...args) }
    getFullYear() { throw new Error('local year') }
    getMonth() { throw new Error('local month') }
    getDate() { throw new Error('local date') }
    getHours() { throw new Error('local hours') }
    getMinutes() { throw new Error('local minutes') }
  }
  const { page, unload } = harness({ DateClass: NoLocalDate })
  assert.deepEqual(page.dateParts('2030-12-31T18:30:12.123Z'), { date: '2031-01-01', time: '02:30' })
  assert.equal(page.timestamp('2031-01-01', '02:30'), '2030-12-31T18:30:00.000Z')
  assert.equal(page.timestamp('2031-01-01', '02:30', '2030-12-31T18:30:12.123Z'), '2030-12-31T18:30:12.123Z')
  for (const [date, time] of [['2031-02-29', '12:00'], ['2032-02-30', '12:00'], ['2032-13-01', '12:00'], ['2032-01-01', '24:00'], ['2032-01-01', '12:60']]) assert.equal(page.timestamp(date, time), null)
  assert.equal(page.timestamp('2032-02-29', '00:00'), '2032-02-28T16:00:00.000Z')
  unload()
})

for (const repeatOf of ['', 'old-activity']) {
  for (const publish of [false, true]) {
    test(`${repeatOf ? 'repeat' : 'manual'}: lost create response before retrying ${publish ? 'publish' : 'save'}`, async () => {
      const drafts = new Map()
      const h = harness({ loadOptions: repeatOf ? { repeatOf } : {} })
      h.api.createActivity = async input => {
        h.creates.push(input)
        if (drafts.has(input.requestId)) return drafts.get(input.requestId)
        drafts.set(input.requestId, activity({ id: 'stored-draft' }))
        throw new ApiError('NETWORK_ERROR', '创建响应丢失')
      }
      await h.page.load()
      h.fill()
      await h.page.submit(publish)
      assert.equal(drafts.size, 1)
      assert.equal(h.page.id.value, '')
      assert.equal(h.page.submitError.value, '创建响应丢失')
      assert.deepEqual(h.publishes, [])
      await h.page.submit(publish)
      assert.equal(h.creates.length, 2)
      assert.equal(h.creates[0].repeatOfActivityId, repeatOf || undefined)
      assert.match(h.creates[0].requestId, /^[0-9a-f-]{36}$/)
      assert.equal(h.creates[0].requestId, h.creates[1].requestId)
      assert.equal(drafts.size, 1)
      assert.equal(h.page.id.value, 'stored-draft')
      assert.deepEqual(h.publishes, publish ? ['stored-draft'] : [])
      assert.deepEqual(h.navigations, [['/pages/activity/manage?id=stored-draft', true]])
      h.unload()
    })
  }
}

test('edits made after a lost create response are saved to the recovered draft before publishing', async () => {
  const h = harness()
  let committed
  h.api.createActivity = async input => {
    h.creates.push(input)
    if (committed) return committed
    committed = activity({ id: 'stored-draft', title: input.title })
    throw new ApiError('NETWORK_ERROR', '创建响应丢失')
  }
  await h.page.load()
  h.fill()
  await h.page.submit(false)
  h.page.form.title = '修改后的标题'
  await h.page.submit(true)
  assert.equal(h.creates[0].requestId, h.creates[1].requestId)
  assert.equal(h.updates[0][0], 'stored-draft')
  assert.equal(h.updates[0][1].title, '修改后的标题')
  assert.deepEqual(h.publishes, ['stored-draft'])
  h.unload()
})

test('publish failure keeps created draft and question IDs, retry updates the same draft', async () => {
  const h = harness()
  let attempts = 0
  h.api.publishActivity = async id => { h.publishes.push(id); if (++attempts === 1) throw new ApiError('NETWORK_ERROR', '发布响应丢失'); return activity({ id, lifecycle: 'published' }) }
  await h.page.load()
  h.fill()
  h.page.beginQuestion()
  h.page.editingQuestion.value.prompt = '希望交流什么'
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.saveQuestion()
  await h.page.submit(true)
  assert.equal(h.creates.length, 1)
  assert.equal(h.page.id.value, 'activity-a')
  assert.equal(h.page.questions.value[0].id, 'question-0')
  assert.equal(h.navigations.length, 0)
  assert.equal(h.page.busy.value, false)
  await h.page.submit(true)
  assert.equal(h.creates.length, 1)
  assert.equal(h.updates.length, 1)
  assert.equal(h.updates[0][1].questions[0].id, 'question-0')
  assert.deepEqual(h.publishes, ['activity-a', 'activity-a'])
  assert.deepEqual(h.navigations, [['/pages/activity/manage?id=activity-a', true]])
  h.unload()
})

test('changing identity clears the old form and prevents submitting it as the next member', async () => {
  const h = harness()
  await h.page.load()
  h.fill()
  h.session.member = { id: 'member-b' }
  h.session.token = 'token-b'
  h.session.epoch++
  await h.page.submit()
  assert.equal(h.creates.length, 0)
  assert.equal(h.page.form.title, '')
  assert.match(h.page.error.value, /身份已变更/)
  h.unload()
})

test('late managed-activity response cannot overwrite a newer reload', async () => {
  const first = deferred(), second = deferred()
  let calls = 0
  const h = harness({ apiOverrides: { managedActivity: () => ++calls === 1 ? first.promise : second.promise } })
  h.page.id.value = 'activity-a'
  const oldLoad = h.page.load()
  await Promise.resolve()
  const newLoad = h.page.load()
  await Promise.resolve()
  second.resolve(activity({ title: '最新活动' }))
  await newLoad
  first.resolve(activity({ title: '旧活动' }))
  await oldLoad
  assert.equal(h.page.form.title, '最新活动')
  assert.equal(h.page.loading.value, false)
  h.unload()
})

test('identity switch during create ignores its late result and never publishes under the new session', async () => {
  const pending = deferred(), started = deferred()
  const h = harness({ apiOverrides: { createActivity: () => { started.resolve(); return pending.promise } } })
  await h.page.load()
  h.fill()
  const submission = h.page.submit(true)
  await started.promise
  h.session.token = 'token-b'
  h.session.member = { id: 'member-b' }
  pending.resolve(activity())
  await submission
  assert.equal(h.page.id.value, '')
  assert.equal(h.page.source.value, null)
  assert.equal(h.page.form.title, '')
  assert.equal(h.publishes.length, 0)
  assert.equal(h.navigations.length, 0)
  h.unload()
})

test('unloaded editor ignores pending activity data', async () => {
  const pending = deferred()
  const h = harness({ apiOverrides: { managedActivity: () => pending.promise } })
  h.page.id.value = 'activity-a'
  const loading = h.page.load()
  await Promise.resolve()
  h.unload()
  pending.resolve(activity())
  await loading
  assert.equal(h.page.source.value, null)
  assert.equal(h.page.form.title, '')
})

test('expired draft remains editable so its date can be corrected', async () => {
  const h = harness({ record: activity({ startsAt: '2000-01-01T01:00:00Z', endsAt: '2000-01-01T03:00:00Z', registrationDeadline: '2000-01-01T01:00:00Z' }) })
  h.page.id.value = 'activity-a'
  await h.page.load()
  assert.equal(h.page.editable.value, true)
  assert.equal(h.page.started.value, false)
  h.fill()
  await h.page.submit()
  assert.equal(h.updates[0][1].startsAt, '2099-10-01T01:00:00.000Z')
  h.unload()
})

test('first registration refresh restores locked questions and fee from the server', async () => {
  const h = harness({ record: activity({ lifecycle: 'published', feeType: 'paid', feeAmountCents: 1000, questions: [{ id: 'q1', type: 'single', prompt: '原问题', required: true, options: ['唯一选项'] }] }) })
  h.page.id.value = 'activity-a'
  await h.page.load()
  h.page.form.amount = '20'
  h.page.questions.value[0].prompt = '未保存问题'
  h.api.managedActivity = async () => activity({ lifecycle: 'published', hasRegistrationEver: true, feeType: 'paid', feeAmountCents: 1000, questions: [{ id: 'q1', type: 'single', prompt: '原问题', required: true, options: ['唯一选项'] }] })
  await h.page.load()
  assert.equal(h.page.locked.value, true)
  assert.equal(h.page.form.amount, '10.00')
  assert.equal(h.page.questions.value[0].prompt, '原问题')
  h.page.beginQuestion()
  assert.equal(h.page.questions.value.length, 1)
  const input = h.page.payload()
  assert.equal(input.feeAmountCents, 1000)
  assert.deepEqual(input.questions, [{ id: 'q1', type: 'single', commonField: null, prompt: '原问题', required: true, options: ['唯一选项'], publicToParticipants: false }])
  assert.equal(input.startsAt, '2099-10-01T01:00:12.123Z')
  h.unload()
})


test('moving between basic information and registration preserves unsaved input without writes', async () => {
  const h = harness()
  await h.page.load()
  h.fill()
  h.page.beginQuestion()
  h.page.editingQuestion.value.prompt = '想了解的问题'
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.saveQuestion()
  h.page.changeStep(1)
  assert.equal(h.page.step.value, 1)
  h.page.changeStep(0)
  assert.equal(h.page.form.title, '交流活动')
  assert.equal(h.page.questions.value[0].prompt, '想了解的问题')
  assert.equal(h.creates.length, 0)
  assert.equal(h.publishes.length, 0)
  h.unload()
})

test('audience selections persist in drafts, preview custom text, and can be cleared on edit', async () => {
  const draft = harness()
  await draft.page.load()
  draft.fill()
  assert.equal(draft.page.previewAudience.value, '')
  draft.page.toggleAudience('other')
  assert.throws(() => draft.page.payload(), /请填写其他聚会人员/)
  draft.page.form.audienceOther = '  园区创业者  '
  draft.page.toggleAudience('member')
  assert.equal(draft.page.previewAudience.value, '在册会员、园区创业者')
  await draft.page.submit(false)
  const saved = draft.creates[0]
  assert.deepEqual(saved.audienceTypes, ['other', 'member'])
  assert.equal(saved.audienceOther, '园区创业者')
  draft.unload()

  const editor = harness({ record: activity({ ...saved, registrationDeadline: saved.startsAt }) })
  editor.page.id.value = 'activity-a'
  await editor.page.load()
  assert.equal(editor.page.previewAudience.value, '在册会员、园区创业者')
  editor.page.toggleAudience('member')
  editor.page.toggleAudience('other')
  await editor.page.submit(false)
  assert.deepEqual(editor.updates[0][1].audienceTypes, [])
  assert.equal(editor.updates[0][1].audienceOther, null)
  assert.equal(editor.page.previewAudience.value, '')
  editor.unload()
})

test('optional poster organizations survive draft save, reopening and confirmed publication', async () => {
  const draft = harness()
  await draft.page.load()
  draft.fill()
  Object.assign(draft.page.form, { hostOrganization: '  主办方  ', organizingOrganization: '承办方', sponsorOrganization: '赞助方' })
  await draft.page.submit(false)
  const saved = draft.creates[0]
  assert.equal(saved.hostOrganization, '主办方')
  assert.equal(saved.organizingOrganization, '承办方')
  assert.equal(saved.sponsorOrganization, '赞助方')
  draft.unload()

  const editor = harness({ record: activity({ ...saved, registrationDeadline: saved.startsAt }) })
  editor.page.id.value = 'activity-a'
  await editor.page.load()
  assert.equal(editor.page.form.sponsorOrganization, '赞助方')
  editor.page.form.sponsorOrganization = '  '
  editor.page.changeStep(1)
  editor.page.changeStep(2)
  editor.page.reviewed.value = true
  await editor.page.confirmPublish()
  const update = editor.updates[0][1]
  assert.equal(update.hostOrganization, '主办方')
  assert.equal(update.organizingOrganization, '承办方')
  assert.equal(update.sponsorOrganization, null)
  assert.deepEqual(editor.publishes, ['activity-a'])
  editor.unload()
})

test('old published activity with registrations can add a sixty-character organization name', async () => {
  const h = harness({ record: activity({ lifecycle: 'published', hasRegistrationEver: true }) })
  h.page.id.value = 'activity-a'
  await h.page.load()
  assert.equal(h.page.form.hostOrganization, '')
  assert.equal(h.page.payload().hostOrganization, null)
  h.page.form.organizingOrganization = '𠮷'.repeat(61)
  await h.page.submit(false)
  assert.match(h.page.submitError.value, /承办单位最多 60 字/)
  assert.equal(h.updates.length, 0)
  h.page.form.organizingOrganization = '𠮷'.repeat(60)
  await h.page.submit(false)
  assert.equal(h.updates[0][1].organizingOrganization, '𠮷'.repeat(60))
  assert.equal(h.updates[0][1].sponsorOrganization, null)
  h.unload()
})

test('date sheet commits only on confirmation and can restore automatic deadline', async () => {
  const h = harness()
  await h.page.load()
  h.fill()
  h.page.openDate('start')
  h.page.pickerDate.value = '2099-10-02'
  assert.equal(h.page.form.startDate, '2099-10-01')
  h.page.confirmDate()
  assert.equal(h.page.form.startDate, '2099-10-02')
  h.page.form.endDate = '2099-10-02'
  h.page.openDate('deadline')
  h.page.pickerDate.value = '2099-09-30'
  h.page.pickerTime.value = '23:59'
  h.page.confirmDate()
  assert.equal(h.page.customDeadline.value, true)
  assert.equal(h.page.payload().registrationDeadline, '2099-09-30T15:59:00.000Z')
  h.page.clearDeadline()
  assert.equal(h.page.customDeadline.value, false)
  assert.equal(h.page.payload().registrationDeadline, null)
  h.unload()
})


test('question sheet isolates unsaved changes, validates choice options and preserves IDs when reordered', async () => {
  const h = harness({ record: activity({ questions: [{ id: 'q1', type: 'short_text', prompt: '原题', required: true, options: null }] }) })
  h.page.id.value = 'activity-a'
  await h.page.load()
  const first = h.page.questions.value[0]
  h.page.beginQuestion(first)
  h.page.editingQuestion.value.prompt = '未保存'
  assert.equal(first.prompt, '原题')
  h.page.editingQuestion.value = null
  h.page.beginQuestion()
  Object.assign(h.page.editingQuestion.value, { prompt: '多选问题', type: 'multiple', options: 'A\nA' })
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.saveQuestion()
  assert.match(h.page.questionError.value, /不同选项/)
  assert.equal(h.page.questions.value.length, 1)
  h.page.editingQuestion.value.options = 'A\nB'
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.saveQuestion()
  h.page.moveQuestion(1, 0)
  assert.equal(h.page.payload().questions[0].prompt, '多选问题')
  assert.equal(h.page.payload().questions[1].id, 'q1')
  h.page.removeQuestion(first.key)
  assert.equal(h.page.questions.value.length, 1)
  h.unload()
})

for (const type of ['single', 'multiple']) {
  test(type + ' options reopen separately and newly added rows preserve order', async () => {
    const h = harness({ record: activity({ questions: [{ id: 'q1', type, prompt: '学加几期', required: true, options: ['一期', '二期'] }] }) })
    h.page.id.value = 'activity-a'
    await h.page.load()
    h.page.beginQuestion(h.page.questions.value[0])
    assert.deepEqual(h.page.optionRows.value, ['一期', '二期'])
    h.page.addOption()
    h.page.writeOption(2, { detail: { value: '三期' } })
    h.page.saveQuestion()
    assert.deepEqual(h.page.payload().questions[0].options, ['一期', '二期', '三期'])
    assert.equal(h.page.payload().questions[0].id, 'q1')
    h.unload()
  })
}

test('existing questions remain content-locked after registration while reordering stays available', async () => {
  const record = activity({ questions: [{ id: 'q1', type: 'short_text', prompt: '题一', required: true, options: null },{ id: 'q2', type: 'short_text', prompt: '题二', required: false, options: null }] })
  const h = harness({ record })
  h.page.id.value = record.id
  await h.page.load()
  h.page.startQuestionDrag(0, { touches: [{ clientY: 100 }] })
  h.page.moveQuestionDrag({ touches: [{ clientY: 140 }] })
  await h.page.endQuestionDrag()
  assert.deepEqual(h.page.questions.value.map(q => q.id), ['q2', 'q1'])
  h.page.source.value.hasRegistrationEver = true
  h.page.moveQuestion(1,0)
  h.page.removeQuestion(h.page.questions.value[0].key)
  h.page.beginQuestion(h.page.questions.value[0])
  assert.equal(h.page.editingQuestion.value, null)
  assert.deepEqual(h.page.questions.value.map(q => q.id), ['q1', 'q2'])
  h.unload()
})

test('capacity controls share the basic form value and do not save an empty explicit limit', async () => {
  const h = harness()
  await h.page.load(); h.fill(); h.page.changeStep(1)
  h.page.setCapacityLimited(true)
  assert.throws(() => h.page.payload(), /人数上限/)
  h.page.form.capacity = '12'
  assert.equal(h.page.payload().capacity, 12)
  h.page.setCapacityLimited(false)
  assert.equal(h.page.payload().capacity, null)
  assert.equal(h.page.form.capacity, '')
  h.unload()
})


test('confirmation preview reads unsaved fields without writes and edits invalidate acknowledgement', async () => {
  const h = harness()
  await h.page.load(); h.fill(); h.page.changeStep(2)
  assert.equal(h.creates.length,0)
  assert.equal(h.publishes.length,0)
  assert.match(h.page.previewTime.value,/2099-10-01T01:00/)
  await h.page.confirmPublish()
  assert.equal(h.creates.length,0)
  assert.match(h.page.submitError.value,/核对/)
  h.page.reviewed.value = true
  h.page.changeStep(0)
  h.page.form.title = '修改后标题'
  assert.equal(h.page.reviewed.value,false)
  h.page.changeStep(2)
  h.page.reviewed.value = true
  await h.page.confirmPublish()
  assert.equal(h.creates[0].title,'修改后标题')
  assert.equal(h.publishes.length,1)
  h.unload()
})

test('confirmation saves a published activity without republishing and clears acknowledgement on identity change', async () => {
  const h = harness({ record: activity({ lifecycle: 'published' }) })
  h.page.id.value='activity-a'
  await h.page.load(); h.page.changeStep(2)
  h.page.reviewed.value=true
  await h.page.confirmPublish()
  assert.equal(h.updates.length,1)
  assert.equal(h.publishes.length,0)
  h.page.reviewed.value=true
  h.session.epoch++
  assert.equal(h.page.reviewed.value,false)
  assert.equal(h.page.step.value,0)
  h.unload()
})


test('cover uploads persist in payload, invalidate review and preserve previous image on failure/cancel', async () => {
  let mode = 'success'
  const h = harness({ chooseCover: async () => mode === 'cancel' ? null : { base64: 'image', mimeType: 'image/png' }, apiOverrides: {
    uploadCover: async () => { if (mode === 'failure') throw new Error('上传失败'); return { coverUrl: '/api/v1/media/covers/new.png' } },
  } })
  await h.page.load(); h.fill(); h.page.reviewed.value = true
  await h.page.changeImage(0)
  assert.equal(h.page.payload().coverUrl, '/api/v1/media/covers/new.png')
  assert.equal(h.page.reviewed.value, false)
  mode = 'failure'; await h.page.changeImage(0)
  assert.equal(h.page.coverError.value, '上传失败')
  assert.equal(h.page.coverUrl.value, '/api/v1/media/covers/new.png')
  mode = 'cancel'; await h.page.changeImage(0)
  assert.equal(h.page.coverError.value, '')
  assert.equal(h.page.busy.value, false)
  await h.page.submit()
  assert.equal(h.creates[0].coverUrl, '/api/v1/media/covers/new.png')
  h.unload()
})

test('pending cover review retains the same crop without reopening the album or replacing the visible cover', async () => {
  const uploads = []
  let selections = 0, crops = 0, waiting = true
  const h = harness({
    chooseCover: async () => { selections++; return { base64: 'original-image', mimeType: 'image/png' } },
    apiOverrides: {
      uploadCover: async (base64, mimeType) => {
        uploads.push([base64, mimeType])
        if (base64 === 'cropped-image' && waiting) {
          throw new ApiError('CONTENT_REVIEW_PENDING', '图片正在进行安全检测', 409)
        }
        return { coverUrl: '/api/v1/media/covers/' + base64 + '.png' }
      },
    },
  })
  await h.page.load(); h.fill()
  h.page.cropper.value.open = async () => { crops++; return { base64: 'cropped-image', mimeType: 'image/png' } }
  await h.page.changeImage(0)
  assert.equal(h.page.pendingImage.value.index, 0)
  assert.equal(h.page.coverUrl.value, '')
  assert.equal(h.page.coverSourceUrl.value, '')
  await h.page.submit()
  assert.deepEqual(h.creates, [])

  waiting = false
  await h.page.retryImageUpload()
  assert.deepEqual(uploads, [
    ['original-image', 'image/png'], ['cropped-image', 'image/png'], ['cropped-image', 'image/png'],
  ])
  assert.equal(selections, 1)
  assert.equal(crops, 1)
  assert.equal(h.page.pendingImage.value, undefined)
  assert.equal(h.page.coverUrl.value, '/api/v1/media/covers/cropped-image.png')
  assert.equal(h.page.coverSourceUrl.value, '/api/v1/media/covers/original-image.png')
  assert.equal(h.page.form.title, '交流活动')
  h.unload()
})

test('cover selection cannot upload after identity changes; late upload cannot repopulate reset form', async () => {
  for (const pendingAt of ['selection', 'upload']) {
    const pending = deferred()
    let uploads = 0
    const h = harness({ chooseCover: () => pendingAt === 'selection' ? pending.promise : Promise.resolve({ base64: 'image', mimeType: 'image/png' }), apiOverrides: {
      uploadCover: () => { uploads++; return pending.promise },
    } })
    await h.page.load()
    const operation = h.page.changeImage(0)
    await setImmediate()
    h.session.epoch++
    pending.resolve(pendingAt === 'selection' ? { base64: 'image', mimeType: 'image/png' } : { coverUrl: '/old.png' })
    await operation
    assert.equal(h.page.coverUrl.value, '')
    assert.equal(h.page.busy.value, false)
    assert.equal(uploads, pendingAt === 'selection' ? 0 : 1)
    h.unload()
  }
})


test('rich introduction and notice load, save and clear without changing plain legacy text', async () => {
  const delta = {ops:[{insert:'一起交流',attributes:{bold:true}},{insert:'\n'}]}
  const h=harness({record:activity({descriptionDelta:delta,registrationNotice:'请带笔记本'})})
  h.page.id.value='activity-a';await h.page.load()
  assert.deepEqual(h.page.descriptionDelta.value,delta)
  assert.equal(h.page.registrationNotice.value,'请带笔记本')
  assert.deepEqual(h.page.payload().descriptionDelta,delta)
  h.page.reviewed.value=true
  h.page.updateDescription({text:'新的介绍',delta:{ops:[{insert:'新的介绍',attributes:{italic:true}}]}})
  assert.equal(h.page.reviewed.value,false)
  h.page.registrationNotice.value='  自带水杯  '
  await h.page.submit();assert.equal(h.updates[0][1].description,'新的介绍');assert.equal(h.updates[0][1].registrationNotice,'自带水杯')
  h.page.registrationNotice.value='';assert.equal(h.page.payload().registrationNotice,null)
})
test('invalid or oversized introduction and notice do not reach API',async()=>{
  const h=harness();h.fill();await h.page.load()
  h.page.richValid.value=false;await h.page.submit();assert.equal(h.creates.length,0);assert.match(h.page.submitError.value,/格式/)
  h.page.richValid.value=true;h.page.form.description='字'.repeat(10001);await h.page.submit();assert.equal(h.creates.length,0)
  h.page.form.description='文字';h.page.registrationNotice.value='字'.repeat(501);await h.page.submit();assert.equal(h.creates.length,0);assert.match(h.page.submitError.value,/500/)
})
test('map success fills address and can be supplemented manually; cancel and failure preserve address',async()=>{
  let mode='success';const h=harness({chooseActivityLocation:async()=>{if(mode==='failure')throw Error('位置权限');return mode==='cancel'?null:{location:'深圳会展中心',latitude:22.5,longitude:114.1}}})
  await h.page.load();h.fill();await h.page.selectLocation();assert.equal(h.page.form.location,'深圳会展中心')
  assert.equal(h.page.payload().locationLatitude,22.5);assert.equal(h.page.payload().locationLongitude,114.1)
  mode='cancel';await h.page.selectLocation();assert.equal(h.page.payload().locationLatitude,22.5)
  h.page.form.location+=' 会议室203';mode='cancel';await h.page.selectLocation();assert.equal(h.page.form.location,'深圳会展中心 会议室203');assert.equal(h.page.locationError.value,'')
  mode='failure';await h.page.selectLocation();assert.match(h.page.locationError.value,/位置权限/);assert.equal(h.page.form.location,'深圳会展中心 会议室203');assert.equal(h.page.busy.value,false)
  assert.equal(h.page.payload().locationLatitude,null);assert.equal(h.page.payload().locationLongitude,null)
})

test('stored map coordinates load, survive unchanged saves and clear on manual address edits',async()=>{
  const h=harness({record:activity({locationLatitude:22.5,locationLongitude:114.1})})
  h.page.id.value='activity-a';await h.page.load()
  assert.equal(h.page.payload().locationLatitude,22.5);assert.equal(h.page.payload().locationLongitude,114.1)
  h.page.form.location='新地址';assert.equal(h.page.payload().locationLatitude,null);assert.equal(h.page.payload().locationLongitude,null)
})
test('duplicate map taps and late selection after account switch or unload cannot overwrite form',async()=>{
  for(const action of ['switch','unload']){
    const d=deferred();let count=0;const h=harness({chooseActivityLocation:()=>{count++;return d.promise}})
    await h.page.load();h.fill();const pending=h.page.selectLocation();await h.page.selectLocation();assert.equal(count,1)
    if(action==='switch'){h.session.epoch++;h.session.token='token-b';h.page.form.location='新账号地址'}else h.unload()
    d.resolve({location:'旧结果',latitude:22.5,longitude:114.1});await pending;assert.notEqual(h.page.form.location,'旧结果')
  }
})
test('started activity preserves rich introduction and notice on contact-only save',async()=>{
  const delta={ops:[{insert:'已开始',attributes:{bold:true}}]}
  const h=harness({record:activity({lifecycle:'published',startsAt:'2020-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',descriptionDelta:delta,registrationNotice:'原须知',locationLatitude:22.5,locationLongitude:114.1})})
  h.page.id.value='activity-a';await h.page.load();h.page.updateDescription({text:'非法修改',delta:null});await h.page.selectLocation()
  h.page.registrationNotice.value='非法修改';h.page.form.consultationContact='新微信'
  const input=h.page.payload();assert.equal(input.registrationNotice,'原须知');assert.deepEqual(input.descriptionDelta,delta);assert.equal(input.consultationContact,'新微信')
  assert.equal(input.locationLatitude,22.5);assert.equal(input.locationLongitude,114.1)
})


test('common and historical fields copy only configuration, retain current ID and required choice', async () => {
  const h = harness({ record: activity({ questions: [{ id: 'q1', type: 'short_text', prompt: '原题', required: true, options: null }] }) })
  h.page.id.value = 'activity-a'; await h.page.load()
  const original = h.page.questions.value[0]
  h.page.beginQuestion(original)
  h.page.selectQuestionTemplate({ prompt: '行业', type: 'single', options: ['教育', '科技'] })
  assert.equal(h.page.editingQuestion.value.id, 'q1')
  assert.equal(h.page.editingQuestion.value.required, true)
  assert.equal(original.prompt, '原题')
  h.page.closeQuestion(); assert.equal(original.prompt, '原题')
  h.page.beginQuestion()
  assert.equal(h.page.editingQuestion.value.required, false)
  for (const prompt of h.page.commonQuestions) {
    h.page.selectQuestionTemplate({ prompt, type: 'short_text', options: null })
    assert.equal(h.page.editingQuestion.value.prompt, prompt)
  }
  assert.ok(!h.page.commonQuestions.includes('手机号'))
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.saveQuestion()
  assert.equal(h.page.payload().questions.length, 2)
  h.unload()
})

test('history paginates, retains earlier entries on failure, retries and ignores closed or switched sessions', async () => {
  const requests = []
  const h = harness({ apiOverrides: { activityQuestionHistory: offset => { const pending = deferred(); requests.push({ offset, ...pending }); return pending.promise } } })
  h.page.id.value = 'activity-a'; await h.page.load(); h.page.beginQuestion()
  const first = h.page.loadQuestionHistory()
  await h.page.loadQuestionHistory(); assert.equal(requests.length, 1)
  requests[0].resolve({items:[{prompt:'公司',type:'short_text',options:null}],hasMore:true}); await first
  const more = h.page.loadQuestionHistory(true)
  requests[1].reject(new Error('断网')); await more
  assert.equal(h.page.historyItems.value.length, 1)
  h.page.retryQuestionHistory(); assert.equal(requests[2].offset, 1)
  requests[2].resolve({items:[{prompt:'行业',type:'single',options:['A','B']}],hasMore:false})
  await setImmediate()
  assert.equal(h.page.historyItems.value.length, 2)
  assert.equal(h.page.historyHasMore.value, false)
  const old = h.page.loadQuestionHistory(); h.page.closeQuestion()
  requests[3].resolve({items:[{prompt:'旧',type:'short_text',options:null}],hasMore:false}); await old
  assert.equal(h.page.historyItems.value.length, 0)
  h.page.beginQuestion(); const switched = h.page.loadQuestionHistory(); h.session.epoch++
  requests[4].resolve({items:[{prompt:'旧账号',type:'short_text',options:null}],hasMore:false}); await switched
  assert.equal(h.page.historyItems.value.length, 0)
  assert.equal(h.page.historyOpen.value, false)
  h.unload()
})


test('activity image slots keep extras after cover removal and block save until a new cover is cropped', async () => {
  const h = harness({ record: activity({ coverUrl: '/old', imageUrls: ['/old','/second','/third'] }) })
  h.page.id.value = 'activity-a'; await h.page.load()
  assert.deepEqual(h.page.payload().imageUrls, ['/old','/second','/third'])
  h.page.removeImage(0)
  assert.deepEqual([...h.page.extraImages.value].filter(Boolean), ['/second','/third'])
  assert.throws(() => h.page.payload(), /封面/)
  await h.page.submit(); assert.equal(h.updates.length, 0)
  h.page.coverUrl.value = '/new'
  h.page.removeImage(1)
  assert.deepEqual(h.page.payload().imageUrls, ['/new','/third'])
  h.unload()
})

test('crop cancel and failed secondary upload preserve every existing image and form field', async () => {
  let uploads = 0
  const h = harness({ record: activity({ coverUrl: '/old', imageUrls: ['/old','/second'] }), chooseCover: async () => 'local-image', apiOverrides: { uploadCover: async () => { uploads++; throw new Error('上传失败') } } })
  h.page.id.value = 'activity-a'; await h.page.load()
  h.page.cropper.value.open = async () => null
  await h.page.changeImage(0)
  assert.equal(uploads, 0)
  assert.deepEqual(h.page.payload().imageUrls, ['/old','/second'])
  await h.page.changeImage(2)
  assert.equal(uploads, 1)
  assert.equal(h.page.form.title, '交流活动')
  assert.deepEqual(h.page.payload().imageUrls, ['/old','/second'])
  assert.equal(h.page.busy.value, false)
  h.unload()
})


test('original and cropped cover replace together, second upload failure preserves both previous URLs', async () => {
  let uploads = 0, failCrop = true
  const h = harness({ record: activity({ coverUrl: '/old-cover', coverSourceUrl: '/old-source', imageUrls: ['/old-cover','/second'] }), chooseCover: async () => ({ base64: 'original', mimeType: 'image/png' }), apiOverrides: {
    uploadCover: async base64 => { uploads++; if (base64 === 'cropped' && failCrop) throw new Error('裁剪图上传失败'); return { coverUrl: '/' + base64 } },
  } })
  h.page.id.value = 'activity-a'; await h.page.load()
  h.page.cropper.value.open = async () => ({ base64: 'cropped', mimeType: 'image/jpeg' })
  await h.page.changeImage(0)
  assert.equal(uploads, 2)
  assert.equal(h.page.coverUrl.value, '/old-cover')
  assert.equal(h.page.coverSourceUrl.value, '/old-source')
  assert.deepEqual(h.page.payload().imageUrls, ['/old-cover','/second'])
  failCrop = false; await h.page.changeImage(0)
  assert.equal(h.page.coverUrl.value, '/cropped')
  assert.equal(h.page.payload().coverSourceUrl, '/original')
  h.page.removeImage(0)
  assert.equal(h.page.coverSourceUrl.value, '')
  h.unload()
})

test('recrop reuses stored original without uploading it again; legacy falls back to existing cover', async () => {
  for (const source of ['/original', null]) {
    const paths = [], uploads = []
    const h = harness({ record: activity({ coverUrl: '/saved-cover', coverSourceUrl: source }), apiOverrides: { uploadCover: async base64 => { uploads.push(base64); return { coverUrl: '/new-crop' } } } })
    h.page.id.value = 'activity-a'; await h.page.load()
    h.page.cropper.value.open = async path => { paths.push(path); return { base64: 'cropped', mimeType: 'image/jpeg' } }
    await h.page.changeImage(0, true)
    assert.deepEqual(paths, [source || '/saved-cover'])
    assert.deepEqual(uploads, ['cropped'])
    assert.equal(h.page.payload().coverSourceUrl, source || '/saved-cover')
    h.unload()
  }
})

test('identity change between original and crop uploads discards source and skips crop upload', async () => {
  const pending = deferred(); let uploads = 0
  const h = harness({ chooseCover: async () => ({ base64: 'original', mimeType: 'image/png' }), apiOverrides: { uploadCover: () => { uploads++; return pending.promise } } })
  await h.page.load()
  const operation = h.page.changeImage(0)
  await setImmediate()
  h.session.epoch++
  pending.resolve({ coverUrl:'/late-source' })
  await operation
  assert.equal(uploads, 1)
  assert.equal(h.page.coverUrl.value, '')
  assert.equal(h.page.coverSourceUrl.value, '')
  h.unload()
})

test('participant visibility defaults private and contact questions cannot enter public payload', async () => {
  const h = harness({ record: activity({ questions: [{ id: 'q1', type: 'short_text', prompt: '公司', required: false, options: null }, { id: 'q2', type: 'short_text', prompt: '微信号', required: false, options: null }] }) })
  h.page.id.value = 'activity-a'
  await h.page.load()
  assert.equal(h.page.payload().questions[0].publicToParticipants, false)
  h.page.questions.value.forEach(q => { q.publicToParticipants = true })
  const input = h.page.payload()
  assert.equal(input.questions[0].publicToParticipants, true)
  assert.equal(input.questions[1].publicToParticipants, false)
  h.unload()
})

test('started activity can retract visibility and undo before saving, while private fields stay locked', async () => {
  const record = activity({ lifecycle: 'published', hasRegistrationEver: true, startsAt: '2020-01-01T00:00:00Z', endsAt: '2099-01-01T00:00:00Z', questions: [
    { id: 'q1', type: 'short_text', prompt: '公司', required: false, options: null, publicToParticipants: true },
    { id: 'q2', type: 'short_text', prompt: '职位', required: false, options: null, publicToParticipants: false },
  ] })
  const h = harness({ record }); h.page.id.value = record.id; await h.page.load()
  assert.equal(h.page.started.value, true)
  const [publicQuestion, privateQuestion] = h.page.questions.value
  h.page.changeVisibility(publicQuestion, false)
  assert.equal(h.page.payload().questions[0].publicToParticipants, false)
  h.page.changeVisibility(publicQuestion, true)
  assert.equal(h.page.payload().questions[0].publicToParticipants, true)
  h.page.changeVisibility(privateQuestion, true)
  assert.equal(h.page.payload().questions[1].publicToParticipants, false)
  h.page.busy.value = true
  h.page.changeVisibility(publicQuestion, false)
  assert.equal(publicQuestion.publicToParticipants, true)
  h.page.busy.value = false
  h.api.managedActivity = async () => ({ ...record, questions: record.questions.map(q => ({ ...q, publicToParticipants: false })) })
  await h.page.load()
  assert.equal(h.page.visibilityDisabled(h.page.questions.value[0]), true)
  h.unload()
})
test('choosing a historical question clears a previous public setting', async () => {
  const h = harness(); h.page.beginQuestion(); h.page.editingQuestion.value.publicToParticipants = true
  h.page.selectQuestionTemplate({ prompt: '邮箱', type: 'short_text', options: null })
  assert.equal(h.page.editingQuestion.value.publicToParticipants, false)
  h.unload()
})


test('new questions after registration require an explicit required/optional choice and remain private', async () => {
  const h = harness({ record: activity({ hasRegistrationEver: true, questions: [{ id: 'old', prompt: '旧题', type: 'short_text', required: true, options: null }] }) })
  h.page.id.value = 'activity-a'; await h.page.load()
  h.page.beginQuestion()
  assert.equal(h.page.editingQuestion.value.required, false)
  h.page.editingQuestion.value.prompt = '新问题'
  h.page.saveQuestion()
  assert.match(h.page.questionError.value, /明确选择/)
  assert.equal(h.page.questions.value.length, 1)
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.editingQuestion.value.required = true
  h.page.saveQuestion()
  const added = h.page.questions.value[1]
  assert.equal(added.required, true)
  assert.equal(h.page.visibilityDisabled(added), true)
  h.page.changeVisibility(added, true)
  assert.equal(added.publicToParticipants, false)
  h.page.moveQuestion(1, 0)
  await h.page.load()
  assert.equal(h.page.questions.value[0].prompt, '新问题')
  h.page.beginQuestion(h.page.questions.value[0])
  assert.equal(h.page.editingQuestion.value.prompt, '新问题')
  h.unload()
})

test('batch selection uses remaining slots, crops only cover and preserves nine-image order', async () => {
  let limit, uploads = 0
  const h = harness({ chooseImages: async count => { limit = count; return Array.from({ length: count }, (_, i) => 'image-' + i) }, apiOverrides: { uploadCover: async () => ({ coverUrl: '/uploaded-' + ++uploads }) } })
  await h.page.load(); h.fill()
  const crops = []
  h.page.cropper.value.open = async path => { crops.push(path); return 'cropped' }
  await h.page.addImages()
  assert.equal(limit, 9)
  assert.deepEqual(crops, ['image-0'])
  assert.equal(h.page.payload().imageUrls.length, 9)
  assert.equal(h.page.coverSourceUrl.value, '/uploaded-1')
  assert.deepEqual(h.page.payload().imageUrls, Array.from({ length: 9 }, (_, i) => '/uploaded-' + (i + 2)))
  h.page.removeImage(4); await h.page.addImages()
  assert.equal(limit, 1)
  assert.equal(h.page.payload().imageUrls.length, 9)
  h.unload()
})

test('promoting an extra image crops it and moves it first; cancellation preserves all images', async () => {
  const h = harness({ record: activity({ coverUrl: '/old', imageUrls: ['/old','/two','/three'] }), apiOverrides: { uploadCover: async () => ({ coverUrl: '/cropped' }) } })
  h.page.id.value = 'activity-a'; await h.page.load()
  h.page.cropper.value.open = async () => null
  await h.page.promoteImage(2)
  assert.deepEqual(h.page.payload().imageUrls, ['/old','/two','/three'])
  h.page.cropper.value.open = async path => { assert.equal(path, '/three'); return 'crop' }
  await h.page.promoteImage(2)
  assert.deepEqual(h.page.payload().imageUrls, ['/cropped','/old','/two'])
  assert.equal(h.page.coverSourceUrl.value, '/three')
  h.unload()
})

test('batch failure retains successful uploads and does not discard the form', async () => {
  let attempts = 0
  const h = harness({ record: activity({ coverUrl: '/cover' }), chooseImages: async () => ['one','two'], apiOverrides: { uploadCover: async () => { if (++attempts === 2) throw new Error('上传失败'); return { coverUrl: '/one' } } } })
  h.page.id.value = 'activity-a'; await h.page.load()
  await h.page.addImages()
  assert.deepEqual(h.page.payload().imageUrls, ['/cover','/one'])
  assert.match(h.page.coverError.value, /已上传图片已保留/)
  assert.equal(h.page.busy.value, false)
  assert.equal(h.page.form.title, '交流活动')
  h.unload()
})


test('只浏览报名设置和预览不产生空草稿，也不覆盖选择重新填写前的内容', async () => {
  const storage = new Map()
  const first = harness({ storage })
  await first.page.load()
  first.page.changeStep(1)
  first.page.flushManualDraft()
  first.page.changeStep(2)
  first.unload()
  assert.equal(storage.size, 0)

  const writer = harness({ storage })
  await writer.page.load()
  writer.page.form.title = '创始人共读会'
  writer.page.changeStep(1)
  writer.unload()
  const [[key, saved]] = storage
  const fresh = harness({ storage, showModal: options => options.success({ cancel: true }) })
  await fresh.page.load()
  fresh.page.changeStep(2)
  fresh.unload()
  assert.equal(storage.get(key), saved)

  const empty = JSON.parse(saved)
  empty.form.title = ''
  storage.set(key, JSON.stringify(empty))
  let prompts = 0
  const prior = harness({ storage, showModal: options => { prompts++; options.success({ confirm: true }) } })
  await prior.page.load()
  assert.equal(prompts, 0)
  assert.equal(prior.page.step.value, 0)
  prior.unload()
})

test('manual create survives immediate back and restores only for its owner; server save consumes the draft', async () => {
  const storage = new Map()
  const first = harness({storage})
  await first.page.load()
  first.page.form.title = '手填到一半'
  first.page.registrationNotice.value = '带笔记本'
  first.page.step.value = 1
  first.page.beginQuestion()
  first.page.editingQuestion.value.prompt = '第几期'
  first.unload()
  assert.equal(first.creates.length, 0)
  const other = harness({storage})
  other.session.member.id = 'member-b'
  await other.page.load()
  assert.equal(other.page.form.title, '')
  other.unload()
  const fresh = harness({storage, showModal: options => options.success({cancel:true})})
  await fresh.page.load()
  assert.equal(fresh.page.form.title, '')
  fresh.unload()
  assert.equal(storage.size, 1)
  const decision = deferred()
  const resumed = harness({storage, showModal: options => decision.resolve(options)})
  const loading = resumed.page.load()
  const prompt = await decision.promise
  assert.equal(prompt.confirmText, '恢复草稿')
  assert.equal(resumed.page.form.title, '')
  prompt.success({confirm:true})
  await loading
  assert.equal(resumed.page.form.title, '手填到一半')
  assert.equal(resumed.page.step.value, 1)
  assert.equal(resumed.page.registrationNotice.value, '带笔记本')
  assert.equal(resumed.page.editingQuestion.value.prompt, '第几期')
  resumed.page.closeQuestion()
  resumed.fill()
  await resumed.page.submit()
  resumed.unload()
  assert.equal(resumed.creates.length, 1)
  assert.equal(storage.size, 0)
})

test('non-registered users cannot enter a new or existing draft, but can edit their published activity', async () => {
  const access = {communityAccess: async () => ({isRegistered:false})}
  for (const id of ['', 'activity-a']) {
    const h = harness({apiOverrides:access})
    h.page.id.value = id
    await h.page.load()
    assert.equal(h.page.membershipRequired.value, true)
    assert.equal(h.page.showForm.value, false)
    assert.equal(h.page.error.value, '')
    assert.equal(h.page.source.value, null)
    await h.page.submit(true)
    assert.deepEqual(h.creates, []); assert.deepEqual(h.updates, [])
    h.unload()
  }
  const h = harness({apiOverrides:access, record:activity({lifecycle:'published'})})
  h.page.id.value = 'activity-a'; await h.page.load()
  assert.equal(h.page.error.value, '')
  assert.equal(h.page.membershipRequired.value, false)
  assert.equal(h.page.showForm.value, true)
  assert.equal(h.page.source.value.lifecycle, 'published')
  h.unload()
})

test('failure to check membership shows the retry error and can recover', async () => {
  const h = harness({ apiOverrides: { communityAccess: async () => { throw new Error('网络连接失败') } } })
  await h.page.load()
  assert.equal(h.page.membershipRequired.value, false)
  assert.equal(h.page.showForm.value, false)
  assert.equal(h.page.error.value, '网络连接失败')
  h.api.communityAccess = async () => ({ isRegistered: true })
  await h.page.load()
  assert.equal(h.page.showForm.value, true)
  h.unload()
})


test('AI optional settings carries confirmed required fields, images and map coordinates into the publish payload', async () => {
  const draft = {
    title:'同行交流', description:'交流实践案例', location:'深圳会议室',
    startsAt:'2099-11-20T14:00:00+08:00', endsAt:'2099-11-20T16:00:00+08:00',
    registrationDeadline:null, capacity:null, feeType:'free', feeAmountCents:null, questions:[],
    imageUrls:['/cover.jpg','/extra.jpg'], coverUrl:'/cover.jpg', coverSourceUrl:'/original.jpg',
    latitude:22.53, longitude:113.95,
  }
  const saved = []
  const h = harness({ loadOptions:{aiDraft:'1',optionalOnly:'1'}, stagedDraft:{draft,consultationContact:'组织者微信',onSaved:id=>saved.push(id)} })
  await h.page.load()
  assert.equal(h.page.optionalOnly.value,true)
  assert.equal(h.page.form.title,draft.title)
  assert.equal(h.page.form.consultationContact,'组织者微信')
  const input = h.page.payload()
  assert.equal(input.startsAt,'2099-11-20T06:00:00.000Z')
  assert.equal(input.endsAt,'2099-11-20T08:00:00.000Z')
  assert.deepEqual(input.imageUrls,draft.imageUrls)
  assert.equal(input.coverSourceUrl,draft.coverSourceUrl)
  assert.equal(input.locationLatitude,22.53)
  assert.equal(input.locationLongitude,113.95)
  assert.equal(input.description,draft.description)
  h.page.changeStep(1)
  h.page.changeStep(2)
  assert.equal(h.page.step.value,1)
  await h.page.submit(true)
  assert.equal(h.creates.length,0)
  assert.deepEqual(h.publishes,[])
  await h.page.submit(false)
  assert.deepEqual(saved,['activity-a'])
  assert.deepEqual(h.navigations,['back'])
  h.unload()
})

test('optional-only query does not affect the manual editor and a missing AI draft leaves the full form available', async () => {
  const manual = harness({loadOptions:{optionalOnly:'1'}})
  assert.equal(manual.page.optionalOnly.value,false)
  manual.unload()
  const missing = harness({loadOptions:{aiDraft:'1',optionalOnly:'1'}})
  await missing.page.load()
  assert.equal(missing.page.optionalOnly.value,false)
  missing.unload()
})

test('common question presets set explicit commonField markers, reject duplicates, and clear markers on rename or type change without guessing', async () => {
  const h = harness({ record: activity({ questions: [] }) })
  h.page.id.value = 'activity-a'; await h.page.load()
  assert.deepEqual(h.page.commonQuestions, ['姓名或昵称', '性别', '公司或组织', '职位'])

  for (const [prompt, expected] of [['姓名或昵称', 'name'], ['公司或组织', 'company'], ['职位', 'position'], ['性别', null]]) {
    h.page.beginQuestion()
    h.page.selectCommonQuestion(prompt)
    assert.equal(h.page.editingQuestion.value.commonField, expected)
    assert.equal(h.page.editingQuestion.value.type, 'short_text')
    h.page.editingQuestion.value.requirementConfirmed = true
    h.page.saveQuestion()
  }
  assert.deepEqual(h.page.questions.value.map(q => [q.prompt, q.commonField]), [
    ['姓名或昵称', 'name'],
    ['公司或组织', 'company'],
    ['职位', 'position'],
    ['性别', null],
  ])

  // Duplicate commonField in the same activity is rejected
  h.page.beginQuestion()
  h.page.selectCommonQuestion('职位')
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.saveQuestion()
  assert.match(h.page.questionError.value, /职位.*最多/)
  assert.equal(h.page.questions.value.length, 4)
  h.page.closeQuestion()

  // Manual same-name input and historical template never guess commonField
  h.page.beginQuestion()
  h.page.editingQuestion.value.prompt = '职位'
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.saveQuestion()
  assert.equal(h.page.questions.value[4].commonField, null)

  h.page.beginQuestion()
  h.page.selectQuestionTemplate({ prompt: '公司或组织', type: 'short_text', options: null })
  assert.equal(h.page.editingQuestion.value.commonField, null)
  h.page.editingQuestion.value.requirementConfirmed = true
  h.page.saveQuestion()
  assert.equal(h.page.questions.value[5].commonField, null)

  // Renaming clears commonField and typing the original label back does not guess it back
  h.page.beginQuestion(h.page.questions.value[0])
  assert.equal(h.page.editingQuestion.value.commonField, 'name')
  h.page.editingQuestion.value.prompt = '英文名'
  assert.equal(h.page.editingQuestion.value.commonField, null)
  h.page.editingQuestion.value.prompt = '姓名或昵称'
  assert.equal(h.page.editingQuestion.value.commonField, null)
  h.page.saveQuestion()
  assert.equal(h.page.questions.value[0].commonField, null)

  // Changing type away from short_text clears commonField
  h.page.beginQuestion(h.page.questions.value[1])
  assert.equal(h.page.editingQuestion.value.commonField, 'company')
  h.page.editingQuestion.value.type = 'long_text'
  assert.equal(h.page.editingQuestion.value.commonField, null)
  h.page.saveQuestion()
  assert.equal(h.page.questions.value[1].commonField, null)

  // Keeping prompt and type while editing required preserves commonField
  h.page.beginQuestion(h.page.questions.value[2])
  h.page.editingQuestion.value.required = true
  h.page.saveQuestion()
  assert.equal(h.page.questions.value[2].commonField, 'position')

  assert.deepEqual(h.page.payload().questions.map(q => q.commonField), [null, null, 'position', null, null, null])
  h.unload()
})

test('commonField survives reopen, manual draft restore, repeat copy, and stays unset for AI drafts', async () => {
  const savedQuestions = [
    { id: 'q1', type: 'short_text', commonField: 'name', prompt: '姓名或昵称', required: true, options: null, publicToParticipants: false },
    { id: 'q2', type: 'short_text', commonField: 'position', prompt: '职位', required: false, options: null, publicToParticipants: false },
  ]

  // Reopen existing activity
  const reopen = harness({ record: activity({ questions: savedQuestions }) })
  reopen.page.id.value = 'activity-a'; await reopen.page.load()
  assert.deepEqual(reopen.page.payload().questions.map(q => q.commonField), ['name', 'position'])
  reopen.unload()

  // Repeat copy preserves commonField without copying question IDs
  const repeat = harness({ loadOptions: { repeatOf: 'activity-a' }, record: activity({ questions: savedQuestions }) })
  await repeat.page.load()
  assert.deepEqual(repeat.page.questions.value.map(q => ({ id: q.id, commonField: q.commonField })), [
    { id: undefined, commonField: 'name' },
    { id: undefined, commonField: 'position' },
  ])
  repeat.unload()

  // Manual draft save and restore preserves commonField
  const storage = new Map()
  const first = harness({ storage })
  await first.page.load()
  first.page.beginQuestion()
  first.page.selectCommonQuestion('职位')
  first.page.editingQuestion.value.requirementConfirmed = true
  first.page.saveQuestion()
  first.page.flushManualDraft()
  first.unload()

  const restored = harness({ storage })
  await restored.page.load()
  assert.equal(restored.page.questions.value[0].commonField, 'position')
  restored.unload()

  // AI draft never guesses commonField even for matching prompts
  const ai = harness({
    loadOptions: { aiDraft: '1' },
    stagedDraft: {
      consultationContact: '组织者微信',
      draft: {
        title: '茶话会', description: '自由交流', location: '深圳',
        startsAt: '2099-11-20T14:00:00+08:00', endsAt: '2099-11-20T16:00:00+08:00',
        registrationDeadline: null, capacity: null, feeType: 'free', feeAmountCents: null,
        questions: [
          { prompt: '姓名或昵称', type: 'short_text', required: true, options: null },
          { prompt: '职位', type: 'short_text', required: false, options: null },
        ],
      },
    },
  })
  await ai.page.load()
  assert.deepEqual(ai.page.questions.value.map(q => q.commonField), [null, null])
  assert.deepEqual(ai.page.payload().questions.map(q => q.commonField), [null, null])
  ai.unload()
})
