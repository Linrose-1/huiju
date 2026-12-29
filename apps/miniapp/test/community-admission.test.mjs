import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'
import * as vue from 'vue'
import ts from 'typescript'

const scene = 'i' + '1'.repeat(24)
const row = { id:'c'+'2'.repeat(24), name:'邀请社群', version:1, joined:false, state:'none', join:'review', canInvite:false }
function joinPage(overrides = {}) {
  const session = { epoch:1 }, hooks = {}, calls = []
  const api = {
    previewJoin:async ref=>{ calls.push(['preview',ref]); return {...row} },
    confirmJoin:async (ref,version)=>{calls.push(['confirm',ref,version]); return {...row,state:'pending'}},
    ...overrides,
  }
  const deps = {
    vue, '@dcloudio/uni-app':Object.fromEntries(['onLoad','onShow','onUnload','onHide','onPullDownRefresh','onShareAppMessage'].map(key=>[key,fn=>{hooks[key]=fn}])),
    '@/services/api':{api,errorMessage:e=>e.message},
    '@/services/navigation':{requireProfile:async()=>true,routes:{joinGroup:'/join',circle:'/home'}},
    '@/stores/session':{useSessionStore:()=>session},
    '@/services/space-context':{activeSpace:vue.ref()},
  }
  const file = readFileSync(new URL('../src/pages/community/join.vue',import.meta.url),'utf8')
  const script = file.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
  const code = ts.transpileModule(script+'\nexport { action, load, info, busy, error }',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const page = {}
  new Function('exports','require','uni',code)(page,name=>deps[name],{showToast(){},hideShareMenu(){},stopPullDownRefresh(){}})
  hooks.onLoad({scene})
  return { page, session, hooks, calls }
}
test('opening an invite only previews it, double taps create a single application and no membership',async()=>{
  const {page,calls,hooks}=joinPage()
  await page.load()
  assert.deepEqual(calls,[['preview',scene]])
  assert.equal(hooks.onShareAppMessage().path,'/home')
  await Promise.all([page.action('join'),page.action('join')])
  assert.deepEqual(calls[1],['confirm',scene,1])
  assert.equal(calls.length,2)
  assert.equal(page.info.value.state,'pending')
  assert.equal(page.info.value.joined,false)
})
test('identity changes require fresh preview, a hidden page discards late responses',async()=>{
  const {page,session,calls,hooks}=joinPage()
  await page.load()
  session.epoch++
  await page.action('join')
  assert.deepEqual(calls,[['preview',scene],['preview',scene]])
  const pending=page.load()
  hooks.onHide()
  await pending
  assert.equal(page.info.value,undefined)
})
test('refresh during join leaves the submission and its result intact',async()=>{
  let finish
  const {page,calls,hooks}=joinPage({
    confirmJoin:()=>new Promise(resolve=>{finish=resolve}),
  })
  await page.load()
  const action=page.action('join')
  await hooks.onPullDownRefresh()
  assert.equal(calls.length,1)
  finish({...row,state:'pending'})
  await action
  assert.equal(page.info.value.state,'pending')
})
test('a share carries only the current authorized community invitation',async()=>{
  const {page,hooks,session}=joinPage({
    previewJoin:async()=>({...row,canInvite:true,joined:true}),
    inviteGroup:async id=>{assert.equal(id,row.id);return {scene}},
  })
  await page.load()
  await page.action('invite')
  assert.equal(hooks.onShareAppMessage().path,'/join?scene='+scene)
  session.epoch++
  assert.equal(hooks.onShareAppMessage().path,'/home')
})
test('expired invitation fails closed and a retry reloads the intended community',async()=>{
  let attempts = 0
  const {page,calls}=joinPage({previewJoin:async()=>{ if (++attempts===1) throw new Error('已失效');return row }})
  await page.load()
  assert.equal(page.error.value,'已失效')
  await page.action('join')
  assert.equal(calls.length,0)
  await page.load()
  assert.equal(page.info.value.id,row.id)
})
