import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import ts from 'typescript'
import * as vue from 'vue'

const read = name => readFileSync(new URL('../src/pages/community/' + name, import.meta.url), 'utf8')
const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
function moduleOf(name) {
  const result = {}
  new Function('exports', compile(read(name + '.ts')))(result)
  return result
}
const menu = moduleOf('work-menu')
const summary = moduleOf('office-summary')
const source = read('OfficeFees.vue').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
const setup = new Function('exports','require','defineProps','defineEmits','globalThis',
  compile(source + '\nexport {setting,total,tasks,settingError,countError,loadSetting,loadCount,open}'))
const settle = () => setImmediate()
const all = ['fees.settings','fees.review','fees.follow','fees.ledger']
const page = (items=[], extra={}) => ({items,hasMore:false,...extra})
function run(t, permissions, reply=()=>page()) {
  const props = vue.reactive({group:'A', permissions:[...permissions]})
  const session = vue.reactive({epoch:1})
  const scope = vue.effectScope(), calls=[], opens=[], ui={}
  let unmount, tick
  const api = {officeWork:async(group,input)=>{
    calls.push([group,input.section])
    assert.deepEqual(input,{section:input.section,offset:0,limit:1})
    return reply(input.section, group)
  }}
  const deps = {
    vue:{...vue,onUnmounted:f=>{unmount=f}},
    '@/services/api':{api,errorMessage:e=>e.message},
    '@/stores/session':{useSessionStore:()=>session},
    './work-menu':menu,'./office-summary':summary,
  }
  scope.run(()=>setup(ui, name=>deps[name], ()=>props, ()=> (...args)=>opens.push(args), {
    setInterval:f=>{tick=f;return 1}, clearInterval:()=>{tick=undefined},
  }))
  t.after(()=>{unmount();scope.stop()})
  return {props,session,calls,opens,ui,poll:()=>tick?.()}
}

test('会费四项权限独立，未获授权时不会取数或打开详情', async t => {
  for (const key of [...all,'fees.export']) {
    const {ui,opens,calls} = run(t,[key])
    await settle()
    const permitted = all.includes(key)
    assert.equal(menu.canOpenPanel('fees','','',{permissions:[key]}),permitted)
    for (const other of all) {
      assert.equal(menu.canOpenPanel('fees',other,'',{permissions:[key]}),other===key)
      ui.open(other)
    }
    assert.deepEqual(calls,all.slice(0,2).includes(key)?[['A',key]]:[])
    assert.deepEqual(ui.tasks.value.map(task=>task.key),all.slice(1).includes(key)?[key]:[])
    assert.deepEqual(opens,permitted?[['open',key==='fees.review'?'review':'fees','',key]]:[])
  }
})

test('设置按元展示，收款码仅显示方式，待办采用跨页总数，审核完成刷新为零', async t => {
  let count=21
  const {ui,poll} = run(t,all,key=>key==='fees.settings'
    ?page([{cells:['收费','1234.50','收款说明']}],{qr:'data:image/png;base64,sample'})
    :page(count?[{}]:[],{hasMore:count>1,total:count}))
  await settle()
  assert.deepEqual(ui.setting.value,{mode:'收费入会',amount:'¥1,234.50 / 人',method:'线下收款码'})
  assert.equal(ui.total.value,21)
  assert.deepEqual(ui.tasks.value.map(row=>row.label),['缴费审核','会费跟进','会费明细'])
  assert.deepEqual(all.map(k=>menu.officeTitle('fees',k)),['会费设置','缴费审核','会费跟进','会费明细'])
  count=0
  poll()
  await settle()
  assert.equal(ui.total.value,0)
})

test('未设置、免费、有收款说明、未设收款方式分别显示，不能误报渠道', async t => {
  let items=[]
  const {ui}=run(t,['fees.settings'],()=>page(items))
  await settle()
  assert.equal(ui.setting.value,null)
  items=[{cells:['免费','0.00','']}]
  await ui.loadSetting()
  assert.deepEqual(ui.setting.value,{mode:'免费入会',amount:'免会费',method:'无需收款'})
  items=[{cells:['收费','300.00','线下转账']}]
  await ui.loadSetting()
  assert.deepEqual(ui.setting.value,{mode:'收费入会',amount:'¥300 / 人',method:'线下收款（见说明）'})
  items=[{cells:['收费','300.00','']}]
  await ui.loadSetting()
  assert.equal(ui.setting.value.method,'未设置')
})

test('设置和待办失败可独立重试，缺失金额、总数均不显示假数据', async t => {
  let valid=false
  const {ui}=run(t,all,key=>{
    if (valid) return key==='fees.settings'?page([{cells:['收费','28.00','']}]):page([],{total:3})
    if (key==='fees.settings') throw new Error('读取失败')
    return page([{}],{hasMore:true})
  })
  await settle()
  assert.equal(ui.settingError.value,'读取失败')
  assert.ok(ui.countError.value)
  assert.equal(ui.total.value,undefined)
  valid=true
  await ui.loadCount()
  assert.equal(ui.total.value,3)
  assert.equal(ui.settingError.value,'读取失败')
  await ui.loadSetting()
  assert.equal(ui.setting.value.amount,'¥28 / 人')
  assert.equal(ui.settingError.value,'')
})

test('不完整的收费数据不可显示为免费或未设置', async t => {
  const {ui}=run(t,['fees.settings'],()=>page([{cells:['收费','','']}]))
  await settle()
  assert.equal(ui.setting.value,undefined)
  assert.ok(ui.settingError.value)
})

test('切群、撤权及账号变化不显示旧设置或待办，停掉无权限轮询', async t => {
  const pending = []
  const {ui,session,props,calls,opens,poll} = run(t,all,(key,group)=>group==='A'
    ?new Promise(resolve=>pending.push(resolve))
    :key==='fees.settings'?page([{cells:['免费','0.00','']}]):page([],{total:1}))
  props.group='B'
  await settle()
  for (const resolve of pending) resolve(page([{cells:['收费','100.00','']}],{total:15}))
  await settle()
  assert.equal(ui.setting.value.mode,'免费入会')
  assert.equal(ui.total.value,1)
  props.permissions=['fees.follow']
  await settle()
  poll()
  ui.open('fees.settings')
  assert.equal(ui.setting.value,undefined)
  assert.equal(ui.total.value,undefined)
  session.epoch++
  await settle()
  ui.open('fees.follow')
  assert.deepEqual(opens,[])
  assert.equal(calls.length,4)
})
