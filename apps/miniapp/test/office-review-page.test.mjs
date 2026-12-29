import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setImmediate } from 'node:timers'
import ts from 'typescript'
import * as vue from 'vue'

const file = readFileSync(new URL('../src/pages/community/OfficeReview.vue', import.meta.url), 'utf8')
const script = file.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
const code = ts.transpileModule(script + `
  export { items, more, total, load, error, guidance, canDecide, decide, decline, inputReason, current,
    reason, proofTurn, proof, proofError, loadProof, onProof, actionError, rejecting, done, denied, unavailable, returnToQueue }
`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const setup = new Function('exports', 'require', 'defineProps', 'defineEmits', 'uni', code)
const settle = () => new Promise(resolve => setImmediate(resolve))
const pending = () => {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}
class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code }
}
const joinItem = id => ({ id, name: '王平', number: '10235', invited: true, createdAt: '2026-08-01T23:08:00.000Z' })
const application = (action, id = 'target') => ({
  id, action, cells: ['10235', '王平', '2026-08-02 07:08:00', '待处理', action === 'paid' ? '128.00' : '0.00'],
})
function run(t, section, options = {}) {
  const props = vue.reactive({
    section, permissions: [section], name: '示例社群', group: 'g1', bottom: 0, target: 'target', ...options.props,
  })
  const session = vue.reactive({ epoch: 2, member: { id: 'admin' } })
  const dialogs = [], writes = [], backs = [], requests = [], storage = options.storage ?? new Map()
  const api = {
    joinQueue: async (...args) => {
      requests.push(args)
      return { items: [joinItem('target')], hasMore: false, total: 1 }
    },
    decideJoin: async (...args) => writes.push(args),
    officeWork: async (group, body) => {
      requests.push([group, body])
      return { total: 1, hasMore: false, items: [application(body.section === 'fees.review' ? 'paid' : 'free')] }
    },
    officeProof: async () => ({ image: 'data:image/png;base64,sample' }),
    officeAct: async (...args) => writes.push(args),
    ...options.api,
  }
  const uni = {
    showModal: async config => {
      dialogs.push(config)
      return options.modal ? options.modal(config) : { confirm: true }
    },
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    showToast() {},
    navigateBack: args => backs.push(args),
  }
  const deps = {
    vue: { ...vue, onUnmounted: vue.onScopeDispose },
    '@/services/api': { api, ApiError, errorMessage: e => e.message },
    '@/services/api/environment': { API_BASE_URL: 'local-demo' },
    '@/stores/session': { useSessionStore: () => session },
  }
  const scope = vue.effectScope(), p = {}
  scope.run(() => setup(p, key => deps[key], () => props, () => () => {}, uni))
  t.after(() => scope.stop())
  const render = (ok, turn = p.proofTurn.value) => p.onProof({ currentTarget: { dataset: { turn } } }, ok)
  return { props, session, dialogs, writes, backs, requests, p, storage, render, scope }
}

test('分页失败保留原队列和游标，触底不重复请求，重试去重后按已消费条数翻页', async t => {
  const offsets = []
  let fail = true
  const { p, props } = run(t, 'members.join', {
    props: { target: '' },
    api: { joinQueue: async (_group, offset, target) => {
      offsets.push([offset, target])
      if (offset === 2 && fail) { fail = false; throw new Error('中断') }
      const ids = offset === 0 ? ['a', 'b'] : offset === 2 ? ['b', 'c'] : ['d']
      return { items: ids.map(joinItem), total: 4, hasMore: offset < 4 }
    } },
  })
  await settle()
  assert.equal(p.total.value, 4)
  await Promise.all([p.load(true), p.load(true)])
  assert.equal(p.error.value, '中断')
  assert.deepEqual(p.items.value.map(i => i.id), ['a', 'b'])
  props.bottom++
  await settle()
  assert.equal(offsets.length, 2)
  await p.load(true)
  props.bottom++
  await settle()
  assert.deepEqual(p.items.value.map(i => i.id), ['a', 'b', 'c', 'd'])
  assert.equal(p.more.value, false)
  assert.deepEqual(offsets, [[0], [2], [2], [4]].map(([n]) => [n, undefined]))
})

test('入群详情按申请编号核对来源和北京时间，通过只成为普通成员，拒绝不要求在册原因', async t => {
  for (const approve of [true, false]) {
    const { p, dialogs, requests, writes, backs } = run(t, 'members.join')
    await settle()
    assert.deepEqual(requests, [['g1', 0, 'target']])
    assert.match(p.guidance.value, /普通成员.*不获得在册/)
    assert.equal(p.current.value.extra, '受邀申请')
    assert.match(p.current.value.time, /08 月 02 日 07:08$/)
    await Promise.all([p.decide(approve), p.decide(approve)])
    assert.equal(dialogs.length, 1)
    assert.match(dialogs[0].content, /示例社群.*王平.*10235/s)
    assert.deepEqual(writes, [['g1', 'target', approve]])
    assert.equal(backs.length, 1)
  }
})

test('免费与缴费各自授权，只有对应申请可以处理，凭证超时和迟到回调不能解锁', async t => {
  const { p, props, requests, render, writes, dialogs } = run(t, 'fees.review', { props: { permissions: ['members.free'] } })
  await settle()
  assert.equal(requests.length, 0)
  props.permissions = ['fees.review']
  await settle()
  assert.equal(requests[0][1].target, 'target')
  assert.match(p.current.value.summary, /¥128\.00/)
  const first = p.proofTurn.value
  p.decline()
  assert.equal(p.rejecting.value, false)
  await p.decide(true)
  render(false)
  assert.match(p.proofError.value, /重新加载/)
  await p.loadProof()
  render(true, first)
  await p.decide(true)
  assert.equal(dialogs.length, 0)
  render(true)
  p.decline()
  p.inputReason('请核对凭证')
  await p.decide(false)
  assert.match(dialogs[0].content, /128\.00.*请核对凭证.*不会退款/s)
  assert.deepEqual(writes, [['g1', { action: 'rejectPaid', target: 'target', reason: '请核对凭证' }]])
})

test('免费未通过原因需 1 至 500 字，取消确认保留草稿，重新进入只恢复同一对象，成功清理', async t => {
  const { p, storage, dialogs } = run(t, 'members.free', { modal: () => ({ cancel: true }) })
  await settle()
  assert.equal(p.current.value.extra, '应缴 ¥0.00')
  p.decline()
  for (const invalid of ['  ', '长'.repeat(501)]) {
    p.inputReason(invalid)
    await p.decide(false)
    assert.match(p.actionError.value, /1 至 500/)
  }
  assert.equal(dialogs.length, 0)
  p.inputReason('请补充身份资料')
  await p.decide(false)
  assert.equal(storage.size, 1)
  const other = run(t, 'members.free', { props: { group: 'other' }, storage })
  const restored = run(t, 'members.free', { storage })
  await settle()
  assert.equal(other.dialogs.length, 0)
  assert.match(restored.dialogs[0].title, /恢复/)
  assert.equal(restored.p.reason.value, '请补充身份资料')
  await restored.p.decide(false)
  assert.deepEqual(restored.writes, [['g1', { action: 'rejectFree', target: 'target', reason: '请补充身份资料' }]])
  assert.equal(storage.size, 0)
})

test('旧社群请求迟到、目标不符、会话改变都不展示其他申请，确认期间撤权不会提交', async t => {
  const response = pending(), modal = pending()
  const { p, props, writes, session } = run(t, 'members.free', {
    modal: () => modal.promise,
    api: { officeWork: async group => group === 'g1' ? response.promise :
      { items: [application('free', group === 'g2' ? 'other' : 'target')], hasMore: false } },
  })
  props.group = 'g2'
  await settle()
  response.resolve({ items: [application('free')], hasMore: false })
  await settle()
  assert.equal(p.current.value, undefined)
  props.group = 'g3'
  await settle()
  assert.ok(p.current.value)
  const op = p.decide(true)
  props.permissions = []
  modal.resolve({ confirm: true })
  await op
  assert.equal(p.current.value, undefined)
  assert.equal(writes.length, 0)
  props.permissions = ['members.free']
  await settle()
  session.epoch++
  assert.equal(p.current.value, undefined)
})

test('回包丢失或资格被撤销后，先重查状态，不直接重发审核', async t => {
  for (const status of [0, 403, 409]) {
    let writes = 0
    const { p } = run(t, 'members.free', { api: { officeAct: async () => {
      writes++
      throw new ApiError('状态已变化', status)
    } } })
    await settle()
    await p.decide(true)
    assert.ok(p.error.value)
    assert.equal(p.denied.value, status === 403)
    assert.equal(p.canDecide.value, false)
    await p.decide(true)
    assert.equal(writes, 1)
  }
})

test('凭证网络失败只能重试，同一轮只加载一次，切换社群时丢弃旧凭证', async t => {
  let attempts = 0
  const late = pending()
  const { props, p, render, writes } = run(t, 'fees.review', {
    api: { officeProof: async group => {
      if (++attempts === 1) throw new ApiError('暂未加载', 0)
      if (group === 'g1') return late.promise
      return { image: 'second-proof' }
    } },
  })
  await settle()
  assert.equal(p.proofError.value, '暂未加载')
  await p.decide(true)
  assert.equal(writes.length, 0)
  const retry = p.loadProof()
  await p.loadProof()
  assert.equal(attempts, 2)
  props.group = 'g2'
  await settle()
  late.resolve({ image: 'first-proof' })
  await retry
  assert.equal(p.proof.value, 'second-proof')
  assert.equal(p.canDecide.value, false)
  render(true)
  await p.decide(true)
  assert.deepEqual(writes, [['g2', { action: 'paid', reason: '', target: 'target' }]])
})

test('免费审批取消不通过后，晚到的输入不能污染改为通过的提交和草稿', async t => {
  const { p, storage, writes } = run(t, 'members.free')
  await settle()
  p.decline()
  p.inputReason('需要补充')
  assert.equal(storage.size, 1)
  p.decline()
  p.inputReason('上一条未处理的输入事件')
  assert.equal(storage.size, 0)
  await p.decide(true)
  assert.deepEqual(writes, [['g1', { action: 'free', reason: '', target: 'target' }]])
})

test('其他审核人已处理，取凭证返回申请不存在时清空详情，停止重试并可返回列表', async t => {
  let attempts = 0
  const { p, render, writes, backs, requests } = run(t, 'fees.review', { api: {
    officeProof: async () => {
      attempts++
      throw new ApiError('找不到待核对的缴费凭证', 404, 'MEMBERSHIP_APPLICATION_NOT_FOUND')
    },
  } })
  await settle()
  assert.match(p.unavailable.value, /已处理.*返回列表/)
  assert.equal(p.current.value, undefined)
  assert.equal(p.proofError.value, '')
  await p.loadProof()
  render(true)
  await p.decide(true)
  assert.equal(p.canDecide.value, false)
  assert.equal(attempts, 1)
  assert.equal(requests.length, 1)
  assert.equal(writes.length, 0)
  p.returnToQueue()
  assert.deepEqual(backs, [{ delta: 1 }])
})

test('提交时申请已离队也锁定操作，普通凭证服务错误仍可重试', async t => {
  let attempts = 0
  const { p, render } = run(t, 'fees.review', { api: {
    officeProof: async () => {
      if (++attempts === 1) throw new ApiError('服务暂时不可用', 404, 'SERVICE_UNAVAILABLE')
      return { image: 'payment-proof' }
    },
    officeAct: async () => { throw new ApiError('申请不存在', 404, 'MEMBERSHIP_APPLICATION_NOT_FOUND') },
  } })
  await settle()
  assert.equal(p.unavailable.value, '')
  assert.ok(p.proofError.value)
  await p.loadProof()
  render(true)
  await p.decide(true)
  assert.match(p.unavailable.value, /返回列表/)
  assert.equal(p.current.value, undefined)
  assert.equal(p.proof.value, '')
  assert.equal(p.canDecide.value, false)
})
