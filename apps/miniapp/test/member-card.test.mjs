import * as avatarArea from './avatar-area-fixture.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import ts from 'typescript'
import { URL } from 'node:url'
const require = createRequire(import.meta.url)
const { reactive, effectScope } = require('vue')
function compile(path, exports, deps, uni = {}) {
  const file = readFileSync(new URL(path, import.meta.url), 'utf8')
  const source = path.endsWith('.vue') ? file.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1] : file
  const code = ts.transpileModule(source + (exports ? '\nexport { ' + exports + ' };' : ''), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const out = {}
  new Function('require', 'exports', 'uni', code)(name => deps[name] || (name.endsWith('.vue') ? {} : require(name)), out, uni)
  return out
}
const cardHelpers = compile('../src/services/member-card.ts', '', {})
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
function harness(t, pageName, names) {
  const member = { displayName: '甲', memberNumber: '001', avatarUrl: '/a.png', boundPhone: '13800000001', profileComplete: true }
  const session = reactive({ token: 'a', epoch: 0, member })
  const navigations = [], refreshes = [], cards = [], details = [], settings = [], saves = [], namesSaved = [], toasts = [], hooks = {}
  const queue = list => (...args) => { const call = { ...deferred(), args }; list.push(call); return call.promise }
  const deps = {
    '@/services/avatar-area': avatarArea, '@/components/business/AvatarActions.vue': {},
    '@dcloudio/uni-app': Object.fromEntries(['onShow', 'onHide', 'onLoad', 'onUnload'].map(name => [name, fn => { hooks[name] = fn }])),
    '@/stores/session': { useSessionStore: () => session },
    '@/services/api': { api: { memberCard: queue(cards), profileDetails: queue(details), cardSettings: queue(settings), saveCardSettings: queue(saves), saveProfileDetails: queue(saves), profile: queue(namesSaved) }, refreshMember: queue(refreshes), errorMessage: e => e.message, ApiError: class extends Error {} },
    '@/services/member-card': cardHelpers, '@/services/wechat': {}, '@/services/wechat/member-qr': { chooseWechatQr: async () => null }, '@/services/navigation': { routes: { profile: '/pages/member/profile' }, navigate: path => navigations.push(path) }, '@/services/api/environment': {}
  }
  const scope = effectScope()
  let page
  scope.run(() => { page = compile('../src/pages/member/' + pageName + '.vue', names, deps, { showToast: v => toasts.push(v) }) })
  t.after(() => scope.stop())
  return { page, session, hooks, navigations, refreshes, cards, details, settings, saves, namesSaved, toasts, member, ApiError: deps['@/services/api'].ApiError }
}
const privateDetails = { wechatId: 'private_wechat', wechatQrUrl: '/api/v1/members/00112233-4455-6677-8899-aabbccddeeff/wechat-qr', personalTag: '产业链接者', realName: '真实姓名', email: 'private@example.com', hometown: '深圳', bio: '简介', resources: '资源', needs: '需求' }
test('friend preview requires each field to be enabled separately', () => {
  const member = { profileComplete: true, avatarUrl: '/a.png', displayName: '甲', boundPhone: '13800000001' }
  const details = { ...privateDetails, industry: '供应链', schools: ['示例学校'] }
  const settings = { ...cardHelpers.emptySettings(), showEmail: true, showBoundPhone: true }
  const identity = { avatarUrl: '/a.png', displayName: '甲' }
  assert.deepEqual(cardHelpers.previewCard(member, details, settings, 'full'), identity)
  assert.deepEqual(cardHelpers.previewCard(member, details, settings, 'full', ['schools', 'boundPhone']), {
    ...identity, schools: ['示例学校'], boundPhone: '13800000001',
  })
  assert.equal(Object.hasOwn(cardHelpers.previewCard(member, details, settings, 'simple'), 'boundPhone'), false)
})
test('preview defaults to avatar/name only and whitelists independently selected fields', () => {
  const member = { profileComplete: true, avatarUrl: '/a.png', displayName: '甲', boundPhone: '13800000001', memberNumber: '001', inviteCode: 'private-invite' }
  const settings = cardHelpers.emptySettings()
  assert.deepEqual(cardHelpers.previewCard(member, privateDetails, settings), { avatarUrl: '/a.png', displayName: '甲' })
  assert.deepEqual(cardHelpers.previewCard({ ...member, profileComplete: false }, privateDetails, settings), { avatarUrl: null, displayName: '游客' })
  for (const field of cardHelpers.cardFields) {
    const card = cardHelpers.previewCard(member, privateDetails, { ...settings, [field.setting]: true })
    assert.deepEqual(Object.keys(card).sort(), ['avatarUrl', 'displayName', field.key].sort())
  }
})

test('WeChat ID, protected QR and personal tag use independent opt-in preview settings', () => {
  const member = { profileComplete: true, displayName: '甲', avatarUrl: '/a.png' }
  const fields = [['wechatId', 'showWechatId'], ['wechatQrUrl', 'showWechatQr'], ['personalTag', 'showPersonalTag']]
  for (const [key, setting] of fields) {
    const settings = cardHelpers.emptySettings()
    assert.equal(settings[setting], false)
    const card = cardHelpers.previewCard(member, privateDetails, { ...settings, [setting]: true })
    assert.equal(card[key], privateDetails[key])
    for (const [other] of fields) if (other !== key) assert.equal(Object.hasOwn(card, other), false)
    assert.equal(Object.hasOwn(cardHelpers.previewCard(member, privateDetails, settings), key), false)
  }
})
test('direct card route blocks incomplete profiles and discards a late card after account change', async t => {
  const h = harness(t, 'card', 'load,card,needsProfile,error')
  h.hooks.onLoad({ id: 'member-id' }); h.hooks.onShow()
  h.refreshes[0].resolve({ ...h.member, profileComplete: false }); await setImmediate()
  assert.equal(h.cards.length, 0); assert.equal(h.page.needsProfile.value, true)
  const load = h.page.load(); h.refreshes[1].resolve(h.member); await setImmediate()
  assert.equal(h.cards.length, 1)
  h.session.token = ''; h.session.member = null
  h.cards[0].resolve({ displayName: '迟到的私密名片', boundPhone: 'private' }); await load
  assert.equal(h.page.card.value, null); assert.equal(h.page.needsProfile.value, true)
})
test('settings save is locked and account changes erase private draft and preview', async t => {
  const h = harness(t, 'card-settings', 'load,save,details,settings,preview,card,loaded')
  const load = h.page.load(); h.refreshes[0].resolve(h.member); h.details[0].resolve(privateDetails); h.settings[0].resolve(cardHelpers.emptySettings()); await load
  h.page.settings.showEmail = true; h.page.preview.value = true
  assert.equal(h.page.card.value.email, 'private@example.com')
  const save = h.page.save(); await h.page.save(); assert.equal(h.saves.length, 1)
  h.session.token = ''; h.session.member = null
  assert.equal(h.page.details.value, null); assert.equal(h.page.preview.value, false); assert.equal(h.page.settings.showEmail, false)
  h.saves[0].resolve({}); await save; assert.equal(h.toasts.length, 0)
})
test('editing from preview refreshes card content and preserves unsaved visibility choices', async t => {
  const h = harness(t, 'card-settings', 'load,editCard,preview,card,settings')
  const initial = h.page.load()
  h.refreshes[0].resolve(h.member); h.details[0].resolve(privateDetails); h.settings[0].resolve(cardHelpers.emptySettings())
  await initial
  h.page.settings.showEmail = true; h.page.preview.value = true
  h.page.editCard()
  assert.deepEqual(h.navigations, ['/pages/member/profile?from=card'])
  h.hooks.onShow()
  h.refreshes[1].resolve(h.member); h.details[1].resolve({ ...privateDetails, email: 'updated@example.com' })
  await setImmediate()
  assert.equal(h.page.preview.value, true)
  assert.equal(h.page.card.value.email, 'updated@example.com')
  assert.equal(h.settings.length, 1)
  assert.equal(h.saves.length, 0)
})
test('profile explains partial save and does not continue saving under a changed account', async t => {
  const h = harness(t, 'profile', 'load,save,name,form,actionError')
  const load = h.page.load(); h.refreshes[0].resolve(h.member); h.details[0].resolve(privateDetails); await load
  h.page.name.value = '新名字'
  const save = h.page.save(); h.saves[0].resolve(privateDetails); await setImmediate(); h.namesSaved[0].reject(new Error('网络失败')); await save
  assert.match(h.page.actionError.value, /补充资料已保存，用户名称未保存/)
  const again = h.page.save(); h.session.token = ''; h.session.member = null; h.saves[1].resolve(privateDetails); await again
  assert.equal(h.namesSaved.length, 1); assert.equal(h.page.form.email, '')
})
test('editing relations keeps free-text legacy hometown until a new city is chosen, saves and clears schools', async t => {
  const h = harness(t, 'profile', 'load,save,form,changeHometown,clearHometown,needsCounty')
  const load = h.page.load(); h.refreshes[0].resolve(h.member); h.details[0].resolve(privateDetails); await load
  assert.equal(h.page.form.hometown, '深圳')
  assert.equal(h.page.form.hometownCityCode, '')
  h.page.form.schools.push(' 中山大学 ', '', '暨南大学', '中山大学')
  const save = h.page.save()
  assert.deepEqual(h.saves[0].args[0].schools, ['中山大学', '暨南大学'])
  assert.equal(h.saves[0].args[0].hometown, '深圳')
  h.saves[0].resolve({}); await save
  const select = (value, code) => h.page.changeHometown({detail:{value, code}})
  select(['广东省', '广州市'], ['440000', '440100'])
  assert.equal(h.page.form.hometownCityCode, '440100')
  select(['北京市','市辖区'], ['110000','110100'])
  assert.equal(h.page.form.hometownCityCode, '110000')
  assert.equal(h.page.form.hometown, '北京市')
  select(['湖北省','省直辖县级行政区划'], ['420000','429000'])
  assert.equal(h.page.needsCounty.value, true)
  await h.page.save(); assert.equal(h.saves.length, 1)
  select(['湖北省','省直辖县级行政区划','仙桃市'], ['420000','429000','429004'])
  assert.equal(h.page.form.hometownCityCode, '429004')
  assert.equal(h.page.form.hometown, '湖北省 · 仙桃市')
  h.page.clearHometown(); h.page.form.schools.splice(0)
  const next = h.page.save()
  assert.deepEqual(h.saves[1].args[0].schools, [])
  assert.equal(h.saves[1].args[0].hometownCityCode, '')
  assert.equal(h.saves[1].args[0].hometown, '')
  h.saves[1].resolve({}); await next
})
test('avatar file read cannot upload under a replacement account', async () => {
  const session = { token: 'a', epoch: 0 }, uploads = []
  let read
  const service = compile('../src/services/wechat/index.ts', '', {
    '@/services/wechat/poster-entry': { awaitPosterEntry: async () => {} },
    '@/services/wechat/local-test-actor': compile('../src/services/wechat/local-test-actor.ts', '', { '@/services/api/environment': {} }),
    '@/services/api': { api: { avatar: (...args) => uploads.push(args) }, ApiError: class extends Error {} },
    '@/stores/session': { useSessionStore: () => session }, '@/services/api/environment': {}
  }, { getFileSystemManager: () => ({ readFile: options => { read = options } }) })
  const upload = service.uploadAvatar('/tmp/avatar.png')
  session.token = 'b'; read.success({ data: 'iVBORtest' })
  await assert.rejects(upload); assert.equal(uploads.length, 0)
})


test('new member routes keep activity as the cold-start page', () => {
  const config = JSON.parse(readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8'))
  assert.equal(config.pages[0].path, 'pages/activity/index')
  for (const path of ['pages/member/profile', 'pages/member/card-settings', 'pages/member/card', 'pages/member/friend-requests']) {
    assert.equal(config.pages.filter(page => page.path === path).length, 1)
  }
})

test('membership revocation clears the previously visible card and shows the community restriction', async t => {
  const h = harness(t, 'card', 'card,needsProfile,restricted')
  h.hooks.onLoad({id:'target'}); h.hooks.onShow()
  h.refreshes[0].resolve(h.member); await setImmediate()
  h.cards[0].resolve({displayName:'此前可以查看',email:'private@example.com'}); await setImmediate()
  assert.equal(h.page.card.value.displayName, '此前可以查看')
  h.hooks.onHide(); assert.equal(h.page.card.value, null)
  h.hooks.onShow(); h.refreshes[1].resolve(h.member); await setImmediate()
  h.cards[1].reject(Object.assign(new h.ApiError(), {code:'COMMUNITY_CARD_RESTRICTED',status:403}))
  await setImmediate()
  assert.equal(h.page.restricted.value, true); assert.equal(h.page.needsProfile.value, false)
  assert.equal(h.page.card.value, null)
})
