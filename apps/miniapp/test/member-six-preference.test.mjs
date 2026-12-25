import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { URL } from 'node:url'
import * as vue from 'vue'
import ts from 'typescript'
import * as avatarArea from './avatar-area-fixture.mjs'

class ApiError extends Error {
  constructor(status) { super('在册资格已变化'); this.status = status }
}
const first = { communityId: 'a', label: '南湾商会', fullName: '南湾企业家商会', names: ['副会长', '秘书长', '理事'], preferred: true }
const second = { communityId: 'b', label: '同创会', names: ['理事'] }
const unassigned = { communityId: 'c', label: '读书会', names: [] }
const list = (...items) => ({ items, hasMore: false })
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')

function harness(t) {
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const calls = [], saves = [], routes = [], alerts = [], storage = new Map()
  const session = vue.reactive({ token: 'one', epoch: 1, member: { id: 'rose', profileComplete: true } })
  const api = {
    personalTitles: async offset => { calls.push(offset); return list(first, second, unassigned) },
    setFavorite: async id => { saves.push(id) },
    cardSettings: async () => ({ showEmail: false, friendFields: [] }),
    profileDetails: async () => ({}),
  }
  const uni = {
    navigateBack: () => routes.push('back'),
    showToast: ({ title }) => alerts.push(title), stopPullDownRefresh() {},
    getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key), showModal: async () => ({ confirm: true }),
  }
  function mount(file, expose) {
    const hooks = {}, page = {}
    const deps = {
      vue, '@/services/avatar-area': avatarArea,
      '@/services/api': { api, ApiError, errorMessage: e => e.message, refreshMember: async () => session.member },
      '@/services/api/environment': { API_BASE_URL: 'http://local' },
      '@/services/wechat': { bootstrapIdentity: async () => {} },
      '@/services/member-card': { emptySettings: () => ({ showEmail: false }) },
      '@/stores/session': { useSessionStore: () => session },
      '@/services/navigation': { routes: { identityDisplay: '/pages/community/identity-display' }, navigate: url => routes.push(url), hasPreviousPage: () => true },
      '@dcloudio/uni-app': Object.fromEntries(['onShow', 'onReachBottom', 'onPullDownRefresh', 'onHide', 'onUnload'].map(key => [key, fn => { hooks[key] = fn }])),
    }
    const script = source(file).match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
    const code = ts.transpileModule(script + '\nexport { ' + expose + ' }', {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    scope.run(() => new Function('exports', 'require', 'uni', code)(page, name => deps[name], uni))
    return { page, hooks }
  }
  return {
    ...mount('pages/community/identity-display.vue', 'rows,selected,preferred,choose,example,describes,save,load,error,more,busy,warning,needsProfile'),
    api, uni, session, calls, saves, routes, storage, alerts,
    card: () => mount('pages/member/card-settings.vue', 'settings,friendFields,identitySummary,editIdentity,load'),
  }
}

test('原名片设置进入展示页，返回仅刷新优先身份，保留未提交的会员和好友开关', async t => {
  const h = harness(t)
  const card = h.card()
  await card.page.load()
  assert.equal(card.page.identitySummary.value, '优先展示 南湾商会 · 副会长')
  card.page.settings.showEmail = true
  card.page.friendFields.value = ['wechatId']
  card.page.editIdentity()
  assert.deepEqual(h.routes, ['/pages/community/identity-display'])
  await h.hooks.onShow()
  h.page.choose('b')
  assert.equal(h.page.preferred.value, 'a')
  assert.equal(h.page.example.value.communityId, 'b')
  assert.deepEqual(h.saves, [])
  await h.page.save()
  assert.deepEqual(h.saves, ['b'])
  assert.equal(h.routes.at(-1), 'back')
  h.api.personalTitles = async () => list({ ...second, preferred: true })
  card.hooks.onShow()
  await setImmediate()
  assert.equal(card.page.identitySummary.value, '优先展示 同创会 · 理事')
  assert.equal(card.page.settings.showEmail, true)
  assert.deepEqual(card.page.friendFields.value, ['wechatId'])
  assert.equal(h.storage.size, 0)
})

test('主次职务完整，未分配职务仍可选在册社群，系统选择只提交空标识', async t => {
  const { page, hooks, saves } = harness(t)
  await hooks.onShow()
  assert.equal(page.describes(first), '南湾企业家商会 · 兼任秘书长、理事')
  assert.equal(page.describes(unassigned), '读书会 · 尚未分配职务')
  page.choose('c')
  assert.equal(page.example.value.names.length, 0)
  assert.equal(page.selected.value, 'c')
  page.choose('')
  assert.equal(page.example.value.communityId, 'a')
  await page.save()
  assert.deepEqual(saves, [''])
})

test('追加失败保留前页，原偏移重试，后页首选可恢复，合并去重并阻止重复触底', async t => {
  const { api, page, hooks, calls } = harness(t)
  api.personalTitles = async offset => {
    calls.push(offset)
    if (!offset) return { items: [second], hasMore: true }
    if (calls.length === 2) throw new Error('网络失败')
    return list(second, first)
  }
  await hooks.onShow()
  hooks.onReachBottom(); hooks.onReachBottom()
  await setImmediate()
  assert.equal(page.error.value, '网络失败')
  assert.equal(page.rows.value.length, 1)
  await page.load(true)
  assert.deepEqual(page.rows.value.map(item => item.communityId), ['b', 'a'])
  assert.equal(page.selected.value, 'a')
  assert.equal(page.more.value, false)
  hooks.onReachBottom()
  assert.deepEqual(calls, [0, 1, 1])
})

test('同一环境和本人恢复选择前询问，离开不改已生效设置，放弃清除草稿', async t => {
  const h = harness(t)
  await h.hooks.onShow()
  h.page.choose('b')
  assert.deepEqual([...h.storage.keys()], ['huiju:identity-display:http://local:rose'])
  h.hooks.onHide()
  assert.deepEqual(h.saves, [])
  await h.hooks.onShow()
  assert.equal(h.page.selected.value, 'b')
  assert.equal(h.page.preferred.value, 'a')
  h.hooks.onHide()
  h.uni.showModal = async () => ({ cancel: true })
  await h.hooks.onShow()
  assert.equal(h.page.selected.value, 'a')
  assert.equal(h.storage.size, 0)
})

test('保存防重，换账号后丢弃迟到成功，不能替新账号跳页、提示或清除草稿', async t => {
  const h = harness(t)
  let finish
  h.api.setFavorite = id => { h.saves.push(id); return new Promise(resolve => { finish = resolve }) }
  await h.hooks.onShow()
  h.page.choose('b')
  const pending = h.page.save()
  await h.page.save()
  assert.deepEqual(h.saves, ['b'])
  h.session.epoch++
  h.session.member.id = 'other'
  assert.deepEqual(h.page.rows.value, [])
  finish()
  await pending
  assert.deepEqual(h.routes, [])
  assert.deepEqual(h.alerts, [])
  assert.equal(h.storage.size, 1)
  await h.hooks.onShow()
  assert.equal(h.page.selected.value, 'a')
})

test('身份撤销或资格过期会清空旧展示，资料未全和空列表不能写入', async t => {
  const h = harness(t)
  h.session.member.profileComplete = false
  await h.hooks.onShow()
  assert.equal(h.page.needsProfile.value, true)
  assert.deepEqual(h.calls, [])
  h.session.member.profileComplete = true
  await h.hooks.onShow()
  h.page.choose('b')
  h.api.setFavorite = async () => { throw new ApiError(403) }
  await h.page.save()
  assert.equal(h.page.error.value, '在册资格已变化')
  assert.equal(h.page.rows.value.length, 0)
  h.api.personalTitles = async () => list()
  await h.hooks.onPullDownRefresh()
  h.api.setFavorite = async id => { h.saves.push(id) }
  h.page.choose('b')
  await h.page.save()
  assert.deepEqual(h.saves, [])
  assert.deepEqual(h.routes, [])
})

test('保存回包丢失先核对已生效身份，未生效保留选择，已生效才返回', async t => {
  const h = harness(t)
  await h.hooks.onShow()
  h.page.choose('b')
  h.api.setFavorite = async () => { throw Object.assign(new ApiError(0), { code: 'NETWORK_ERROR' }) }
  await h.page.save()
  assert.deepEqual(h.routes, [])
  assert.equal(h.storage.size, 1)
  h.api.personalTitles = async () => list({ ...second, preferred: true })
  await h.page.save()
  assert.deepEqual(h.routes, ['back'])
  assert.equal(h.storage.size, 0)
})

test('较早的请求迟到不会污染新列表，换人也会清空名片摘要', async t => {
  const h = harness(t)
  let finish
  h.api.personalTitles = () => new Promise(resolve => { finish = resolve })
  const pending = h.hooks.onShow()
  await setImmediate()
  h.api.personalTitles = async () => list(second)
  await h.hooks.onPullDownRefresh()
  finish(list(first))
  await pending
  assert.deepEqual(h.page.rows.value.map(item => item.communityId), ['b'])
  assert.equal(h.page.selected.value, '')
  const card = h.card()
  await card.page.load()
  assert.equal(card.page.identitySummary.value, '未指定优先社群')
  h.session.token = ''
  assert.equal(card.page.identitySummary.value, '')
})
