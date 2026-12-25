import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

function loadModule(name) {
  const file = new URL('../src/pages/community/' + name + '.ts', import.meta.url)
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  new Function('exports', code)(exports)
  return exports
}

const { memberMenu, canOpenPanel, officeTitle } = loadModule('work-menu')
const { summaryTiles, planReminder } = loadModule('office-summary')
test('服务入口使用本群截止日期，不把旧到期日、操作文案或其它板块当成续费提醒', () => {
  const service=(label,value)=>({area:'service',label,value})
  const other=[service('服务到期','2026-12-10'),service('重新开通','查看订阅'),{label:'宽限至',value:'2026-12-30'}]
  assert.equal(planReminder({current:other}),'')
  for (const label of ['试用至','保留至','宽限至']) {
    assert.equal(planReminder({current:[...other,service(label,'2027-01-03')]}),label+' 2027-01-03')
  }
  assert.equal(planReminder({current:[service('到期日','2027-01-13')]}),'2027-01-13 到期')
  assert.equal(planReminder({current:[service('服务状态','已归档')]}),'已归档')
  assert.equal(planReminder({current:[service('宽限至','查看订阅')]}),'')
})
const keys = rows => rows.map(row => row.key)
const office = (permissions, role = 'assistant', owner = false) => ({ permissions, role, owner })

test('会员管理先给名单，再按权限展示审核和统计，授权顺序不影响默认页', () => {
  const menu = memberMenu(['fees.review', 'members.active', 'members.register', 'members.profile',
    'members.join', 'members.list', 'members.title', 'members.stats', 'members.actions'])
  assert.equal(menu.list, 'members.list')
  assert.deepEqual(keys(menu.pages), ['list', 'audits', 'stats'])
  assert.deepEqual(keys(menu.review), ['members.join', 'fees.review'])
  assert.deepEqual(keys(menu.stats), ['members.stats', 'members.active', 'members.actions'])
  assert.deepEqual(memberMenu(['members.contact', 'members.export']).pages, [])
  assert.equal(canOpenPanel('members', '', '', office([])), false)
})

test('只有职务分配权可单人或批量调整，不能查看完整会员资料，撤权后原链接失效', () => {
  const row = office(['members.title'])
  const menu = memberMenu(row.permissions)
  assert.equal(menu.list, '')
  assert.deepEqual(keys(menu.pages), ['titles'])
  assert.equal(canOpenPanel('titles', '', '', row), true)
  assert.equal(canOpenPanel('batch', '', '', row), true)
  assert.equal(canOpenPanel('edit', '', '', row), false)
  assert.equal(canOpenPanel('edit', '', '陈晓', row), true)
  for (const section of ['members.title', 'members.list', 'members.profile']) {
    assert.equal(canOpenPanel('person', section, '陈晓', row), false)
  }
  row.permissions = ['members.list']
  assert.equal(canOpenPanel('edit', '', '陈晓', row), false)
  assert.equal(canOpenPanel('batch', '', '', row), false)
})

test('仅有资格操作权限时沿用相应人员名单，详情必须有匹配的名单权限和对象', () => {
  for (const section of ['members.register', 'members.revoke', 'members.remove']) {
    const row = office([section])
    assert.equal(memberMenu(row.permissions).list, section)
    assert.equal(canOpenPanel('person', section, '会员甲', row), true)
    assert.equal(canOpenPanel('person', section, '', row), false)
    assert.equal(canOpenPanel('person', 'members.list', '会员甲', row), false)
    assert.equal(canOpenPanel('person', 'members.profile', '会员甲', row), false)
  }
})

test('入群、免费在册、缴费审核逐项授权，列表与详情不能跨队列访问', () => {
  const names = { 'members.join': '入群审核', 'members.free': '免费在册审核', 'fees.review': '缴费凭证核对' }
  for (const [section, title] of Object.entries(names)) {
    const row = office([section])
    assert.deepEqual(keys(memberMenu(row.permissions).pages), ['audits'])
    assert.equal(officeTitle('review', section), title)
    for (const key of Object.keys(names)) {
      for (const target of ['', '申请甲']) {
        assert.equal(canOpenPanel('review', key, target, row), key === section)
      }
    }
    assert.equal(canOpenPanel('fees', 'fees.review', '', row), section === 'fees.review')
    assert.equal(canOpenPanel('analysis', section, '', row), false)
  }
})

test('统计链接核对具体权限，非本模块及未知面板均不可用', () => {
  const row = office(['members.links', 'activity.feedback', 'circle.review'])
  assert.deepEqual(keys(memberMenu(row.permissions).pages), ['stats'])
  assert.equal(canOpenPanel('analysis', 'members.links', '', row), true)
  assert.equal(canOpenPanel('analysis', 'members.rank', '', row), false)
  assert.equal(canOpenPanel('events', 'reviews', '', row), true)
  assert.equal(canOpenPanel('posts', 'circle.review', '', row), true)
  assert.equal(canOpenPanel('events', 'circle.review', '', row), false)
  assert.equal(canOpenPanel('posts', 'reviews', '', row), false)
  assert.equal(canOpenPanel('unknown', '', '', row), false)
  assert.equal(officeTitle('analysis', 'members.links'), '邀请链路')
  assert.equal(officeTitle('analysis', 'unknown'), '统计与分析')
  assert.equal(officeTitle('review', 'unknown'), '申请审核')
  assert.equal(officeTitle('computer', ''), '电脑端管理')
  assert.equal(officeTitle('handover', ''), '负责人交接')
  assert.equal(officeTitle('constructor', ''), '社群管理')
})

test('电脑端管理需要本群实际授权，独立交接不能由群权限推断', () => {
  assert.equal(canOpenPanel('computer','','',office([])),false)
  assert.equal(canOpenPanel('computer','','',office(['members.title'])),true)
  assert.equal(canOpenPanel('computer','','',office(['members.list'],'operator')),true)
  assert.equal(canOpenPanel('handover','','',office(['board.entry'],'chair',true)),false)
})

test('看板、待办、会长管理和负责人设置分开授权', () => {
  const operator = office(['board.entry', 'board.tasks'], 'operator')
  assert.equal(canOpenPanel('tasks', '', '', operator), true)
  assert.equal(canOpenPanel('board', '', '', operator), true)
  for (const grant of ['board.tasks', 'board.entry']) {
    assert.equal(canOpenPanel('tasks', '', '', office([grant])), false)
  }
  const chair = office(['board.entry'], 'chair')
  for (const panel of ['admins', 'plan']) {
    assert.equal(canOpenPanel(panel, '', '', operator), false)
    assert.equal(canOpenPanel(panel, '', '', chair), true)
  }
  assert.equal(canOpenPanel('settings', '', '', chair), false)
  assert.equal(canOpenPanel('settings', '', '', office(['board.entry'], 'chair', true)), true)
})

test('会长取当前在册和实收，运营取首次加入与成功报名人数，不混用申请金额、次数或其他字段', () => {
  const view = {
    current: [{ label: '正式在册', value: '186' }, { label: '社群成员', value: '248' }],
    metrics: [
      { label: '应收（元）', value: '20000.00' }, { label: '已核对实收（元）', value: '12600.00' },
      { label: '成功报名次数', value: '51' }, { label: '成功报名人数', value: '46' },
      { label: '活跃会员', value: '83', detail: 'active', previous: '7%' },
      { label: '首次在册', value: '9' }, { label: '首次加入', value: '12' },
    ],
  }
  assert.deepEqual(summaryTiles(view, true), [
    { label: '当前在册', value: '186' }, { label: '活跃人数', value: '83' }, { label: '会费实收', value: '¥12,600' },
  ])
  assert.deepEqual(summaryTiles(view, false), [
    { label: '新增成员', value: '12' }, { label: '活跃人数', value: '83' }, { label: '活动报名', value: '46' },
  ])
})

test('没有获授权的数据时不补零，真实零值和未知值分别呈现', () => {
  for (const chair of [true, false]) {
    assert.deepEqual(summaryTiles({ current: [], metrics: [] }, chair), [])
    const view = { current: [], metrics: [{ label: '活跃会员', value: '0' }, { label: '应收（元）', value: '800.00' }] }
    assert.deepEqual(summaryTiles(view, chair), [{ label: '活跃人数', value: '0' }])
  }
})

test('实收金额保留分位和千分位，整数省去 .00，缺失标记不加币种', () => {
  for (const [value, expected] of [['0.00', '¥0'], ['0.01', '¥0.01'], ['1000.10', '¥1,000.10'],
    ['1234567.00', '¥1,234,567'], ['—', '—']]) {
    const view = { current: [], metrics: [{ label: '已核对实收（元）', value }] }
    assert.deepEqual(summaryTiles(view, true), [{ label: '会费实收', value: expected }])
    assert.deepEqual(summaryTiles(view, false), [])
  }
})
