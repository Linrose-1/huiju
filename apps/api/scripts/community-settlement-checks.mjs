import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import console from 'node:console'
import sharp from 'sharp'
import { SettlementWorker } from '../dist/communities/settlement-worker.js'
import { shift } from '../dist/communities/subscription-pricing.js'
import { displayTime } from '../dist/communities/board-period.js'
import { allocation } from '../dist/communities/settlement.js'

const payments=new Map(),sent=[]
export const channel={
  appId:'test-payment',ready(){},
  async prepay(id,received,payer){
    payments.set(id,{receipt:randomUUID(),received,payer})
    return {package:'prepay_id=test',timeStamp:'1',nonceStr:'test',paySign:'test'}
  },
  async lookup(id){return payments.get(id)},
  async refund(request,receipt,total,amount,submit){
    assert.ok(amount<=total)
    if(submit){sent.push(request);throw new Error('simulated timeout')}
    assert.equal(request,sent.at(-1))
    return {status:'SUCCESS',receipt:randomUUID()}
  },
}
export async function checkSettlement({call,rows,platform,owner,current,guest,pilot,second,module}) {
  const calc=(amount,n,left,action='buy')=>{
    const start='2026-01-01',end=shift(start,n-1)
    const q={start,paidEnd:end,end,action,seatsFee:action==='add'?amount:0}
    return allocation(q,q,amount,shift(end,-left)).amount
  }
  assert.equal(calc(365000,365,100)+calc(90000,180,100,'add')+calc(365000,365,365),515000)
  assert.equal(calc(1,2,1),1)
  assert.equal(calc(1,3,1),0)
  const proof='data:image/png;base64,'+(await sharp({create:{width:8,height:8,channels:3,background:'red'}}).png().toBuffer()).toString('base64')
  const root='/admin/subscriptions',open={...pilot,name:'收退款'+owner.number,id:randomUUID()}
  await call('/admin/community-openings/pilot',platform,open)
  const [{community_id:id}]=await rows('SELECT community_id FROM community_openings WHERE id=?',[open.id])
  const admin=(body,code=200,key=open.id)=>call(root+'/'+key,platform,body,code)
  const office=(body,code=200,user=current)=>call('/office/communities/'+id+'/subscription',user,body,code)
  const initial=await call(root,platform)
  let cfg=initial
  async function change(fields){
    cfg=await call(root,platform,{...cfg,billing:{...cfg.billing,...fields}},200,'PUT')
  }
  const view={command:'view'},payer='虚构单位',reason='隔离校验'
  const create=async (action,way,expected=200,extra=0)=>{
    const spec={action,tier:0,months:1,extra}
    const q=(await office({command:'preview',...spec})).preview
    await office({command:'submit',...spec,id:q.id,fingerprint:q.fingerprint,channel:way},expected,owner)
    return q
  }
  const book=async(action,extra=0)=>{
    const spec={action,tier:0,months:1,extra}
    const q=(await admin({command:'preview',...spec})).preview
    return admin({...spec,command:'submit',id:q.id,fingerprint:q.fingerprint,reason,payer,receipt:randomUUID(),received:q.total})
  }
  // Failed previous runs can leave a non-default policy in the disposable database.
  await change({review:'manual',bank:false,manual:true,wechat:false})
  await create('buy','bank',409)
  await change({bank:true,manual:false,account:'虚构单位 试验银行 000',wechat:true})
  await create('buy','manual',409)
  const q=await create('buy','bank')
  const transfer={command:'proof',id:q.id,payer,proof}
  const paid={command:'reconcile',id:q.id,payer,reason,received:q.total,receipt:randomUUID()}
  await admin(paid,409)
  assert.equal((await office(transfer)).status,'未订阅')
  await office({command:'voucher',id:q.id},403)
  assert.match((await admin({command:'voucher',id:q.id})).image,/^data:image\/jpeg/)
  await admin(paid,409,second.id)
  await admin({command:'returnProof',id:q.id,reason})
  const firstVersion=(await office(view)).orders[0].proofRevision
  // Correction is finance-only. A stale submission or confirmation must not use the replacement evidence.
  const wrong={...transfer,payer:'误填单位'}
  await office({...wrong,proofRevision:firstVersion})
  const back={proofRevision:firstVersion,command:'returnProof',id:q.id,reason:'请核对付款单位'}
  await office(back,403)
  await admin(back,409,second.id)
  await admin({...back,reason:''},409)
  const returned=(await admin(back)).orders[0]
  const proofRevision=returned.proofRevision
  assert.ok(proofRevision)
  assert.equal(returned.proof,false)
  assert.equal((await office(view)).orders[0].correction,back.reason)
  await office(transfer,409)
  transfer.proofRevision=proofRevision
  await office(transfer)
  await admin(back,409)
  await admin(paid,409)
  paid.proofRevision=proofRevision
  assert.equal((await rows('SELECT id FROM plan_vouchers WHERE community_id=? AND id IN (?,?)',[id,q.id,proofRevision])).length,2)
  assert.equal((await rows("SELECT id FROM community_events WHERE community_id=? AND action='plan.proof.return'",[id])).length,2)
  await office({command:'voucher',id:q.id,proofRevision},403)
  assert.match((await admin({command:'voucher',id:q.id,proofRevision})).image,/^data:image\/jpeg/)
  await admin(paid,409,second.id)
  await change({manual:true,bank:false})
  await Promise.all([admin(paid),admin(paid)])
  await admin({...back,proofRevision},409)
  delete paid.proofRevision
  assert.equal((await office(view)).orders.length,1)
  const base='/office/communities/'+id
  const policy=await call(base+'/policy',owner)
  const openPolicy=await call(base+'/policy',owner,{...policy,mode:'open',confirmed:true})
  const post=randomUUID()
  await rows("INSERT INTO circle_posts(id,community_id,visibility,author_id,request_id,category,title,body) VALUES (?,?,'platform',?,?,'service','历史链接','演示')",[post,id,owner.id,randomUUID()])
  const link='/circle/posts/'+post
  await call(link)
  await rows('INSERT INTO community_chairs(community_id,member_id) VALUES (?,?)',[id,guest.id])
  assert.equal((await office(view,200,guest)).owner,false)
  await office({command:'refundPreview',kind:'whole'},403,guest)
  await rows('DELETE FROM community_chairs WHERE community_id=? AND member_id=?',[id,guest.id])
  await office(view,403,guest)
  const extra=await create('add','wechat',200,3)
  const pay={command:'pay',id:extra.id}
  await office(pay,409)
  await rows('INSERT INTO wechat_identities(id,member_id,app_id,open_id) VALUES (?,?,?,?)',[randomUUID(),owner.id,channel.appId,randomUUID()])
  assert.ok((await office(pay,200,owner)).payment)
  const worker=module.get(SettlementWorker)
  await Promise.all([worker.query(extra.id),worker.query(extra.id)])
  assert.equal((await office(view)).current.extra,3)
  const request=async(kind,disputed=false)=>{
    const args={kind,reason,disputed},quote=(await office({command:'refundPreview',...args})).refund
    const data=await office({command:'request',...args,fingerprint:quote.fingerprint})
    assert.equal(data.reviews[0].total,quote.total)
    return data.reviews[0]
  }
  await book('renew');await book('next',2)
  const r=await request('future')
  assert.equal(r.lines.length,2)
  assert.equal((await office(view)).next,undefined)
  assert.equal((await office({command:'withdraw',id:r.id})).next.extra,2)
  await change({review:'conditional',threshold:r.total})
  assert.equal((await request('future')).state,'approved')
  const first=await request('whole')
  assert.equal(first.state,'waiting')
  await rows('UPDATE plan_reviews SET requested=DATE_SUB(requested,INTERVAL 2 DAY) WHERE id=?',[first.id])
  await office({command:'preview',action:'add',extra:1},409)
  const currentTerm=(await office(view)).current
  await admin({command:'deny',id:first.id},409)
  assert.equal((await admin({command:'deny',id:first.id,reason})).current.end,shift(currentTerm.end,2))
  const whole=await request('whole')
  await office({command:'approve',id:whole.id,reason},403)
  await book('add',1)
  const approve={command:'approve',id:whole.id,reason}
  await admin(approve,409)
  const supplement={id:whole.id,kind:'whole'}
  const preview=(await office({...supplement,command:'refundPreview'})).refund
  assert.equal(preview.parts.length,1)
  await office({...supplement,command:'supplement',fingerprint:preview.fingerprint})
  const stopped=await admin(approve)
  assert.equal(stopped.status,'保留期')
  assert.equal(stopped.until,shift(stopped.today,179))
  const suspended=async()=> (await rows('SELECT * FROM plan_suspended WHERE community_id=?',[id])).length
  assert.equal(await suspended(),1)
  await call(link,null,undefined,404)
  const board={board:'chair',area:'overview',period:'week'}
  await call(base+'/board',current,board)
  await call(base+'/policy',owner,{...openPolicy,mode:'private',confirmed:true},409)
  await call('/admissions/preview/'+id,guest,undefined,409)
  const lines=stopped.reviews[0].lines
  const wx=lines.find(l=>l.channel==='wechat'),bank=lines.find(l=>l.channel==='bank')
  await assert.rejects(worker.process(wx.id),/simulated/)
  await admin({command:'retry',id:wx.id,reason},409)
  await rows('UPDATE plan_refunds SET poll=UTC_TIMESTAMP(3) WHERE id=?',[wx.id])
  await worker.process(wx.id)
  assert.equal(sent.length,1)
  const failed=await admin({command:'failed',id:bank.id,reason})
  assert.equal(failed.reviews[0].returned,wx.amount)
  await admin({command:'retry',id:bank.id,reason})
  const refund={command:'settle',id:bank.id,reason,payer,received:bank.amount,proof,receipt:randomUUID(),paidAt:displayTime(Date.now()).slice(0,16)}
  await admin({...refund,payer:'非原付款方'},409)
  await Promise.all([admin(refund),admin(refund)])
  assert.equal((await office(view)).reviews[0].returned,wx.amount+bank.amount)
  await rows('UPDATE plan_terms SET stopped=DATE_SUB(stopped,INTERVAL 180 DAY) WHERE id=?',[currentTerm.id])
  assert.equal((await office(view)).status,'已归档')
  await call(base+'/board',current,board,409)
  await office({command:'preview',action:'buy'},409)
  await office(view,403,guest)
  const restore=await office({command:'restore',reason})
  await admin({command:'approve',reason,id:restore.reviews[0].id})
  assert.equal((await book('buy')).status,'生效中')
  assert.equal(await suspended(),0)
  await call(link)
  assert.ok((await office(view)).orders.some(o=>o.quote.id===q.id))
  const late=await create('add','manual',200,1)
  await office({command:'close',id:late.id})
  const exception=await admin({...paid,id:late.id,receipt:randomUUID(),received:1})
  assert.equal(exception.orders[0].issue,'订单关闭后到账')
  await admin({command:'returnPayment',id:late.id,reason})
  const renewal=await create('renew','manual')
  await rows(`INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,join_confirmed_at,is_registered)
    SELECT ?,member_id,sequence_no,user_number,joined_at,join_confirmed_at,is_registered FROM community_members
    WHERE community_id=(SELECT community_id FROM community_openings WHERE id=?) AND is_registered LIMIT 101`,[id,pilot.id])
  const shortage=await admin({...paid,id:renewal.id,receipt:randomUUID(),received:renewal.total})
  assert.equal(shortage.next,undefined)
  assert.ok(shortage.orders[0].issue.includes('额度不足'))
  await office({command:'preview',action:'renew',extra:1},409)
  const cover={command:'cover',id:renewal.id,receipt:randomUUID(),payer,reason,received:renewal.unit}
  await admin({...cover,received:1},409)
  const covered=await admin(cover)
  assert.equal(covered.next.extra,1)
  await admin(cover,409)
  await change({review:'auto'})
  const cancel=await request('future')
  assert.equal(cancel.state,'approved')
  assert.equal(cancel.total,renewal.total+renewal.unit)
  await change({review:'conditional',threshold:1})
  const crossing=await book('renew',1)
  await book('next',2)
  const held=await request('future')
  assert.equal(held.state,'waiting')
  await rows('UPDATE plan_terms SET starts=?,ends=?,paid_end=? WHERE id=?',
    [shift(crossing.today,-31),shift(crossing.today,-1),shift(crossing.today,-1),crossing.current.id])
  await rows('UPDATE plan_terms SET starts=? WHERE id=?',[crossing.today,crossing.next.id])
  const beforeDecision=await office(view)
  assert.equal(beforeDecision.status,'续费宽限')
  assert.equal(beforeDecision.current.id,crossing.current.id)
  assert.equal(beforeDecision.next,undefined)
  const refundNext=await admin({command:'approve',id:held.id,reason})
  assert.equal(refundNext.status,'续费宽限')
  assert.equal(refundNext.reviews[0].total,held.total)
  assert.equal(refundNext.reviews[0].lines.length,2)
  assert.ok(refundNext.reviews[0].lines.every(l=>l.amount===l.paid))
  await admin({command:'approve',id:held.id,reason},409)
  await change(initial.billing)
  const desk='/admin/community-openings',gate=await call(desk,platform)
  const enabled=await call(desk+'/settings',platform,{enabled:true,version:gate.version},200,'PUT')
  const key=randomUUID(),route='/office/communities/opening-'+key+'/subscription'
  await call('/community-openings',guest,{id:key,name:'付费首单'+owner.number,contact:'19900000001',version:0})
  await call(desk+'/'+key+'/review',platform,{approve:true,version:1})
  await call(desk+'/settings',platform,{enabled:false,version:enabled.version},200,'PUT')
  await call(route,owner,view,403)
  await change({wechat:true})
  const firstOrder={action:'buy',tier:0,months:1,prefix:'SY',channel:'wechat'}
  const quote=(await call(route,guest,{command:'preview',...firstOrder})).preview
  await call(route,guest,{command:'submit',...firstOrder,id:quote.id,fingerprint:quote.fingerprint})
  const [reserved]=await rows('SELECT community_id,state FROM community_openings WHERE id=?',[key])
  assert.equal(reserved.state,'awaiting_payment')
  const home='/office/communities/'+reserved.community_id+'/subscription'
  await call(home,guest,view,403)
  await rows('INSERT INTO wechat_identities(id,member_id,app_id,open_id) VALUES (?,?,?,?)',[randomUUID(),guest.id,channel.appId,randomUUID()])
  assert.ok((await call(route,guest,{command:'pay',id:quote.id})).payment)
  await call(home,guest,view,403)
  await change({wechat:false})
  await call(route,guest,{command:'query',id:quote.id})
  await worker.query(quote.id)
  assert.equal((await rows('SELECT COUNT(*) n FROM community_chairs WHERE community_id=?',[reserved.community_id]))[0].n,1)
  assert.equal((await call(home,guest,view)).owner,true)
  assert.equal((await call(route,guest,view)).status,'已开通')
  // Recreate the same-day cancellation race on each collection path, independently of the renewal cases.
  await change({manual:true,bank:true,account:'虚构单位 测试账户',wechat:true,review:'manual'})
  for(const way of ['manual','bank','wechat']) {
    const entry={...pilot,id:randomUUID(),name:'资金复验'+randomUUID().slice(0,8)}
    await call(desk+'/pilot',platform,entry)
    const [{community_id:group}]=await rows('SELECT community_id FROM community_openings WHERE id=?',[entry.id])
    const finance=(body,status)=>admin(body,status,entry.id)
    const member=(body,status=200)=>call('/office/communities/'+group+'/subscription',owner,body,status)
    const spec={tier:0,months:1,action:'buy'}
    const baseQuote=(await finance({...spec,command:'preview'})).preview
    await finance({...spec,command:'submit',channel:'manual',payer,reason,receipt:randomUUID(),received:baseQuote.total,
      id:baseQuote.id,fingerprint:baseQuote.fingerprint})
    const add=async(channel)=>{
      const params={...spec,action:'add',extra:3}
      const order=(await member({...params,command:'preview'})).preview
      await member({...params,command:'submit',id:order.id,fingerprint:order.fingerprint,channel})
      return order
    }
    const queue=async()=>(await call(desk+'?billing=pending&limit=100',platform)).items.some(o=>o.id===entry.id)
    if(way==='bank') {
      for(const viaOffice of [true,false]) {
        const c=await add('bank')
        await finance({command:'close',id:c.id})
        const register={command:'reconcile',payer,reason,id:c.id,receipt:randomUUID(),received:c.total}
        await finance(register,409)
        if(viaOffice) {
          const ticket={command:'proof',id:c.id,payer,proof}
          await member({...ticket,payer:'误填'})
          assert.ok(await queue())
          const payments=(await call(desk+'?billing=payment&limit=100',platform)).items
          assert.equal(payments.find(o=>o.id===entry.id).billingAction,'payment')
          assert.ok(!(await call(desk+'?billing=refund&limit=100',platform)).items.some(o=>o.id===entry.id))
          const returned=(await finance({command:'returnProof',reason,id:c.id})).orders.find(o=>o.quote.id===c.id)
          register.proofRevision=returned.proofRevision
          await member({...ticket,proofRevision:returned.proofRevision})
          assert.ok(await queue())
        } else register.proof=proof
        const closed=await finance(register)
        assert.equal(closed.orders.find(o=>o.quote.id===c.id).issue,'订单关闭后到账')
        assert.equal(closed.current.extra,0)
        const result=await finance({command:'returnPayment',id:c.id,reason})
        const line=result.reviews.flatMap(r=>r.lines).find(l=>l.order===c.id)
        assert.equal(line.amount,c.total)
        await finance({...refund,id:line.id,received:c.total,receipt:randomUUID(),paidAt:displayTime(Date.now()).slice(0,16)})
        assert.equal(await queue(),false)
      }
    }
    const order=await add(way)
    if(way==='bank') await member({command:'proof',id:order.id,payer,proof})
    if(way==='wechat') await member({command:'pay',id:order.id})
    const req={kind:'whole'},estimate=(await member({...req,command:'refundPreview'})).refund
    const review=(await member({...req,command:'request',fingerprint:estimate.fingerprint})).reviews.find(r=>r.state==='waiting')
    assert.equal((await finance({command:'approve',id:review.id,reason})).status,'保留期')
    const collect={command:'reconcile',id:order.id,receipt:randomUUID(),payer,reason,received:order.total}
    const arrive=()=>way==='wechat'?worker.query(order.id):finance(collect)
    await Promise.all([arrive(),arrive()])
    const held=await member(view)
    assert.equal(held.current.extra,0)
    assert.equal(held.status,'保留期')
    const item=held.orders.find(o=>o.quote.id===order.id)
    assert.equal(item.received,order.total)
    assert.equal(item.issue,'服务状态变化')
    assert.equal(item.service,'未生效')
    const reverse={command:'returnPayment',id:order.id,reason}
    await member(reverse,403)
    await finance(reverse)
    await finance(reverse,409)
    const lines=(await member(view)).reviews.flatMap(r=>r.lines).filter(l=>l.order===order.id)
    assert.equal(lines.length,1)
    assert.equal(lines[0].amount,order.total)
    assert.equal(lines[0].state,'due')
    if(way==='wechat') {
      const before=sent.length
      await assert.rejects(worker.process(lines[0].id),/simulated/)
      await rows('UPDATE plan_refunds SET poll=UTC_TIMESTAMP(3) WHERE id=?',[lines[0].id])
      await worker.process(lines[0].id)
      await worker.process(lines[0].id)
      assert.equal(sent.length,before+1)
    } else await finance({...refund,id:lines[0].id,received:order.total,receipt:randomUUID(),paidAt:displayTime(Date.now()).slice(0,16)})
    const final=await member(view)
    const reversal=final.reviews.find(r=>r.lines.some(l=>l.order===order.id))
    assert.equal(reversal.kind,'unapplied')
    assert.equal(reversal.returned,order.total)
    assert.equal(final.current.extra,0)
  }
  await change(initial.billing)
  console.log('6.4 regression passed: proof correction, closed bank receipts, stale requests, delayed payments after termination × 3')
  console.log('6.1–6.4 passed: bank, WeChat stub, concurrent replay, threshold, supplement, refusal, partial failure, timeout query, retention and archive restoration')
}
