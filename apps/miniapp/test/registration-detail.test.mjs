import * as avatarArea from './avatar-area-fixture.mjs'
import { setImmediate } from 'node:timers'
import { URL } from 'node:url'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
const require = createRequire(import.meta.url)
const { reactive, effectScope } = require('vue')
const activity = { organizer: { memberId: 'organizer-id' }, feeType: 'free', consultationContact: 'private contact' }
const registration = { status: 'active', contactPhone: 'private phone', answers: [{ questionId: 'q1', value: ['one', 'two'] }] }

test('roster entry opens the list page with the current activity context', async t => {
  const h = harness(t)
  h.page.viewRoster(); assert.deepEqual(h.navigated, [])
  await h.loaded(); h.page.viewRoster()
  assert.deepEqual(h.navigated, ['/pages/activity/people?id=activity-id&kind=roster'])
})

test('calendar defaults to one hour and calls native capability only after confirmation; duplicate clicks are locked', async t => {
  const h = harness(t); await h.loaded()
  h.page.showCalendar()
  assert.equal(h.page.reminderIndex.value, 4)
  assert.equal(h.calendars.length, 0)
  h.page.reminderIndex.value = 2
  const pending = h.page.saveCalendar(); await h.page.saveCalendar()
  assert.equal(h.calendars.length, 1)
  assert.equal(h.calendars[0].args[1], 2)
  h.calendars[0].resolve(true); await pending
  assert.equal(h.page.calendarOpen.value, false)
  assert.equal(h.toasts.length, 1)
})

test('calendar cancellation remains retryable and old completion cannot change another session', async t => {
  const h = harness(t); await h.loaded(); h.page.showCalendar()
  const first = h.page.saveCalendar(); h.calendars[0].resolve(false); await first
  assert.equal(h.toasts.length, 0)
  assert.equal(h.page.calendarBusy.value, false)
  const second = h.page.saveCalendar(); h.session.epoch++
  h.calendars[1].resolve(true); await second
  assert.equal(h.toasts.length, 0)
  assert.equal(h.page.calendarOpen.value, false)
})

test('map failure is shown, retries work and duplicate navigation is prevented', async t => {
  const h = harness(t); await h.loaded()
  const first = h.page.openMap(); await h.page.openMap()
  assert.equal(h.maps.length, 1)
  h.maps[0].reject(new Error('活动尚未设置地图位置')); await first
  assert.match(h.page.toolsError.value, /地图位置/)
  const second = h.page.openMap(); h.maps[1].resolve(); await second
  assert.equal(h.page.toolsError.value, '')
})
function harness(t) {
  const session = reactive({ token: 'a', epoch: 0, member: { displayName: 'member a' } })
  const requests = [], modals = [], cancelled = [], navigated = [], calendars = [], maps = [], toasts = []
  let hide, unload, shareTarget
  const deps = {
    '@/services/avatar-area': avatarArea, '@/components/business/AvatarActions.vue': {},
    '@dcloudio/uni-app': { onShareAppMessage() {}, onLoad(fn) { fn({ id: 'activity-id' }) }, onShow() {}, onHide(fn) { hide = fn }, onUnload(fn) { unload = fn } },
    '@/services/api': { api: {
      activity: () => Promise.resolve(activity),
      myRegistration: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
      cancel: id => { cancelled.push(id); return Promise.resolve() }
    }, ApiError: class extends Error {}, errorMessage: e => e.message },
    '@/services/wechat/page-share': { usePageShare: target => { shareTarget = target; return { shareReady: { value: false }, shareError: { value: '' }, shareBusy: { value: false }, retryShare() {} } } },
    '@/services/api/environment': { mediaUrl: value => value },
    '@/services/presentation': { canEdit: () => true, canCancel: () => true },
    '@/services/navigation': { routes: { memberCard: '/pages/member/card', detail: '/pages/activity/detail', activityPeople: '/pages/activity/people' }, navigate: value => navigated.push(value), loginPage() {} },
    '@/stores/session': { useSessionStore: () => session },
    '@/components/base/RequestState.vue': {},
    '@/services/wechat/activity-tools': { defaultReminderIndex: 4, calendarReminders: [], addActivityCalendar: (...args) => new Promise((resolve, reject) => calendars.push({args, resolve, reject})), openActivityLocation: (...args) => new Promise((resolve, reject) => maps.push({args, resolve, reject})) }
  }
  const source = readFileSync(new URL('../src/pages/registration/detail.vue', import.meta.url), 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
  const code = ts.transpileModule(source + '\nexport {load,cancel,organizer,avatarTarget,answer,activity,registration,error,busy,showCalendar,saveCalendar,calendarOpen,calendarBusy,reminderIndex,toolsError,openMap,viewRoster};', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const page = {}, scope = effectScope()
  scope.run(() => new Function('require', 'exports', 'uni', code)(name => deps[name] || require(name), page, {
    showToast: value => toasts.push(value),
    showModal: options => new Promise(resolve => modals.push(Object.assign(resolve, { options }))),
  }))
  t.after(() => scope.stop())
  const loaded = async () => { const pending = page.load(); requests.at(-1).resolve(registration); await pending }
  return { session, page, requests, modals, cancelled, navigated, calendars, maps, toasts, loaded, shareTarget: () => shareTarget(), hide: () => hide(), unload: () => unload() }
}
test('late private response cannot restore old account data; identity change clears immediately', async t => {
  const h = harness(t); await h.loaded()
  assert.equal(h.page.registration.value.contactPhone, 'private phone')
  const pending = h.page.load()
  h.session.token = 'b'
  assert.equal(h.page.registration.value, null)
  h.requests.at(-1).resolve(registration); await pending
  assert.equal(h.page.activity.value, null)
  assert.equal(h.page.registration.value, null)
})
test('cancel modal confirmation is invalid after a session change or page hiding', async t => {
  const h = harness(t); await h.loaded()
  const first = h.page.cancel(); await h.page.cancel()
  assert.equal(h.modals.length, 1)
  h.session.epoch++; h.modals[0]({ confirm: true }); await first
  assert.deepEqual(h.cancelled, [])
  await h.loaded(); const second = h.page.cancel(); h.hide(); h.modals[1]({ confirm: true }); await second
  assert.deepEqual(h.cancelled, [])
})
test('cancel requires explicit confirmation and reloads the actual registration after success', async t => {
  const h = harness(t); await h.loaded()
  const declined = h.page.cancel()
  assert.equal(h.modals[0].options.cancelText, '保留报名')
  assert.equal(h.modals[0].options.confirmText, '确认取消')
  h.modals[0]({ confirm: false }); await declined
  assert.deepEqual(h.cancelled, [])
  const accepted = h.page.cancel(); h.modals[1]({ confirm: true }); await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(h.cancelled, ['activity-id'])
  h.requests.at(-1).resolve({ ...registration, status: 'cancelled' }); await accepted
  assert.equal(h.page.registration.value.status, 'cancelled')
  assert.equal(h.page.busy.value, false)
})
test('unload rejects late private errors and answers remain dynamic', async t => {
  const h = harness(t); await h.loaded()
  assert.equal(h.page.answer('q1'), 'one、two'); assert.equal(h.page.answer('missing'), '未填写')
  h.page.organizer(); assert.equal(h.page.avatarTarget.value.memberId, 'organizer-id')
  assert.deepEqual(h.navigated, [])
  const pending = h.page.load(); h.unload(); h.requests.at(-1).reject(new Error('old failure')); await pending
  assert.equal(h.page.error.value, '')
  assert.equal(h.page.registration.value, null)
})

test('registration details share only their public activity target and disable removed content', async t => {
  const h = harness(t); assert.equal(h.shareTarget(), null); await h.loaded()
  const target = h.shareTarget(); assert.deepEqual(Object.keys(target).sort(), ['id', 'path', 'title'])
  assert.equal(target.path, '/pages/activity/detail'); assert.equal(target.id, 'activity-id')
  assert.doesNotMatch(JSON.stringify(target), /private|answers|contactPhone/)
  h.page.activity.value = { ...activity, registrationState: 'removed' }; assert.equal(h.shareTarget(), null)
})
