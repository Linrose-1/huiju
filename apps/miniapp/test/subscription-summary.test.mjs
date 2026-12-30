import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'
import { compileScript, compileTemplate, parse } from 'vue/compiler-sfc'

const filename = 'pages/community/SubscriptionPanel.vue'
const source = readFileSync(new URL('../src/' + filename, import.meta.url), 'utf8')
const { descriptor } = parse(source, { filename })
const template = compileTemplate({
  filename, id: 'subscription', source: descriptor.template.content,
  compilerOptions: { isCustomElement: () => true },
})
assert.deepEqual(template.errors, [])

function compile(code) {
  const deps = {
    // These tests inspect rendered text and click targets, without attaching native input directives to a DOM.
    vue: { ...vue, inject: (_, fallback) => fallback, onMounted() {}, onUnmounted() {}, withDirectives: vnode => vnode },
    '@/stores/session': { useSessionStore: () => ({ epoch: 1 }) },
    '@/services/wechat/subscribe': {},
    '@/services/api': { api: {}, errorMessage: error => error.message },
  }
  const result = {}
  const output = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  new Function('exports', 'require', output)(result, key => deps[key])
  return result
}
const component = compile(compileScript(descriptor, { id: 'subscription' }).content).default
const { render } = compile(template.code)
const flatten = node => [node, ...(Array.isArray(node.children) ? node.children.flatMap(flatten) : [])]
const label = root => flatten(root).filter(n => n.type !== vue.Comment && typeof n.children === 'string')
  .map(n => n.children).join(' ').replace(/\s+/g, ' ').trim()
function panel(t, data) {
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const ctx = vue.proxyRefs(scope.run(() => component.setup({ group: 'club', bottom: 0 }, { expose() {}, emit() {} })))
  ctx.data = { name: '云栖', used: 4, catalog: { billing: { manual: true } }, orders: [], ...data }
  const tree = () => render(ctx, [])
  return {
    ctx,
    text: () => label(tree()),
    click: (name, index = 0) => {
      const button = flatten(tree()).filter(n => n.props?.onClick && label(n).includes(name))[index]
      assert.ok(button, name)
      button.props.onClick({ stopPropagation() {} })
    },
  }
}

test('过期套餐标清上期，宽限期、有效期和待生效的下期各自显示', t => {
  const current = { id:'first', name:'基础档', months:1, start:'2026-11-11', end:'2026-12-10', base:100, extra:0 }
  const p = panel(t, { status:'保留期', current, until:'2027-06-15' })
  assert.match(p.text(), /上期 · 基础档/)
  assert.doesNotMatch(p.text(), /本期 · 基础档/)
  p.ctx.data.status = '已归档'
  assert.match(p.text(), /上期 · 基础档/)
  p.ctx.data.until = undefined
  p.ctx.data.status = '续费宽限'
  assert.match(p.text(), /到期套餐 · 基础档/)
  p.ctx.data.status = '生效中'
  p.ctx.data.next = { ...current, id:'second', name:'成长档' }
  assert.match(p.text(), /本期 · 基础档.*下期 · 待生效 · 成长档/)
})

const base = { paid: 20000, remaining: 19, duration: 31, amount: 12258, order: 'order-first', channel: 'manual', explanation: '套餐按付费日折算' }
const addon = { paid: 1200, remaining: 5, duration: 15, amount: 400, order: 'order-second', channel: 'bank', explanation: '按增购服务期折算' }

test('整体退订先展示金额、影响和逐笔天数，展开编号不改变金额且不沿用到新报价', t => {
  const p = panel(t, { refund: { kind: 'whole', fingerprint: 'first', total: 12658, parts: [base, addon] } })
  assert.match(p.text(), /可退金额 ¥126.58.*立即停服.*实付 ¥200.00 可退 ¥122.58 剩余 19 天 \/ 共 31 天.*实付 ¥12.00 可退 ¥4.00 剩余 5 天 \/ 共 15 天/)
  assert.doesNotMatch(p.text(), /order-/)
  p.click('查看订单号')
  assert.match(p.text(), /¥126.58.*order-first.*order-second/)
  p.ctx.data.refund = { kind: 'future', fingerprint: 'other', total: 20000, parts: [{ ...base, remaining: 31, amount: 20000, explanation: '未生效，全额退回' }] }
  assert.match(p.text(), /本期服务不受影响.*剩余 31 天.*未生效，全额退回/)
  assert.doesNotMatch(p.text(), /停服|order-/)
})

test('零元退订仍显示影响和确认，补核无新增则不提供提交按钮', t => {
  const p = panel(t, { refund: { kind: 'whole', fingerprint: 'last', total: 0, parts: [{ ...base, remaining: 0, amount: 0 }] } })
  assert.match(p.text(), /¥0.00.*停服.*剩余 0 天.*确认申请/)
  p.ctx.extraReview = 'review'
  p.ctx.data.refund.parts = []
  assert.match(p.text(), /无补充明细/)
  assert.doesNotMatch(p.text(), /查看订单号|确认补充明细|确认申请/)
})

test('审核状态和各笔实退状态分别可见，展开只查看当前记录，非负责人无撤回入口', t => {
  const p = panel(t, { owner: false, reviews: [
    { id: 'a', state: 'approved', kind: 'whole', total: 12658, returned: 12258,
      lines: [{ ...base, id: 'first', state: 'done' }, { ...addon, id: 'second', state: 'failed' }] },
    { id: 'b', state: 'waiting', kind: 'whole', total: 12258, returned: 0,
      lines: [{ ...base, order: 'order-third', id: 'third', state: 'waiting' }] },
  ] })
  assert.match(p.text(), /已通过.*已退 ¥122.58.*未退 ¥4.00.*退款失败/)
  assert.doesNotMatch(p.text(), /撤回申请|order-/)
  p.click('查看退款明细')
  assert.match(p.text(), /order-first.*order-second/)
  assert.doesNotMatch(p.text(), /order-third/)
  p.click('查看退款明细')
  assert.match(p.text(), /order-third/)
  assert.doesNotMatch(p.text(), /order-first/)
  p.ctx.data.owner = true
  assert.match(p.text(), /核对新增到账.*撤回申请/)
})

test('订单提示保留异常及补交入口，待转账订单号可直接核对，其他编号按需展开', t => {
  const quote = { name: '成长档', action: 'buy', months: 1, total: 20000, id: 'order-late' }
  const p = panel(t, {
    orders: [{ quote, channel: 'bank', service: '未生效', issue: '需核对', state: 'closed', received: null }],
    pending: { ...quote, id: 'order-pending' }, pendingChannel: 'manual',
  })
  assert.match(p.text(), /购买套餐 · 成长档 ¥200.00.*已关闭.*未生效.*需核对.*补交转账凭证/)
  assert.doesNotMatch(p.text(), /order-/)
  p.click('订单详情')
  assert.match(p.text(), /order-late/)
  p.click('收起详情')
  p.click('查看订单号')
  assert.match(p.text(), /order-pending/)
  p.click('收起订单号')
  assert.doesNotMatch(p.text(), /order-/)
  p.ctx.data.pendingChannel = 'bank'
  assert.match(p.text(), /转账时请注明以下订单号 order-pending.*上传转账凭证/)
})
