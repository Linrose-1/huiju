import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import ts from 'typescript'
import { effectScope } from 'vue'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/components/business/CircleComments.vue', import.meta.url), 'utf8')
const script = source.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
const { outputText } = ts.transpileModule(script + '\nexport { body, reply, replyOpen, items, displayedComments, pending, sendError, sentMessage, send, startReply, closeReply }', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})

function composer(t, createCircleComment, items = [], storage = new Map(), memberId = 'member-a', notification = {}) {
  let requestCount = 0
  let selected = ''
  const scrolls = [], noticeReads = []
  let completeScroll = () => {}
  const deps = {
    '@/components/base/ListMore.vue': {},
    '@/components/base/RequestState.vue': {},
    '@/services/api': {
      api: {
        circleComments: async () => ({ items, nextOffset: items.length, hasMore: false }),
        createCircleComment,
        readCircleInbox: async id => noticeReads.push(id),
      },
      errorMessage: error => error.message,
    },
    '@/services/api/environment': {},
    '@/services/circle': { newRequestId: () => 'request-' + ++requestCount },
    '@/services/circle-pending': { circlePendingKey: (kind, member, post) => [kind, member, post].join(':') },
    '@/services/circle-inbox': { markCircleNoticeRead: write => write() },
    '@/services/navigation': { requireProfile: async () => true, routes: { circleDetail: '/pages/circle/detail' } },
    '@/stores/session': { useSessionStore: () => ({ token: 'token', epoch: 1, member: { id: memberId } }) },
  }
  const state = {}
  const scope = effectScope()
  t.after(() => scope.stop())
  scope.run(() => new Function('require', 'exports', 'defineProps', 'defineEmits', 'uni', outputText)(
    name => deps[name] ?? require(name),
    state,
    () => ({ postId: 'post-a', target: '', noticeId: '', visible: true, ...notification }),
    () => () => {},
    {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
      removeStorageSync: key => storage.delete(key),
      hideKeyboard() {},
      createSelectorQuery: () => ({
        in() { return this },
        select(selector) { selected = selector; return { boundingClientRect() {} } },
        selectViewport() { return { scrollOffset() {} } },
        exec(callback) { callback([{ top: -440 }, { scrollTop: 760 }]) },
      }),
      pageScrollTo: ({ scrollTop, success }) => {
        scrolls.push([selected, scrollTop])
        completeScroll = success
      },
    },
  ))
  return { ...state, scrolls, noticeReads, completeScroll: () => completeScroll(), stop: () => scope.stop() }
}

test('a linked comment is marked read only after scrolling to its anchor', async t => {
  const state = composer(t, async () => {}, [{ id: 'comment-anchor' }], new Map(), 'member-a', {
    target: 'comment-anchor', noticeId: 'notice-a',
  })
  await setImmediate()
  assert.deepEqual(state.scrolls, [['#circle-comment-comment-anchor', 304]])
  assert.deepEqual(state.noticeReads, [])
  state.completeScroll()
  await setImmediate()
  assert.deepEqual(state.noticeReads, ['notice-a'])
})

test('a newly sent reply joins the branch of the comment it answers', async t => {
  const first = { id: 'first', author: { displayName: '林晓' } }
  const parent = { id: 'parent', parentId: first.id, author: { displayName: '周宁' } }
  const another = { id: 'another' }
  const sibling = { id: 'sibling', parentId: first.id }
  const detached = { id: 'detached', parentId: 'outside-page' }
  const posted = { id: 'posted', parentId: parent.id, body: '可以带一份清单。' }
  const state = composer(t, async () => posted, [first, another, parent, sibling, detached])
  await setImmediate()
  state.body.value = '尚未发布的首评。'
  state.startReply(parent)
  assert.equal(state.replyOpen.value, true)
  assert.equal(state.body.value, '')
  state.body.value = posted.body
  state.closeReply()
  assert.equal(state.body.value, '尚未发布的首评。')
  state.startReply(parent)
  assert.equal(state.body.value, posted.body)
  const sending = state.send()
  await setImmediate()
  assert.deepEqual(state.scrolls, [])
  await sending
  assert.deepEqual(state.displayedComments.value.map(({ comment, indented }) => [comment.id, indented]), [
    ['first', false], ['parent', true], ['posted', true], ['sibling', true], ['another', false], ['detached', false],
  ])
  assert.deepEqual(state.scrolls, [['#circle-comment-posted', 304]])
  assert.equal(state.replyOpen.value, false)
  assert.equal(state.body.value, '尚未发布的首评。')
})

test('a reply with a lost response keeps its payload and renders the returned comment once', async t => {
  const parent = { id: 'parent-a', author: { displayName: '林晓' } }
  const posted = { id: 'comment-a', parentId: parent.id, body: '下周可以聊聊。' }
  const writes = []
  const state = composer(t, async (postId, request) => {
    writes.push([postId, { ...request }])
    if (writes.length === 1) throw new Error('response lost')
    return posted
  }, [parent, posted])
  await setImmediate()
  state.startReply(parent)
  state.body.value = posted.body
  await state.send()
  state.startReply({ id: 'parent-b', author: { displayName: '周宁' } })
  assert.equal(state.reply.value.id, parent.id)
  assert.equal(state.body.value, posted.body)
  assert.equal(state.pending.value.requestId, 'request-1')
  assert.equal(state.sentMessage.value, '')
  assert.deepEqual(state.scrolls, [])

  await state.send()
  assert.deepEqual(writes, [
    ['post-a', { body: posted.body, parentId: parent.id, requestId: 'request-1' }],
    ['post-a', { body: posted.body, parentId: parent.id, requestId: 'request-1' }],
  ])
  assert.equal(state.items.value.filter(item => item.id === posted.id).length, 1)
  assert.equal(state.sentMessage.value, '回复已发送')
  assert.equal(state.body.value, '')
  assert.equal(state.reply.value, null)
  assert.equal(state.pending.value, undefined)
})

test('a fresh composer restores a pending reply only for its original account and retries the same payload', async t => {
  const storage = new Map(), requests = []
  const posted = { id: 'comment-a', parentId: 'comment-parent', body: '周四可以交流。' }
  const send = async (_post, request) => {
    requests.push({ ...request })
    if (requests.length === 1) throw new Error('response lost')
    return posted
  }
  const before = composer(t, send, [], storage)
  before.startReply({ id: posted.parentId, author: { displayName: '林晓' } })
  before.body.value = posted.body
  await before.send()
  before.stop()

  const other = composer(t, send, [], storage, 'member-b')
  assert.equal(other.pending.value, undefined)
  const after = composer(t, send, [posted], storage)
  await setImmediate()
  assert.equal(after.body.value, posted.body)
  await after.send()
  assert.deepEqual(requests[1], requests[0])
  assert.equal(after.items.value.filter(item => item.id === posted.id).length, 1)
  assert.equal(after.sentMessage.value, '回复已发送')
  assert.equal(storage.size, 0)
})

test('a confirmed rejection keeps the text editable for a corrected submission', async t => {
  const requests = []
  const state = composer(t, async (_postId, request) => {
    requests.push({ ...request })
    if (requests.length === 1) throw Object.assign(new Error('请修改评论内容'), { status: 400 })
    return { id: 'comment-a', body: request.body }
  })
  state.body.value = '现场交流。'
  await state.send()
  assert.equal(state.sendError.value, '请修改评论内容')
  assert.equal(state.pending.value, undefined)
  assert.equal(state.body.value, '现场交流。')

  state.body.value = '周五到店交流。'
  await state.send()
  assert.deepEqual(requests, [
    { body: '现场交流。', requestId: 'request-1' },
    { body: '周五到店交流。', requestId: 'request-2' },
  ])
  assert.equal(state.sentMessage.value, '评论已发布')
  assert.equal(state.sendError.value, '')
})
