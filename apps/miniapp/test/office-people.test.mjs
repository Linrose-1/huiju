import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers'
import ts from 'typescript'
import * as vue from 'vue'

const flush = () => new Promise(resolve => setImmediate(resolve))
function pending() {
  let resolve, reject
  const promise = new Promise((ok,fail) => { resolve=ok; reject=fail })
  return { promise,resolve,reject }
}
function mount(mode, initial, api, storage=new Map()) {
  const editor = ['edit','batch','titles'].includes(mode)
  const filename = editor ? 'TitleAssignment' : 'OfficePeople'
  const bindings = editor ? 'rows,picked,pick,startBatch,options,select,preview,save,editing,confirming,selected,clearAll,stale,more,allowSave,error'
    : 'items,person,input,applyFilter,criteria,change,load,error,more,section,keyword,activeQualification,assignmentEntry'
  const sfc=readFileSync(new URL('../src/pages/community/'+filename+'.vue',import.meta.url),'utf8')
  const script=sfc.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
  const code=ts.transpileModule(script+'\nexport { '+bindings+' }',{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }}).outputText
  const props=vue.reactive({mode,group:'group-a',bottom:0,section:'members.list',target:'',name:'南湾商会',
    permissions:['members.list'],...initial})
  const session=vue.reactive({epoch:0,member:{id:'manager'}})
  const messages=[],events=[],page={}
  let unmount
  const deps={
    vue:{...vue,onUnmounted:fn=>{unmount=fn}},
    '@/stores/session':{useSessionStore:()=>session},
    '@/services/api':{api,errorMessage:e=>e.message},
    '@/services/api/environment':{API_BASE_URL:'test://local'},
  }
  const uni={
    showModal:async opts=>{messages.push(opts);return {confirm:true}},
    showToast:()=>{},pageScrollTo:()=>{},navigateBack:()=>events.push(['back']),
    getStorageSync:key=>storage.get(key),setStorageSync:(key,value)=>storage.set(key,value),
    removeStorageSync:key=>storage.delete(key),
  }
  new Function('exports','require','defineProps','defineEmits','uni',code)(
    page,key=>deps[key],()=>props,()=>((...args)=>events.push(args)),uni,
  )
  return {page,props,session,messages,events,unmount}
}
const row=(id,qualification='正式在册')=>({id,cells:['100'+id,'姓名'+id,qualification,'109'+id,'创意','号码'],titles:['商会·理事','商会·会员']})
const response=(items,hasMore=false)=>({
  columns:['会员编号','名称','资格','用户编号','行业','绑定电话'],items,hasMore,total:4,registered:3,
})

test('本群检索与筛选替换在途查询，追加失败保留已读名单，重试按响应长度推进',async()=>{
  const calls=[],requests=[]
  const {page,props,events}=mount('list',{},{
    officeWork:(group,input)=>{calls.push([group,input]);const req=pending();requests.push(req);return req.promise},
  })
  page.input.value=' 陈晓 '
  page.applyFilter()
  page.applyFilter('registered')
  page.applyFilter('registered')
  assert.equal(requests.length,3)
  assert.deepEqual(events.at(-1),['filter','陈晓','registered'])
  assert.deepEqual(calls[2],['group-a',{section:'members.list',offset:0,limit:20,search:'陈晓',qualification:'registered'}])
  requests[2].resolve(response([row('1')],true))
  requests[1].resolve(response([row('2')]))
  requests[0].reject(new Error('旧请求'))
  await flush()
  assert.equal(page.error.value,'')
  assert.deepEqual(page.criteria.value.map(c=>c.count),[4,3,1])
  assert.deepEqual(page.items.value.map(r=>r.id),['1'])
  assert.equal(page.items.value[0].account,'')
  assert.equal(page.items.value[0].phone,'')
  props.bottom++
  await flush()
  requests[3].reject(new Error('网络中断'))
  await flush()
  assert.equal(page.error.value,'网络中断')
  assert.equal(page.items.value.length,1)
  assert.deepEqual(page.criteria.value.map(c=>c.count),[4,3,1])
  assert.equal(page.keyword.value,'陈晓')
  void page.load(true)
  requests[4].resolve(response([row('1'),row('3')],true))
  await flush()
  props.bottom++
  await flush()
  assert.deepEqual(calls.slice(3).map(c=>c[1].offset),[1,1,3])
  requests[5].resolve(response([row('4')]))
  await flush()
  assert.deepEqual(page.items.value.map(r=>r.id),['1','3','4'])
  assert.equal(page.more.value,false)
})

test('名单追加与在册办理收到 401 或 403 后立即清空资料、计数和历史检索条件',async()=>{
  for (const status of [401,403]) {
    const denied=Object.assign(new Error('权限已变化'),{status})
    const list=mount('list',{search:'姓名1',qualification:'registered'},{
      officeWork:async(_group,input)=>{
        if(input.offset) throw denied
        return response([row('1')],true)
      },
    })
    await flush()
    assert.equal(list.page.items.value.length,1)
    await list.page.load(true)
    assert.equal(list.page.items.value.length,0)
    assert.equal(list.page.more.value,false)
    assert.deepEqual(list.page.criteria.value.map(c=>c.count),[undefined,undefined,undefined])
    assert.equal(list.page.input.value,'')
    assert.deepEqual(list.events.at(-1),['filter','',''])
    assert.equal(list.page.error.value,'权限已变化')

    const detail=mount('person',{target:'1',permissions:['members.list','members.profile','members.contact','members.revoke']},{
      officeWork:async()=>response([row('1')]),
      officeAct:async()=>{throw denied},
    })
    await flush()
    assert.equal(detail.page.person.value.phone,'号码')
    await detail.page.change('revoke')
    assert.equal(detail.page.person.value,undefined)
    assert.equal(detail.page.error.value,'权限已变化')
    await detail.page.change('revoke')
    assert.equal(detail.messages.length,1)
  }
})

test('详情按人核对授权，普通成员隐藏职务，重复点击只确认一次，撤权中断办理',async()=>{
  const actions=[],lookups=[]
  const {page,props,messages}=mount('person',{target:'2',permissions:['members.list','members.profile','members.register']},{
    officeWork:async(group,input)=>{lookups.push(input);return response([row('1'),row('2','普通成员')])},
    officeAct:async(group,input)=>actions.push([group,input]),
  })
  await flush()
  assert.deepEqual(lookups[0],{section:'members.profile',limit:1,offset:0,target:'2'})
  assert.equal(page.person.value.account,'1092')
  assert.equal(page.person.value.number,'1002')
  assert.equal(page.person.value.phone,'')
  assert.equal(page.person.value.titles,undefined)
  await page.change('remove')
  await page.change('revoke')
  assert.equal(messages.length,0)
  props.permissions=[]
  await flush()
  assert.equal(page.person.value,undefined)
  assert.equal(lookups.length,1)
  props.permissions=['members.register']
  props.section='members.register'
  await flush()
  assert.equal(lookups.at(-1).section,'members.register')
  assert.equal(page.person.value.account,'')
  await Promise.all([page.change('register'),page.change('register')])
  assert.equal(messages.length,1)
  assert.match(messages[0].content,/南湾商会[\s\S]*姓名2 · 1002/)
  assert.deepEqual(actions,[['group-a',{action:'register',target:'2'}]])
})

const t1={id:'a',name:'理事',active:true},t2={id:'b',name:'副秘书长',active:true}
const member=memberId=>({memberId,name:'会员'+memberId,number:'100'+memberId,titles:[t1],revision:'r'+memberId})
const api={
  titleRoster:async(group,offset,id)=>({version:3,items:id?[member(id)]:[member('1'),member('2')],hasMore:false}),
  titleCatalog:async()=>({settings:{version:3},items:[t1,t2,{id:'c',name:'停用',active:false}],hasMore:false}),
}
test('批量选人强制明确选择或清空，合并提交一次并保留每位会员的原版本',async()=>{
  const calls=[]
  const {page,events}=mount('batch',{},{
    ...api,titleAssign:async(group,body)=>calls.push([group,body]),
  })
  await flush()
  for(const person of page.rows.value) page.pick(person)
  page.startBatch()
  await flush()
  assert.equal(page.allowSave.value,false)
  page.preview()
  assert.equal(page.confirming.value,false)
  assert.deepEqual(page.options.value.map(t=>t.id),['a','b'])
  page.select(t1);page.select(t2);page.select(t2,true)
  page.preview()
  page.select(t2)
  await Promise.all([page.save(),page.save()])
  assert.deepEqual(calls,[['group-a',{version:3,ids:['b','a'],targets:[
    {memberId:'1',revision:'r1'},{memberId:'2',revision:'r2'},
  ]}]])
  assert.deepEqual(events,[['saved',2]])
})
test('保存结果未知后禁止重发，草稿只在相同社群、对象和版本下提示恢复',async()=>{
  const store=new Map(),calls=[]
  const service={...api,titleAssign:async()=>{calls.push(1);throw new Error('超时')}}
  const {page,unmount}=mount('edit',{target:'1'},service,store)
  await flush()
  page.select(t1);page.preview();await page.save()
  assert.equal(page.stale.value,true)
  assert.match(page.error.value,/结果未确认/)
  page.preview();await page.save()
  assert.equal(calls.length,1)
  unmount()
  const other=mount('edit',{group:'group-b',target:'1'},service,store)
  const same=mount('edit',{target:'1'},service,store)
  await flush()
  assert.equal(other.messages.length,0)
  assert.equal(same.messages.length,1)
  assert.equal(same.page.selected.value.length,0)
  assert.equal(same.page.allowSave.value,true)
})
test('仅职务授权不请求名单或资料，跨社群迟到响应与丢失的编辑对象不可提交',async()=>{
  const pendingRoster=pending()
  const {page,props}=mount('titles',{},{
    titleRoster:async group=>group==='group-a'?pendingRoster.promise:{version:3,items:[member('2')],hasMore:false},
  })
  props.group='group-b'
  await flush()
  pendingRoster.resolve({version:7,items:[member('1')],hasMore:false})
  await flush()
  assert.deepEqual(page.rows.value.map(p=>p.memberId),['2'])
  props.mode='edit';props.target='1'
  await flush()
  assert.equal(page.editing.value,false)
  assert.equal(page.allowSave.value,false)
  assert.match(page.error.value,/已不在可调整/)
})
test('资格办理与调职并存时，单独进入可调职名单，完整名单不可推断隐藏职务',async()=>{
  const {page,props}=mount('list',{section:'members.register',permissions:['members.register','members.title']},{
    officeWork:async(_group,input)=>input.section==='members.register' ? response([row('1','普通成员')])
      : response([{...row('1'),titles:undefined},{...row('2'),titles:[]}]),
  })
  await flush()
  assert.equal(page.assignmentEntry.value.mode,'titles')
  assert.equal(page.items.value[0].titles,undefined)
  props.section='members.list';props.permissions=['members.list','members.title']
  await flush()
  assert.equal(page.assignmentEntry.value.mode,'batch')
  assert.deepEqual(page.items.value[0].titles,page.items.value[1].titles)
  props.permissions=['members.list']
  await flush()
  assert.equal(page.assignmentEntry.value,undefined)
})
test('受限名单没有在册人时不允许进入批量编辑，调职中遇撤权清空已有资料',async()=>{
  const first=mount('batch',{},{
    titleRoster:async()=>({items:[],version:2,hasMore:false}),
  })
  await flush()
  first.page.startBatch()
  assert.equal(first.page.editing.value,false)
  assert.equal(first.page.allowSave.value,false)
  const {page}=mount('edit',{target:'1'},{
    ...api,titleAssign:async()=>{throw Object.assign(new Error('管理授权已变更'),{status:403})},
  })
  await flush()
  assert.deepEqual(page.options.value.map(t=>t.id),['b'])
  page.select(t2);page.preview();await page.save()
  assert.equal(page.error.value,'管理授权已变更')
  assert.equal(page.picked.value.length,0)
  assert.equal(page.rows.value.length,0)
  assert.equal(page.confirming.value,false)
  assert.equal(page.allowSave.value,false)
})
