import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import * as vue from 'vue'
import ts from 'typescript'

function compile(path, dependencies, names = '', uni = {}) {
  let source = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  if (path.endsWith('.vue')) source = source.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
  const { outputText } = ts.transpileModule(source + (names ? '\nexport { ' + names + ' }' : ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  new Function('exports', 'require', 'uni', outputText)(exports, name => dependencies[name], uni)
  return exports
}

function harness(t) {
  const navigation = [], requests = [], hooks = {}
  const member = vue.reactive({ token: 'old', epoch: 0, member: { profileComplete: true } })
  const deps = {
    vue,
    '@dcloudio/uni-app': Object.fromEntries(['onShow', 'onHide', 'onUnload', 'onReachBottom', 'onPullDownRefresh'].map(name => [name, fn => { hooks[name] = fn }])),
    '@/stores/session': { useSessionStore: () => member },
    '@/services/navigation': {
      navigate: path => navigation.push(path),
      routes: { friendRequests: '/friends', circleIntents: '/intents', circleDetail: '/post' },
    },
    '@/services/api': {
      errorMessage: error => error.message,
      api: { circleInbox: offset => new Promise((resolve, reject) => requests.push({ offset, resolve, reject })) },
    },
  }
  const uni = { stopPullDownRefresh() {} }
  deps['@/services/circle-inbox'] = compile('services/circle-inbox.ts', deps)
  deps['@/services/circle'] = compile('services/circle.ts', deps, '', uni)
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const page = scope.run(() => compile('pages/circle/inbox.vue', deps, 'total, list', uni))
  return { navigation, requests, hooks, member, page, notices: deps['@/services/circle-inbox'] }
}

const comment = { id: 'notice /1', kind: 'reply', postId: 'post-a', commentId: 'comment-a', summary: '帖子' }
const invitation = { id: 'friend-a', kind: 'friend_request', summary: '商友' }

test('viewing the list and initiating target navigation do not mark it, and returning waits for target marking', async t => {
  const h = harness(t)
  h.hooks.onShow()
  await setImmediate()
  h.requests[0].resolve({ total: 2, items: [comment, invitation], hasMore: false })
  await setImmediate()
  assert.equal(h.page.total.value, 2)
  h.notices.openCircleNotice(comment)
  assert.deepEqual(h.navigation, ['/post?id=post-a&noticeId=notice%20%2F1&commentId=comment-a'])
  assert.equal(h.page.total.value, 2)
  h.hooks.onHide()
  let complete
  const marking = h.notices.markCircleNoticeRead(() => new Promise(resolve => { complete = resolve }))
  h.hooks.onShow()
  await setImmediate()
  assert.equal(h.requests.length, 1)
  complete()
  await marking
  await setImmediate()
  assert.equal(h.requests[1].offset, 0)
  h.requests[1].resolve({ total: 1, items: [invitation], hasMore: false })
  await setImmediate()
  assert.equal(h.page.total.value, 1)
  assert.deepEqual(h.page.list.items.value, [invitation])
})

test('failed append preserves items and retry uses the same unread offset', async t => {
  const h = harness(t)
  h.hooks.onShow()
  await setImmediate()
  h.requests[0].resolve({ total: 2, items: [comment], hasMore: true })
  await setImmediate()
  h.hooks.onReachBottom()
  h.requests[1].reject(new Error('网络异常'))
  await setImmediate()
  assert.deepEqual(h.page.list.items.value, [comment])
  assert.equal(h.page.total.value, 2)
  assert.equal(h.page.list.moreError.value, '网络异常')
  const retry = h.page.list.retryMore()
  assert.equal(h.requests[2].offset, h.requests[1].offset)
  h.requests[2].resolve({ total: 2, items: [invitation], hasMore: false })
  await retry
  assert.deepEqual(h.page.list.items.value, [comment, invitation])
})

test('a failed mark unblocks later refreshes without swallowing the error in the target', async t => {
  const h = harness(t)
  const failure = new Error('网络异常')
  const marking = h.notices.markCircleNoticeRead(() => Promise.reject(failure))
  await assert.rejects(marking, failure)
  assert.deepEqual(await h.notices.waitForCircleNoticeReads(), [])
})

test('an identity change while waiting for a mark discards the stale unread request', async t => {
  const h = harness(t)
  let complete
  const marking = h.notices.markCircleNoticeRead(() => new Promise(resolve => { complete = resolve }))
  h.hooks.onShow()
  await setImmediate()
  h.member.token = ''
  h.member.epoch++
  complete()
  await marking
  await setImmediate()
  assert.equal(h.requests.length, 0)
  assert.equal(h.page.total.value, 0)
  assert.deepEqual(h.page.list.items.value, [])
})
