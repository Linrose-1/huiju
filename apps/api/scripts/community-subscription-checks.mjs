import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import console from 'node:console'
import { shift } from '../dist/communities/subscription-pricing.js'

// Called only by the guarded self-use fixture on a disposable server.
export async function checkSubscriptions({insertMember,call,rows,platform,operator,owner,current,guest,member,a,b,pilot,second,pending}) {
  const root='/admin/subscriptions',view={command:'view'}
  const admin=(body,code=200,key=pilot.id)=>call(root+'/'+key,platform,body,code)
  const base=id=>'/office/communities/'+id
  const office=(body,code=200,id=a,user=current)=>call(base(id)+'/subscription',user,body,code)
  const quote=async (fn,args)=>(await fn({command:'preview',...args})).preview
  const finish=(q,extra={})=>({command:'submit',id:q.id,fingerprint:q.fingerprint,action:q.action,tier:q.tier,
    months:q.months||undefined,extra:q.quantity,reason:'沙箱核对',...q.months?{received:q.total,receipt:randomUUID()}:{},...extra})
  await call(root,operator,undefined,403)
  await call(root+'/'+pilot.id,operator,view,403)
  await office(view,403,a,guest)
  await office({command:'confirm'},403)
  const cfg=await call(root,platform)
  assert.equal(cfg.self,false)
  assert.equal(cfg.days,30)
  if(!cfg.version) await admin({command:'preview',action:'buy'},409)
  cfg.trial=true;cfg.seats=100;cfg.trialTier=1
  cfg.tiers.forEach((t,i)=>{
    t.base=[100,200,300][i]
    t.prices.forEach((p,j)=>Object.assign(p,{price:(i+1)*[10000,27000,98000][j],discount:100,unit:1200*[1,3,12][j]}))
  })
  const config=await call(root,platform,cfg,200,'PUT')
  await call(root,platform,cfg,409,'PUT')
  const trial={action:'trial'}
  await office({command:'preview',...trial},409)
  const q=await quote(admin,trial)
  const t=await admin(finish(q))
  assert.equal(t.status,'试用中')
  const overview=await call(base(a)+'/board',current,{area:'overview',period:'month',board:'chair',mode:'pulse'})
  const pulse=Object.fromEntries(overview.current.map(({label,value})=>[label,value]))
  assert.equal(pulse['服务状态'],t.status)
  assert.equal(pulse['服务到期'],t.current.end)
  assert.equal(pulse['名额上限'],String(t.current.base+t.current.extra))
  assert.equal(pulse['剩余名额'],String(Math.max(0,t.current.base+t.current.extra-t.used)))
  const operations=await call(base(a)+'/board',current,{area:'overview',period:'month',board:'ops',mode:'pulse'})
  assert.ok(!operations.current.some(r=>r.area==='service'))
  assert.equal(t.current.end,shift(t.today,29))
  await admin(finish(q))
  await admin({command:'preview',...trial},409)
  await admin({command:'preview',action:'extend',days:5},409)
  const extension=await quote(admin,{action:'extend',days:5,reason:'合作'})
  const longer=await admin(finish(extension,{days:5}))
  assert.equal(longer.current.end,shift(t.today,34))
  const purchase={action:'buy',months:1,tier:0}
  const first=await quote(office,purchase)
  assert.equal(first.gift,35)
  const send={...purchase,command:'submit',id:first.id,fingerprint:first.fingerprint}
  await office(send,409,b)
  await office(send)
  const waiting='/admin/community-openings?billing=pending'
  assert.ok((await call(waiting,platform)).items.some(r=>r.communityId===a))
  await call(waiting,operator,undefined,403)
  assert.equal((await office(send,200,a,owner)).pending.total,9900)
  const confirm=finish(first,{command:'confirm'})
  await admin({...confirm,received:1},409)
  await admin(confirm,409,second.id)
  const bought=await admin(confirm)
  assert.ok(!(await call(waiting,platform)).items.some(r=>r.communityId===a))
  assert.equal(bought.current.end,shift(bought.current.paidEnd,35))
  assert.equal(bought.orders[0].state,'paid')
  assert.equal((await admin(confirm)).orders.length,3)
  const stale=await quote(office,{action:'renew',tier:1})
  config.tiers[0].prices[0].price=10500
  await call(root,platform,config,200,'PUT')
  await office({command:'submit',id:stale.id,action:'renew',tier:1,fingerprint:stale.fingerprint},409)
  assert.equal((await office(view)).orders[0].received,9900)
  // Fill the actual roster, then race two independent approvals for the last seat.
  const initial=(await office(view)).used
  for(let i=initial;i<99;i++) {
    const id=randomUUID(),n=id.replaceAll('-','').slice(0,20)
    await insertMember('INSERT INTO members(id,member_number,invite_code,inviter_member_id) VALUES (?,?,?,?)',id,n,owner.id)
    await rows('INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,join_confirmed_at,is_registered) VALUES (?,?,?,?,utc_timestamp(3),utc_timestamp(3),1)',[a,id,9000+i,'R'+i])
  }
  const applicants=[]
  for(const i of [1,2,3]) {
    const person=await member(500+i),target=randomUUID()
    await rows('INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,join_confirmed_at) VALUES (?,?,?,?,utc_timestamp(3),utc_timestamp(3))',[a,person.id,9900+i,'F'+i])
    if(i<3) await rows("INSERT INTO community_membership_applications(id,community_id,member_id,amount_cents,mode) VALUES (?,?,?,0,'free')",[target,a,person.id])
    applicants.push({id:person.id,target})
  }
  assert.ok((await office(view)).alerts.some(x=>x.includes('90%')))
  const act=(action,target,code)=>call(base(a)+'/act',current,{action,target},code)
  const results=await Promise.all(applicants.slice(0,2).map(p=>act('free',p.target,[200,409])))
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  const loser=applicants[results.findIndex(r=>r.status===409)]
  const winner=applicants[results.findIndex(r=>r.status===200)]
  assert.equal((await office(view)).used,100)
  await act('register',applicants[2].id,409)
  assert.equal((await rows('SELECT status FROM community_membership_applications WHERE id=?',[loser.target]))[0].status,'pending_review')
  await act('revoke',winner.id,200)
  await act('free',loser.target,200)
  const renew=await quote(admin,{action:'renew',tier:0})
  const scheduled=await admin(finish(renew))
  assert.equal(scheduled.next.start,shift(bought.current.end,1))
  assert.equal(scheduled.orders[0].service,'待生效')
  const extra=await quote(admin,{action:'add',extra:3})
  assert.equal(extra.total,3600)
  const addition=finish(extra)
  await Promise.all([admin(addition),admin(addition)])
  await act('register',applicants[2].id,200)
  const expanded=await office(view)
  assert.equal(expanded.current.extra,3)
  assert.equal(expanded.used,101)
  assert.ok(expanded.alerts.some(x=>x.includes('下期还差 1')))
  const board=await call(base(a)+'/board',current,{area:'service',period:'month',board:'chair'})
  assert.equal(board.current.find(x=>x.label==='剩余名额').value,'2')
  const fill=await quote(admin,{action:'next',extra:1})
  assert.equal(fill.total,1200)
  await admin(finish(fill,{receipt:confirm.receipt}),409)
  assert.equal((await admin(finish(fill))).next.extra,1)
  assert.equal((await office({...view,limit:2})).hasMore,true)
  const self=(body,code)=>admin(body,code,pending.id)
  const open=await quote(self,{action:'buy',prefix:'ZZ',tier:1,months:3})
  const activate=finish(open,{prefix:'ZZ'})
  await self({...activate,received:2},409)
  assert.equal((await rows('SELECT community_id FROM community_openings WHERE id=?',[pending.id]))[0].community_id,null)
  await self(activate);await self(activate)
  const [created]=await rows('SELECT community_id FROM community_openings WHERE id=?',[pending.id])
  assert.equal((await office(view,200,created.community_id,guest)).current.base,200)
  await office(view,403,created.community_id,owner)
  const right=(body,code)=>admin(body,code,second.id)
  const purchaseB=await quote(right,purchase)
  await right(finish(purchaseB))
  await rows('UPDATE plan_terms SET starts=?,ends=?,paid_end=? WHERE community_id=?',[shift(t.today,-31),shift(t.today,-1),shift(t.today,-1),b])
  assert.equal((await right(view)).status,'续费宽限')
  await right({command:'preview',action:'add',extra:1},409)
  assert.equal((await quote(right,{action:'renew'})).start,t.today)
  await rows('UPDATE plan_terms SET starts=?,ends=?,paid_end=? WHERE community_id=?',[shift(t.today,-38),shift(t.today,-8),shift(t.today,-8),b])
  const expired=await right(view)
  assert.equal(expired.status,'保留期')
  assert.equal(expired.current.paidEnd,shift(t.today,-8))
  assert.equal(expired.current.end,expired.current.paidEnd)
  assert.equal((await quote(right,purchase)).start,t.today)
  // Simulate a lower-capacity renewal crossing midnight. Only the new term is in force.
  await rows('UPDATE plan_terms SET starts=?,ends=? WHERE community_id=? AND months=0',[shift(t.today,-100),shift(t.today,-74),a])
  await rows('UPDATE plan_terms SET starts=?,paid_end=?,ends=? WHERE id=?',
    [shift(t.today,-73),shift(t.today,-43),shift(t.today,-8),expanded.current.id])
  await rows('UPDATE plan_terms SET starts=?,paid_end=?,ends=?,extra=0 WHERE id=?',
    [shift(t.today,-7),shift(t.today,23),shift(t.today,23),expanded.next.id])
  const over=await office(view)
  assert.equal(over.current.id,expanded.next.id)
  assert.equal(over.next,undefined)
  assert.equal(over.used,101)
  assert.ok(over.alerts.some(x=>x.includes('超额处理期已结束')))
  await act('register',winner.id,409)
  await admin(finish(await quote(admin,{action:'add',extra:2})))
  await act('register',winner.id,200)
  assert.equal((await office(view)).used,102)
  await office({command:'preview',action:'renew',tier:0},409)
  const trialPilot={...pilot,name:'试用'+owner.number,id:randomUUID()}
  await call('/admin/community-openings/pilot',platform,trialPilot)
  const trialGroup=(await rows('SELECT community_id FROM community_openings WHERE id=?',[trialPilot.id]))[0].community_id
  const auto=(body,code)=>office(body,code,trialGroup)
  const currentConfig=await call(root,platform)
  const opened=await call(root,platform,{...currentConfig,self:true},200,'PUT')
  const preview=await quote(auto,trial)
  const submission={command:'submit',action:'trial',id:preview.id,fingerprint:preview.fingerprint}
  assert.equal((await auto(submission)).status,'试用中')
  await auto(submission)
  await auto({command:'preview',...trial},409)
  await rows('UPDATE plan_terms SET starts=?,ends=? WHERE community_id=?',[shift(t.today,-30),shift(t.today,-1),trialGroup])
  assert.equal((await auto(view)).status,'保留期')
  await auto({command:'preview',...trial},409)
  await call(root,platform,{...opened,self:false},200,'PUT')
  console.log('5.1–5.5 passed: manual activation, pricing, renewal, concurrency 99/100, release, next seats, grace, access, rollback and replay')
}
