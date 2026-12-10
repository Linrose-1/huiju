import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'
import { setImmediate } from 'node:timers/promises'
import ts from 'typescript'
import * as vue from 'vue'

const expired = () => Object.assign(new Error('请确认当前协议'), { code: 'LEGAL_CONSENT_REQUIRED' })
const docs = version => ({
  terms: { version, title: '用户协议', body: '用户协议 ' + version },
  privacy: { version, title: '隐私政策', body: '隐私政策 ' + version },
  development: false
})
function harness(t, path, bindings, api, wechat = {}) {
  const session = vue.reactive({ token: 'member', epoch: 1, member: { displayName: '原名称', profileComplete: true } })
  const hooks = {}, events = [], toasts = []
  const lifecycle = Object.fromEntries(['onLoad','onShow','onHide','onUnload','onMounted','onUnmounted'].map(key => [key, fn => { hooks[key] = fn }]))
  const deps = {
    vue: { ...vue, ...lifecycle }, '@dcloudio/uni-app': lifecycle,
    '@/services/api': { api, refreshMember: async () => session.member, errorMessage: e => e.message },
    '@/services/wechat': wechat, '@/stores/session': { useSessionStore: () => session }
  }
  const sfc = readFileSync(new URL('../src/' + path + '.vue', import.meta.url), 'utf8')
  const source = sfc.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
  const { outputText } = ts.transpileModule(source + '\nexport {' + bindings + '}', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })
  const state = {}, scope = vue.effectScope()
  scope.run(() => new Function('require','exports','uni','defineEmits',outputText)(
    name => deps[name] || {}, state, { showToast: e => toasts.push(e) }, () => event => events.push(event)))
  t.after(() => scope.stop())
  return { state, hooks, events, session, toasts }
}
const panel = (t, api) => harness(t, 'components/business/RenewLegalConsent', 'documents,loadError,message,accept,load,cancel', api)
const profile = (t, api, wechat) => harness(t, 'pages/member/profile', 'save,avatar,form,name,renewing,finishRenewal,load', {
  profileDetails: async () => ({}), ...api
}, wechat)

test('a member can decline with their edits intact, then resume only the blocked write after consent', async t => {
  let allowed = false, detailWrites = 0, nameWrites = 0
  const h = profile(t, {
    saveProfileDetails: async () => { detailWrites++; if (!allowed) throw expired() },
    profile: async () => { nameWrites++; if (nameWrites === 1) throw expired() }
  })
  await h.state.load()
  h.state.name.value = '待保存'
  h.state.form.bio = '保留草稿'
  const first = h.state.save()
  await setImmediate()
  assert.equal(h.state.renewing.value, true)
  await h.state.save()
  h.state.finishRenewal(false)
  await first
  assert.deepEqual([detailWrites, nameWrites, h.toasts.length], [1, 0, 0])
  assert.equal(h.state.form.bio, '保留草稿')
  const second = h.state.save()
  await setImmediate()
  allowed = true
  h.state.finishRenewal(true)
  await setImmediate()
  assert.equal(h.state.renewing.value, true)
  h.state.finishRenewal(true)
  await second
  assert.deepEqual([detailWrites, nameWrites, h.toasts.length], [3, 2, 1])
})

test('avatar renewal resumes the original choice; account change and leaving cancel pending writes', async t => {
  for (const outcome of ['accept', 'switch', 'leave']) {
    const uploads = []
    const h = profile(t, {}, { uploadAvatar: async path => { uploads.push(path); if (uploads.length === 1) throw expired() } })
    await h.state.load()
    const upload = h.state.avatar({ detail: { avatarUrl: 'wxfile://chosen' } })
    await setImmediate()
    assert.equal(h.state.renewing.value, true)
    if (outcome === 'switch') h.session.token = 'another'
    if (outcome === 'leave') h.hooks.onUnload()
    h.state.finishRenewal(true)
    await upload
    assert.deepEqual(uploads, outcome === 'accept' ? ['wxfile://chosen','wxfile://chosen'] : ['wxfile://chosen'])
  }
})

test('reader reloads failed fetch and a superseded version before recording a fresh explicit acceptance', async t => {
  const sent = []
  let reads = 0, release
  const h = panel(t, {
    legalDocuments: async () => { reads++; if (reads === 1) throw new Error('暂时离线'); return docs('v' + reads) },
    acceptLegal: async versions => { sent.push(versions); if (sent.length === 1) throw expired(); await new Promise(r => { release = r }) }
  })
  await h.hooks.onMounted()
  await h.state.accept()
  assert.equal(h.state.loadError.value, '暂时离线')
  assert.equal(sent.length, 0)
  await h.state.load()
  await h.state.accept()
  assert.equal(h.state.documents.value.privacy.body, '隐私政策 v3')
  assert.match(h.state.message.value, /再次确认/)
  assert.deepEqual(h.events, [])
  const saving = h.state.accept()
  await h.state.accept()
  release()
  await saving
  await h.state.accept()
  assert.deepEqual(sent, [{ termsVersion: 'v2', privacyVersion: 'v2' }, { termsVersion: 'v3', privacyVersion: 'v3' }])
  assert.deepEqual(h.events, ['accepted'])
})

test('late acceptance for a previous identity never resumes its action', async t => {
  let release
  const h = panel(t, { legalDocuments: async () => docs('v1'), acceptLegal: () => new Promise(r => { release = r }) })
  await h.hooks.onMounted()
  const pending = h.state.accept()
  h.session.epoch++
  release()
  await pending
  assert.deepEqual(h.events, [])
})
