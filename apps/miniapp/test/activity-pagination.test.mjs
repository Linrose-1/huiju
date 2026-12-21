import * as avatarArea from './avatar-area-fixture.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setTimeout } from 'node:timers'
import { URL } from 'node:url'
import ts from 'typescript'
import { spaceDependency } from './space-fixture.mjs'

const require = createRequire(import.meta.url)
const { effectScope } = require('vue')

function harness(t) {
  const requests = [], destinations = []
  let bottom, hide, show
  const deps = {
    '@/services/avatar-area': avatarArea, '@/components/business/AvatarActions.vue': {},
    '@dcloudio/uni-app': {
      onShareAppMessage() {}, onShareTimeline() {}, onLoad() {}, onShow(fn) { show = fn }, onHide(fn) { hide = fn }, onUnload() {}, onPullDownRefresh() {}, onReachBottom(fn) { bottom = fn }
    },
    '@/services/platform-brand': { usePlatformBrand: () => ({ value: { displayName: '有聚点', visible: true } }) },
    '@/services/api': { api: { activities: query => new Promise((resolve, reject) => requests.push({ query, resolve, reject })) }, errorMessage: e => e.message },
    '@/services/wechat/page-share': { usePageShare: () => ({ shareReady: { value: false }, shareError: { value: '' }, shareBusy: { value: false }, retryShare() {} }) },
    '@/services/api/environment': {}, '@/services/presentation': {}, '@/services/navigation': { routes: { activityPeople: '/pages/activity/people' }, navigate: url => destinations.push(url) },
    '@/stores/session': {}, '@/services/wechat': {}, '@/services/activity-code': {}, '@/components/base/RequestState.vue': {}
  }
  const source = readFileSync(new URL('../src/pages/activity/index.vue', import.meta.url), 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
  const code = ts.transpileModule(source + '\nexport { load, more, retryMore, items, hasMore, loadingMore, moreError, chooseTab, openReaders, search, searchFocused, noSearchResults, resetSearch };', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  const page = {}, scope = effectScope()
  scope.run(() => new Function('require', 'exports', 'uni', code)(name => deps[name] || spaceDependency(name) || require(name), page, { stopPullDownRefresh() {} }))
  t.after(() => scope.stop())
  return { page, requests, destinations, bottom: () => bottom(), hide: () => hide(), show: () => show() }
}

test('opening the readers list makes no detail request and returning refreshes counts across loaded pages', async t => {
  const h = harness(t)
  const first = h.page.load()
  h.requests[0].resolve({ items: [{ id: 'a', readerCount: 0 }], hasMore: true }); await first
  const second = h.page.more()
  h.requests[1].resolve({ items: [{ id: 'b' }], hasMore: true }); await second
  h.page.openReaders('a')
  assert.deepEqual(h.destinations, ['/pages/activity/people?id=a&kind=readers'])
  assert.equal(h.requests.length, 2)
  h.hide(); h.show()
  assert.equal(h.requests.length, 3)
  assert.deepEqual(h.page.items.value.map(item => item.id), ['a', 'b'])
  h.requests[2].resolve({ items: [{ id: 'a', title: '最新状态', readerCount: 3 }], hasMore: true })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(h.requests[3].query.offset, 1)
  h.requests[3].resolve({ items: [{ id: 'b' }], hasMore: true })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(h.page.items.value[0].title, '最新状态')
  assert.equal(h.page.items.value[0].readerCount, 3)
  const third = h.page.more()
  assert.equal(h.requests[4].query.offset, 2)
  h.requests[4].resolve({ items: [], hasMore: false }); await third
})

test('activity list appends pages once, preserves cards on failure and retries same offset', async t => {
  const h = harness(t)
  const first = h.page.load()
  assert.deepEqual(h.requests[0].query, { sort: 'latest', q: '' })
  h.requests[0].resolve({ items: [{ id: 'a' }], hasMore: true })
  await first

  const next = h.bottom()
  h.bottom()
  assert.equal(h.requests.length, 2)
  assert.equal(h.page.loadingMore.value, true)
  assert.equal(h.requests[1].query.offset, 1)
  h.requests[1].reject(new Error('网络中断'))
  await next
  assert.deepEqual(h.page.items.value.map(item => item.id), ['a'])
  assert.equal(h.page.moreError.value, '网络中断')
  h.bottom()
  assert.equal(h.requests.length, 2)

  h.page.retryMore()
  assert.equal(h.requests[2].query.offset, 1)
  h.requests[2].resolve({ items: [{ id: 'b' }], hasMore: false })
  await Promise.resolve()
  assert.deepEqual(h.page.items.value.map(item => item.id), ['a', 'b'])
  assert.equal(h.page.hasMore.value, false)
  h.bottom()
  assert.equal(h.requests.length, 3)
})

test('refresh and tab changes discard stale pages', async t => {
  const h = harness(t)
  const first = h.page.load()
  h.requests[0].resolve({ items: [{ id: 'a' }], hasMore: true })
  await first
  const olderPage = h.page.more()
  h.page.chooseTab('即将开始')
  assert.equal(h.requests[2].query.sort, 'upcoming')
  h.requests[1].resolve({ items: [{ id: 'stale' }], hasMore: false })
  await olderPage
  h.requests[2].resolve({ items: [{ id: 'future' }], hasMore: false })
  await Promise.resolve()
  assert.deepEqual(h.page.items.value.map(item => item.id), ['future'])
  const hidden = h.page.load()
  h.hide()
  h.requests[3].resolve({ items: [{ id: 'hidden' }], hasMore: false })
  await hidden
  assert.deepEqual(h.page.items.value.map(item => item.id), [])
})

test('empty search offers retry on the same tab or a return to the full latest list', async t => {
  const h = harness(t)
  h.page.search.value = '周末木工'
  h.page.chooseTab('即将开始')
  assert.equal(h.page.noSearchResults.value, false)
  assert.deepEqual(h.requests[0].query, { sort: 'upcoming', q: '周末木工' })
  h.requests[0].resolve({ items: [], hasMore: false })
  await Promise.resolve()
  assert.equal(h.page.noSearchResults.value, true)

  const clear = h.page.resetSearch(false)
  assert.equal(h.page.search.value, '')
  assert.equal(h.page.searchFocused.value, true)
  assert.deepEqual(h.requests[1].query, { sort: 'upcoming', q: '' })
  h.requests[1].resolve({ items: [{ id: 'future' }], hasMore: false })
  await clear
  assert.equal(h.page.noSearchResults.value, false)

  h.page.search.value = '手工装裱'
  const stale = h.page.load()
  const browse = h.page.resetSearch(true)
  assert.equal(h.page.searchFocused.value, false)
  assert.deepEqual(h.requests[3].query, { sort: 'latest', q: '' })
  h.requests[3].resolve({ items: [{ id: 'past' }, { id: 'future' }], hasMore: false })
  await browse
  h.requests[2].resolve({ items: [], hasMore: false })
  await stale
  assert.deepEqual(h.page.items.value.map(item => item.id), ['past', 'future'])
  assert.equal(h.page.noSearchResults.value, false)
})
