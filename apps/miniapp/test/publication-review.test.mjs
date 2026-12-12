import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { URL } from 'node:url'
import { reactive } from 'vue'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const script = readFileSync(new URL('../src/pages/publication/review.vue', import.meta.url), 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
const code = ts.transpileModule(script + '\nexport { detail, replacing, replace, retry, openRecord };', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const base = { id: 'review-a', kind: 'circle', targetId: 'post-a', title: '交流活动', referenceCount: 3, references: ['a', 'b', 'c'], rejectedIndices: [], state: 'pending' }

function harness(api = {}) {
  const hooks = {}, page = {}, routes = [], timers = new Set()
  const session = reactive({ token: 'token-a', epoch: 1 })
  const dependencies = {
    '@dcloudio/uni-app': Object.fromEntries(['onShow', 'onLoad', 'onHide', 'onUnload', 'onPullDownRefresh', 'onReachBottom'].map(key => [key, callback => { hooks[key] = callback }])),
    '@/services/api': { api: { publicationReview: async () => base, ...api }, errorMessage: e => e.message },
    '@/services/circle-images': { chooseCircleImages: async () => [{ base64: 'new-image', mimeType: 'image/png' }] },
    '@/services/navigation': { routes: { circleDetail: '/circle', detail: '/activity' }, navigate: url => routes.push(url) },
    '@/services/wechat': { bootstrapIdentity: async () => undefined },
    '@/stores/session': { useSessionStore: () => session },
  }
  const clock = { setTimeout(callback) { timers.add(callback); return callback }, clearTimeout(callback) { timers.delete(callback) } }
  new Function('require', 'exports', 'uni', 'globalThis', code)(
    name => name.endsWith('.vue') ? {} : dependencies[name] ?? require(name),
    page, { stopPullDownRefresh() {} }, clock,
  )
  hooks.onLoad({ id: base.id })
  hooks.onShow()
  return { page, hooks, routes, timers, session }
}

test('review checks status while visible and opens the automatically published record', async () => {
  let reads = 0
  const h = harness({ publicationReview: async () => ++reads === 1 ? base : { ...base, state: 'published' } })
  await setImmediate()
  assert.equal(h.page.detail.value.state, 'pending')
  assert.equal(h.timers.size, 1)
  h.timers.values().next().value()
  await setImmediate()
  assert.equal(h.page.detail.value.state, 'published')
  assert.equal(h.timers.size, 0)
  h.page.openRecord(h.page.detail.value)
  assert.deepEqual(h.routes, ['/circle?id=post-a'])
  h.hooks.onUnload()
})

test('hide during retry releases the next refresh and ignores its late response', async () => {
  let reads = 0, finish
  const h = harness({
    publicationReview: async () => ({ ...base, state: ++reads === 1 ? 'failed' : 'published' }),
    retryPublicationReview: () => new Promise(resolve => { finish = resolve }),
  })
  await setImmediate()
  const retry = h.page.retry()
  h.hooks.onHide()
  h.hooks.onShow()
  await setImmediate()
  finish(base)
  await retry
  assert.equal(reads, 2)
  assert.equal(h.page.detail.value.state, 'published')
  assert.equal(h.timers.size, 0)
  h.hooks.onUnload()
})

test('a rejected image replacement updates only the reported index', async () => {
  const writes = []
  const h = harness({
    publicationReview: async () => ({ ...base, state: 'needs_replacement', rejectedIndices: [1] }),
    uploadCircleImage: async (...args) => { assert.deepEqual(args, ['new-image', 'image/png', true]); return { id: 'replacement' } },
    replacePublicationImage: async (...args) => { writes.push(args); return base },
  })
  await setImmediate()
  await h.page.replace(0)
  await h.page.replace(1)
  assert.deepEqual(writes, [['review-a', 1, 'replacement']])
  assert.equal(h.page.detail.value.state, 'pending')
  h.hooks.onHide()
  assert.equal(h.timers.size, 0)
  h.hooks.onUnload()
})

function apiHarness(responses) {
  const source = readFileSync(new URL('../src/services/api/index.ts', import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const session = { token: 'member-token', epoch: 1, expiresAt: '2099-01-01' }
  const exports = {}, paths = []
  const dependencies = {
    '@/stores/session': { useSessionStore: () => session },
    './environment': { API_BASE_URL: 'http://preview.example/api/v1', NETWORK_DEBUG: false },
  }
  new Function('require', 'exports', 'uni', compiled)(
    name => dependencies[name] ?? require(name), exports, {
      request(options) { paths.push(options.url); options.success(responses.shift()) },
    },
  )
  return { api: exports.api, paths }
}

test('async circle submission returns its receipt without an additional create request', async () => {
  const receipt = apiHarness([{ statusCode: 200, data: base }])
  assert.deepEqual(await receipt.api.saveCirclePost({ imageIds: ['id-a'] }), base)
  assert.deepEqual(receipt.paths, ['http://preview.example/api/v1/circle/posts/publish-for-review'])
})

test('old API fallback only occurs when the review route is missing', async () => {
  const oldApi = apiHarness([
    { statusCode: 404, data: { code: 'SERVICE_UNAVAILABLE' } },
    { statusCode: 200, data: { id: 'post-a', state: 'open' } },
  ])
  assert.deepEqual(await oldApi.api.saveCirclePost({ imageIds: ['id-a'] }), { id: 'post-a', state: 'open' })
  assert.deepEqual(oldApi.paths, ['http://preview.example/api/v1/circle/posts/publish-for-review', 'http://preview.example/api/v1/circle/posts'])
  const domain = apiHarness([{ statusCode: 404, data: { code: 'NOT_FOUND' } }])
  await assert.rejects(domain.api.saveCirclePost({ imageIds: ['id-a'] }), { code: 'NOT_FOUND' })
  assert.equal(domain.paths.length, 1)
})
