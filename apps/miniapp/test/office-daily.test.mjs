import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import ts from 'typescript'
import * as vue from 'vue'

const read = name => readFileSync(new URL('../src/pages/community/' + name, import.meta.url), 'utf8')
const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const menu = {}
new Function('exports', compile(read('work-menu.ts')))(menu)
const script = read('OfficeDaily.vue').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
const setup = new Function('exports', 'require', 'defineProps', 'defineEmits',
  compile(script + '\nexport {total,error,load,open}'))
const page = count => ({ items: [{ cells: [String(count)] }], hasMore: false })

function run(t, panel, permissions, reply = () => page(0)) {
  const props = vue.reactive({ group: 'A', panel, permissions })
  const session = vue.reactive({ epoch: 1 })
  const scope = vue.effectScope(), ui = {}, calls = [], opens = []
  const api = { officeWork: async (group, input) => {
    calls.push([group, input])
    return reply(group)
  } }
  const deps = {
    vue: { ...vue, onUnmounted: vue.onScopeDispose },
    '@/services/api': { api, errorMessage: e => e.message },
    '@/stores/session': { useSessionStore: () => session },
    './work-menu': menu,
  }
  scope.run(() => setup(ui, name => deps[name], () => props, () => (...args) => opens.push(args)))
  t.after(() => scope.stop())
  return { props, session, ui, calls, opens }
}

const sections = {
  events: ['activity.stats', 'activity.list', 'activity.roster', 'activity.moderate', 'activity.feedback', 'reviews'],
  posts: ['circle.stats', 'circle.list', 'circle.review', 'circle.moderate'],
}
const all = Object.values(sections).flat()

function checkOpens(opens, panel, allowed) {
  assert.deepEqual(opens, allowed.map((key, index) => {
    const args = ['open', panel, '', key]
    if ((key.endsWith('.stats') || key === 'activity.list') && opens[index]?.length === 5) args.push('upcoming')
    return args
  }))
}

test('活动和商友圈逐项授权，报名、评论与点评、内容审核和违规处置不串权', async t => {
  for (const [panel, keys] of Object.entries(sections)) {
    for (const grant of [...keys.filter(k => k !== 'reviews'), 'fees.review']) {
      const permissions = [grant]
      const { ui, calls, opens } = run(t, panel, permissions)
      await setImmediate()
      const allowed = keys.filter(key => (key === 'reviews' ? 'activity.feedback' : key) === grant)
      assert.equal(menu.canOpenPanel(panel, '', '', { permissions }), !!allowed.length)
      for (const key of all) {
        assert.equal(menu.canOpenPanel(panel, key, '', { permissions }), allowed.includes(key))
        ui.open(key)
      }
      checkOpens(opens, panel, allowed)
      assert.deepEqual(calls, grant.endsWith('.stats') ? [['A', { section: grant, offset: 0, limit: 1 }]] : [])
    }
  }
})

test('兼管两个模块也只能打开当前模块的栏目，栏目标题与入口名称一致', async t => {
  for (const [panel, keys] of Object.entries(sections)) {
    const { ui, opens } = run(t, panel, all)
    await setImmediate()
    const area = panel === 'events' ? '活动' : '商友圈'
    const links = menu.workMenu(all).find(group => group.area === area).links
    assert.deepEqual(links.map(link => link.section).sort(), [...keys].sort())
    for (const link of links) assert.equal(menu.officeTitle(panel, link.section), link.label)
    for (const key of [...all, 'unknown']) ui.open(key)
    checkOpens(opens, panel, keys)
  }
})

test('统计失败不显示为零，重新加载可正常显示零场活动和非零帖子数', async t => {
  for (const [panel, section, count] of [['events', 'activity.stats', 0], ['posts', 'circle.stats', 24]]) {
    let failed = true
    const { ui, calls } = run(t, panel, [section], () => {
      if (failed) throw new Error('读取统计失败')
      return page(count)
    })
    await setImmediate()
    assert.equal(ui.total.value, undefined)
    assert.ok(ui.error.value)
    failed = false
    await ui.load()
    assert.equal(ui.total.value, count)
    assert.equal(ui.error.value, '')
    assert.equal(calls.length, 2)
  }
})

test('切换社群、撤权和切换账号时，丢弃旧统计并拦截旧入口', async t => {
  const pending = new Map()
  const { ui, props, session, opens } = run(t, 'posts', ['circle.stats', 'circle.review'],
    group => new Promise(resolve => pending.set(group, resolve)))
  await setImmediate()
  props.group = 'B'
  await setImmediate()
  pending.get('B')(page(7))
  await setImmediate()
  pending.get('A')(page(91))
  await setImmediate()
  assert.equal(ui.total.value, 7)
  props.permissions = ['circle.review']
  await setImmediate()
  assert.equal(ui.total.value, undefined)
  ui.open('circle.stats')
  props.group = 'C'
  props.permissions = ['circle.stats', 'circle.review']
  await setImmediate()
  session.epoch++
  pending.get('C')(page(52))
  await setImmediate()
  assert.equal(ui.total.value, undefined)
  ui.open('circle.review')
  assert.deepEqual(opens, [])
})

test('空行和异常统计不冒充零，切换栏目后使用对应口径与图标', async t => {
  const replies = [{ items: [] }, page(' '), page(-1), page('9007199254740992'), page(8)]
  const { props, ui, calls } = run(t, 'events', all, () => replies.shift())
  await setImmediate()
  for (let n = 0; n < 4; n++) {
    if (n) await ui.load()
    assert.ok(ui.error.value)
    assert.equal(ui.total.value, undefined)
  }
  props.panel = 'posts'
  await setImmediate()
  assert.equal(calls.at(-1)[1].section, 'circle.stats')
  assert.equal(ui.total.value, 8)
  assert.equal(ui.error.value, '')
  for (const item of menu.dailySections) {
    assert.ok(readFileSync(new URL('../src/static/self-ui/' + item.icon + '.png', import.meta.url)).length)
  }
})
