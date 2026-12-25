import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'
import * as vue from 'vue'
import ts from 'typescript'

const read = path => readFileSync(new URL('../src/pages/community/' + path, import.meta.url), 'utf8')
const compile = code => ts.transpileModule(code, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const menu = {}
new Function('exports', compile(read('work-menu.ts')))(menu)
const script = read('WorkPanel.vue').match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
const setup = new Function('exports', 'require', 'defineProps', 'defineEmits', 'uni', compile(script +
  '\nexport { start, close, submit, setRejecting, proofRendered, proof, canDecide, revision, busy, target, rejecting, reason, error, notice, section }'))

function harness(t, overrides = {}) {
  const props = vue.reactive({ group: 'community-a', permissions: ['members.free', 'fees.review'], bottom: 0 })
  const session = vue.reactive({ epoch: 1 })
  const calls = [], dialogs = [], reloads = []
  const api = {
    officeProof: async () => ({ image: 'data:image/png;base64,proof' }),
    officeAct: async (group, input) => calls.push({ group, ...input }),
    officeWork: async (group, input) => {
      reloads.push([group, input.section])
      return { items: [], columns: [], hasMore: false }
    },
    ...overrides.api,
  }
  let dispose
  const deps = {
    vue: { ...vue, onUnmounted: fn => { dispose = fn } },
    '@/services/api': { api, errorMessage: e => e.message },
    '@/stores/session': { useSessionStore: () => session },
    './work-menu': menu,
  }
  const panel = {}, scope = vue.effectScope()
  t.after(() => scope.stop())
  scope.run(() => setup(panel, key => deps[key], () => props, () => () => {}, {
    showModal: async options => {
      dialogs.push(options)
      return overrides.confirm ? overrides.confirm() : { confirm: true }
    },
  }))
  async function open(action) {
    panel.section.value = action === 'paid' ? 'fees.review' : 'members.free'
    await panel.start({ id: 'application-id', cells: ['M001', '王女士'], action })
  }
  return { panel, calls, dialogs, reloads, props, session, dispose, open }
}

test('免费审核不通过须明确选择、填写原因并确认，空白或超过 500 字不提交，重复操作只处理一次', async t => {
  const { panel, open, dialogs, calls, reloads } = harness(t)
  await open('free')
  panel.setRejecting(true)
  for (const invalid of ['   ', '长'.repeat(501)]) {
    panel.reason.value = invalid
    await panel.submit()
    assert.match(panel.error.value, /不通过原因/)
  }
  assert.equal(dialogs.length, 0)
  const reason = '请重新填写'.repeat(100)
  panel.reason.value = '  ' + reason + '  '
  await Promise.all([panel.submit(), panel.submit()])
  assert.equal(dialogs.length, 1)
  assert.match(dialogs[0].title, /不通过/)
  assert.match(dialogs[0].content, /王女士.*申请人.*请重新填写/s)
  assert.deepEqual(calls, [{ group: 'community-a', target: 'application-id', action: 'rejectFree', reason }])
  assert.deepEqual(reloads, [['community-a', 'members.free']])
  assert.equal(panel.reason.value, '')
  assert.equal(panel.target.value, undefined)
})

test('取消确认保留原因，改为通过则清空原因且只使用原通过动作', async t => {
  for (const mode of ['free', 'paid']) {
    let confirm = false
    const { panel, open, calls, dialogs } = harness(t, { confirm: () => ({ confirm }) })
    await open(mode)
    if (mode === 'paid') panel.proofRendered(panel.revision.value, true)
    panel.setRejecting(true)
    panel.reason.value = '缺少资料'
    await panel.submit()
    assert.equal(panel.reason.value, '缺少资料')
    assert.equal(panel.rejecting.value, true)
    assert.equal(calls.length, 0)
    panel.setRejecting(false)
    assert.equal(panel.reason.value, '')
    confirm = true
    await panel.submit()
    assert.match(dialogs[1].title, /通过/)
    assert.doesNotMatch(dialogs[1].content, /缺少资料/)
    assert.deepEqual(calls, [{ group: 'community-a', target: 'application-id', action: mode, reason: '' }])
  }
})

test('收费审核必须等凭证实际显示，加载失败或旧图片事件不放行，不通过会提示不退款', async t => {
  let offline = true
  const { panel, open, calls, dialogs, reloads } = harness(t, {
    api: { officeProof: async () => {
      if (offline) throw new Error('下载失败')
      return { image: 'data:image/png;base64,proof' }
    } },
  })
  await open('paid')
  assert.match(panel.error.value, /下载失败/)
  await panel.submit()
  offline = false
  await open('paid')
  const old = panel.revision.value
  panel.proofRendered(old, false)
  assert.match(panel.error.value, /无法显示/)
  await open('paid')
  panel.proofRendered(old, true)
  panel.setRejecting(true)
  await panel.submit()
  assert.equal(panel.rejecting.value, false)
  assert.equal(dialogs.length, 0)
  panel.proofRendered(String(panel.revision.value), true)
  panel.setRejecting(true)
  panel.reason.value = ' 凭证金额不一致 '
  await panel.submit()
  assert.match(dialogs[0].content, /凭证金额不一致.*不会退款/s)
  assert.deepEqual(calls, [{ group: 'community-a', target: 'application-id', action: 'rejectPaid', reason: '凭证金额不一致' }])
  assert.deepEqual(reloads, [['community-a', 'fees.review']])
})

test('确认期间切群、换号、撤权、离开工作台均阻止旧处理', async t => {
  for (const invalidate of [
    h => { h.props.group = 'community-b'; h.props.group = 'community-a' },
    h => { h.session.epoch++ },
    h => { h.props.permissions.splice(0, 1) },
    h => h.dispose(),
  ]) {
    let finish
    const h = harness(t, { confirm: () => new Promise(resolve => { finish = resolve }) })
    await h.open('free')
    h.panel.setRejecting(true)
    h.panel.reason.value = '请重新核对资料'
    const pending = h.panel.submit()
    invalidate(h)
    finish({ confirm: true })
    await pending
    assert.equal(h.calls.length, 0)
    assert.equal(h.panel.target.value, undefined)
    assert.equal(h.panel.reason.value, '')
    assert.equal(h.panel.busy.value, false)
  }
})

test('无对应权限不得审核，切群后旧缴费凭证不得回填', async t => {
  let finish, requests = 0
  const h = harness(t, { api: {
    officeProof: () => { requests++; return new Promise(resolve => { finish = resolve }) },
  } })
  h.props.permissions = ['members.list']
  await h.open('free')
  await h.open('paid')
  assert.equal(h.panel.target.value, undefined)
  assert.equal(requests, 0)
  h.props.permissions = ['fees.review']
  const pending = h.open('paid')
  h.props.group = 'community-b'
  finish({ image: 'old-proof' })
  await pending
  assert.equal(h.panel.proof.value, '')
  assert.equal(h.panel.target.value, undefined)
  assert.equal(h.calls.length, 0)
})
