import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { URL } from 'node:url'
import ts from 'typescript'
import * as vue from 'vue'

const group = n => ({id:'c'+String(n).padStart(24,'0'),name:'社群'+n,registered:true,titles:['本群·理事']})
const page = (items,hasMore=false) => ({items,hasMore})
class ApiError extends Error {
  constructor(code,message,status) { super(message); this.status=status; this.code=code }
}
function setup(file, fields, api, initial) {
  if (file === 'spaces') {
    api.offices ??= async () => page([])
    api.openings ??= async () => ({ items: [], enabled: false })
    api.communityAccess ??= async () => ({ canViewRoster: false })
  }
  const hooks={}, paths=[], messages=[], current=vue.ref(initial)
  const uni = {
    showToast: data=>messages.push(data.title),
    switchTab: data=>{paths.push(data.url);data.complete()},
    stopPullDownRefresh() {},
  }
  const deps = {
    vue,
    '@/stores/session':{useSessionStore:()=>({epoch:1,member:{id:'member'}})},
    '@dcloudio/uni-app':new Proxy({},{get:(_,name)=>fn=>(hooks[name]??=[]).push(fn)}),
    '@/services/navigation':{
      navigate:path=>paths.push(path), requireProfile:async()=>true,
      routes:{spaces:'/groups',discoverGroups:'/find',joinGroup:'/preview',circle:'/circle',spaceRoster:'/list'},
    },
    '@/services/api':{api,ApiError,errorMessage:e=>e.message},
    '@/services/space-context':{activeSpace:current,selectSpace:g=>{current.value=g}},
    '@/components/business/space-icon':{spaceIcon:()=>''},
  }
  function compile(name, extra='') {
    const text=readFileSync(new URL('../src/pages/community/'+name,import.meta.url),'utf8')
    const script=name.endsWith('.ts')?text:text.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
    const code=ts.transpileModule(script+extra,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
    const result={}
    new Function('exports','require','uni',code)(result,name=>deps[name],uni)
    return result
  }
  deps['./space-list']=compile('space-list.ts')
  const exports=compile(file+'.vue','\nexport {rows,busy,more,error,loaded,load,'+fields+'}')
  return {...exports,paths,messages,current,fire:(name,arg)=>Promise.all((hooks[name]||[]).map(fn=>fn(arg)))}
}

test('仅有学加名单权限仍能进入管理，开通开关关闭不隐藏已有记录',async()=>{
  for(const [canViewRoster,enabled,records,label] of [
    [true,false,[{}],'我的社群开通记录'],[false,true,[],'创建我的社群'],[false,false,[],''],
  ]) {
    const ui=setup('spaces','manageSubtitle,openingEntry',{
      spaces:async()=>page([]),
      communityAccess:async()=>({canViewRoster}),
      openings:async(offset,limit)=>{assert.deepEqual([offset,limit],[0,1]);return {items:records,enabled}},
    })
    await ui.fire('onShow')
    await setImmediate()
    assert.equal(ui.manageSubtitle.value,canViewRoster?'查看学加社群成员名单':'')
    assert.equal(ui.openingEntry.value,label)
  }
})
test('管理与开通记录独立加载，隐藏页面后旧结果无法重新点亮入口',async()=>{
  let finish
  const ui=setup('spaces','manageSubtitle,openingEntry,openingError,officeError',{
    spaces:async()=>page([]),
    offices:async()=>page([{permissions:['members.list','board.entry']}]),
    communityAccess:async()=>{throw new Error('network')},
    openings:()=>new Promise(resolve=>{finish=resolve}),
  })
  await ui.fire('onShow')
  await setImmediate()
  assert.equal(ui.manageSubtitle.value,'管会员、看数据')
  assert.equal(ui.officeError.value,false)
  await ui.fire('onHide')
  finish({enabled:true,items:[{}]})
  await setImmediate()
  assert.equal(ui.openingEntry.value,'')
  assert.equal(ui.manageSubtitle.value,'')
})
test('active community outside first slice stays pinned, offsets exclude pins but count server overlaps',async()=>{
  const [a,b,c,d]=[1,2,3,4].map(group)
  const offsets=[]
  const ui=setup('spaces','selected,others,empty,enter',{
    spaces:async offset=>{offsets.push(offset); return offset===0?page([a,b],true):offset===2?page([b,c],true):page([d])},
    space:async id=>{assert.equal(id,c.id);return c},
  },c)
  await ui.fire('onShow')
  assert.equal(ui.selected.value.name,c.name)
  assert.equal(ui.others.value.length,2)
  await Promise.all([ui.load(true),ui.load(true)])
  await ui.load(true)
  assert.deepEqual(offsets,[0,2,4])
  assert.deepEqual(ui.others.value.map(row=>row.name),[a.name,b.name,d.name])
  await ui.enter()
  assert.equal(ui.current.value,undefined)
  assert.deepEqual(ui.paths,['/circle'])
})
test('loss of membership clears stale active community and tapping enter rechecks admission',async()=>{
  const row=group(2)
  const ui=setup('spaces','empty,enter,selected',{
    spaces:async()=>page([]),space:async()=>{throw new ApiError('COMMUNITY_JOIN_REQUIRED','已退出',403)},
  },row)
  await ui.fire('onShow')
  assert.equal(ui.empty.value,true)
  assert.equal(ui.current.value,undefined)
  await ui.enter(row)
  assert.deepEqual(ui.messages,['已退出'])
  assert.deepEqual(ui.paths,[])
})
test('empty member shortcuts route to the requested tab and invite is preview only',async()=>{
  const ui=setup('discover','mine,focusCode,previewInvite,code,applicationDate,viewApplication',{})
  await ui.fire('onLoad',{tab:'invite'})
  assert.equal(ui.focusCode.value,true)
  ui.code.value='not a code'
  ui.previewInvite()
  assert.equal(ui.paths.length,0)
  const scene='i'+'3'.repeat(24)
  ui.code.value=' '+scene+' '
  ui.previewInvite()
  assert.deepEqual(ui.paths,['/preview?scene='+scene])
  await ui.fire('onLoad',{tab:'requests'})
  assert.equal(ui.mine.value,true)
  assert.equal(ui.applicationDate('2026-12-22T16:00:00Z'),'2026-12-23')
  ui.viewApplication({state:'approved'})
  ui.viewApplication({state:'rejected',communityId:group(2).id})
  assert.deepEqual(ui.paths.slice(1),['/groups','/preview?id='+group(2).id])
})
test('discovery discards superseded searches and late results after a tab switch or hide',async()=>{
  const pending=[]
  const ui=setup('discover','mine,search,submitSearch,change,applications,groups',{
    discover:(q)=>new Promise(resolve=>pending.push({q,resolve})),
    myRequests:async()=>page([{id:'r',state:'pending'}]),
  })
  const previous=ui.fire('onShow')
  ui.search.value=' 青年 '
  ui.submitSearch()
  assert.equal(pending[1].q,'青年')
  ui.change(true)
  pending[1].resolve(page([{id:'g',join:'free'}]))
  pending[0].resolve(page([{id:'k',join:'invitation'}]))
  await previous
  await setImmediate()
  assert.equal(ui.groups.value.length,0)
  assert.equal(ui.applications.value.length,1)
  ui.change(false)
  await ui.fire('onHide')
  pending[2].resolve(page([{id:'late',join:'free'}]))
  await setImmediate()
  assert.equal(ui.rows.value.length,0)
  assert.equal(ui.loaded.value,false)
})
test('a failed append retains visible roster rows until the service denies access',async()=>{
  const g=group(3), requests=[]
  const ui=setup('space-roster','name',{
    space:async()=>({...g,canViewRoster:true}),
    spaceRoster:async(id,offset)=>{
      requests.push([id,offset])
      if(!offset)return page([{number:'1'}],true)
      if(requests.length===2)throw new Error('网络中断')
      throw new ApiError('OFFICE_FORBIDDEN','授权已撤销',403)
    },
  })
  await ui.fire('onLoad',{id:g.id})
  await ui.fire('onShow')
  await ui.load(true)
  assert.equal(ui.rows.value.length,1)
  assert.equal(ui.error.value,'网络中断')
  await ui.load(true)
  assert.equal(ui.rows.value.length,0)
  assert.equal(ui.error.value,'授权已撤销')
  assert.deepEqual(requests,[[g.id,0],[g.id,1],[g.id,1]])
})
test('member without roster rights cannot request any roster data by deep link',async()=>{
  let called=false
  const ui=setup('space-roster','name',{
    space:async()=>({...group(1),canViewRoster:false}),
    spaceRoster:async()=>{called=true;return page([])},
  })
  await ui.fire('onLoad',{id:group(1).id})
  await ui.fire('onShow')
  assert.equal(called,false)
  assert.match(ui.error.value,/暂无权/)
})
