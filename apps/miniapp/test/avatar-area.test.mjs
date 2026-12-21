import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import { URL } from 'node:url'
import * as vue from 'vue'
import ts from 'typescript'
import { spaceDependency } from './space-fixture.mjs'

function compile(path, dependencies, names = '', globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const script = path.endsWith('.vue') ? source.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1] : source
  const { outputText } = ts.transpileModule(script + (names ? '\nexport { ' + names + ' }' : ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  new Function('exports', 'require', ...Object.keys(globals), outputText)(exports, name => dependencies[name] || spaceDependency(name), ...Object.values(globals))
  return exports
}

test('return from a feature restores the same avatar and freshly loads its relationship', async () => {
  const hooks = {}
  const person = { memberId: 'target-a', displayName: '周宁', avatarUrl: '/portrait-a' }
  const session = vue.reactive({ token: 'member-a', epoch: 0, member: { id: 'self-a', profileComplete: true } })
  const deps = {
    vue: { ...vue, provide() {} },
    '@dcloudio/uni-app': { onShow(fn) { hooks.show = fn }, onHide(fn) { hooks.hide = fn } },
    '@/stores/session': { useSessionStore: () => session },
  }
  const scope = vue.effectScope()
  try {
    const area = scope.run(() => compile('../src/services/avatar-area.ts', deps).useAvatarArea())
    area.openAvatar(person)
    const queries = [], navigations = [], events = []
    const props = vue.reactive({
      get target() { return area.avatarTarget.value || person },
      get active() { return area.avatarVisible.value && !!area.avatarTarget.value },
      get revision() { return area.avatarRevision.value },
    })
    const component = scope.run(() => compile('../src/components/business/AvatarActions.vue', {
      ...deps,
      '@/services/api': { api: { memberSocial(id) { return new Promise(resolve => queries.push({ id, resolve })) },
        async followMember(id, next) { assert.equal(id, person.memberId); assert.equal(next, false) },
      }, errorMessage: e => e.message },
      '@/services/api/environment': { mediaUrl: url => url },
      '@/services/navigation': { navigate: url => navigations.push(url), routes: { memberCard: '/cards' } },
    }, 'openCard, relation, mutate, followDisabled, friendDisabled, friendText', { defineProps: () => props, withDefaults: value => value, defineEmits: () => name => events.push(name) }))
    assert.equal(queries[0].id, person.memberId)
    assert.equal(component.followDisabled.value, true)
    assert.equal(component.friendDisabled.value, true)
    queries[0].resolve({ following: false, friendship: 'outgoing' })
    await setImmediate()
    assert.equal(component.friendText.value, '待通过')
    assert.equal(component.friendDisabled.value, true)
    assert.equal(component.followDisabled.value, false)
    component.openCard()
    assert.deepEqual(navigations, ['/cards?id=target-a&mode=simple'])
    hooks.hide()
    await setImmediate()
    assert.equal(props.active, false)
    hooks.show()
    await setImmediate()
    assert.equal(props.active, true)
    assert.deepEqual(area.avatarTarget.value, person)
    assert.equal(queries[1].id, person.memberId)
    queries[1].resolve({ following: true, friendship: 'friends' })
    await setImmediate()
    assert.deepEqual(component.relation.value, { following: true, friendship: 'friends' })
    assert.equal(component.friendDisabled.value, false)
    const unfollow = component.mutate('follow')
    await setImmediate()
    assert.deepEqual(events, ['followChange'])
    queries[2].resolve({ following: false, friendship: 'friends' })
    await unfollow
    assert.equal(component.relation.value.following, false)
  } finally { scope.stop() }
})

test('account changes clear the retained target before returning to the origin', async () => {
  const hooks = {}
  const session = vue.reactive({ epoch: 0, member: { id: 'self-a' } })
  const scope = vue.effectScope()
  try {
    const area = scope.run(() => compile('../src/services/avatar-area.ts', {
      vue: { ...vue, provide() {} },
      '@dcloudio/uni-app': { onShow(fn) { hooks.show = fn }, onHide(fn) { hooks.hide = fn } },
      '@/stores/session': { useSessionStore: () => session },
    }).useAvatarArea())
    area.openAvatar({ memberId: 'target-b' })
    hooks.hide()
    session.epoch++
    session.member = { id: 'self-b' }
    await vue.nextTick()
    hooks.show()
    assert.equal(area.avatarTarget.value, null)
  } finally { scope.stop() }
})


test('following feed loads authenticated posts and refreshes after unfollow without closing the avatar', async () => {
  const hooks = {}, loads = []
  const session = vue.reactive({ token: 'member-a', epoch: 0, member: { profileComplete: true } })
  const area = { avatarTarget: vue.ref({ memberId: 'target-a' }), closeAvatar() { area.avatarTarget.value = null } }
  let gate, profileAllowed = true
  const scope = vue.effectScope()
  try {
    const page = scope.run(() => compile('../src/pages/circle/index.vue', {
      vue,
      '@dcloudio/uni-app': new Proxy({}, { get: (_, name) => fn => (hooks[name] ??= []).push(fn) }),
      '@/stores/session': { useSessionStore: () => session },
      '@/services/platform-brand': { usePlatformBrand() {} },
      '@/services/avatar-area': { useAvatarArea: () => area },
      '@/services/wechat/page-share': { usePageShare: () => ({}) },
      '@/services/navigation': {
        routes: { circle: '/pages/circle/index' },
        requireProfile: () => gate ?? Promise.resolve(profileAllowed),
      },
      '@/services/api': { api: { circlePosts: q => loads.push(q), circleInbox: async () => ({ items: [], total: 0 }) } },
      '@/services/circle-inbox': { waitForCircleNoticeReads: async () => {} },
      '@/services/circle': {
        circleCategories: [],
        useCircleList: fetch => ({ load: () => fetch(0), refresh: () => fetch(0), pause() {}, clear() {} }),
      },
    }, 'selectFeed, refreshFollowFeed'))
    for (const enter of hooks.onShow) enter()
    profileAllowed = false
    await page.selectFeed(true)
    assert.deepEqual(loads.map(q => q.following), [false])
    profileAllowed = true
    let releaseGate
    gate = new Promise(resolve => { releaseGate = resolve })
    const pending = page.selectFeed(true)
    await page.selectFeed(false)
    releaseGate(true)
    await pending
    assert.deepEqual(loads.map(q => q.following), [false])

    gate = undefined
    await page.selectFeed(true)
    page.refreshFollowFeed()
    assert.deepEqual(loads.map(q => q.following), [false, true, true])
    assert.equal(area.avatarTarget.value.memberId, 'target-a')

    session.epoch++
    assert.deepEqual(loads.map(q => q.following), [false, true, true, false])
    hooks.onTabItemTap[0]()
    assert.equal(area.avatarTarget.value, null)
  } finally { scope.stop() }
})
