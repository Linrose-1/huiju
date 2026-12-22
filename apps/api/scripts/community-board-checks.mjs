import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import console from 'node:console'
import ExcelJS from 'exceljs'
import { BoardRollup } from '../dist/communities/board-daily.js'
import { dbTime,day,midnight,ranges } from '../dist/communities/board-period.js'

// Disposable self-use fixtures only. Called after the host, database, user and server checks in the parent.
export async function checkBoards({insertMember,a,b,call,rows,owner,current,applicant,guest,guestDesk,publishedActivity:activity,app}) {
  const base='/office/communities/'+a
  const query=(area,change={},actor=current,code=200,group=a)=>call('/office/communities/'+group+'/board',actor,
    {board:'chair',area,period:'week',...change},code)
  const metric=(page,name)=>page.metrics.find(m=>m.label===name)?.value
  const today=midnight(Date.now()),previous=ranges('last',today).current
  await rows('UPDATE community_offices SET created_at=? WHERE community_id=?',[dbTime(today-410*day),a])
  await rows("UPDATE community_membership_applications SET created_at=? WHERE community_id=? AND mode='paid'",[dbTime(previous.start+day),a])
  await rows("UPDATE activities SET active_registration_count=1,published_at=utc_timestamp(3),starts_at=utc_timestamp(3)+interval 6 hour,ends_at=utc_timestamp(3)+interval 7 hour WHERE id=?",[activity])
  const regPath='/activities/'+activity+'/registrations'
  const [{id}]=await rows('SELECT id FROM registrations WHERE activity_id=?',[activity])
  const [question]=await rows('SELECT id FROM registration_questions WHERE activity_id=?',[activity])
  const attendance=()=>call(regPath+'/'+id+'/attendance',guest,{})
  await attendance()
  const before=(await query('activity')).current
  assert.equal(before.find(r=>r.label==='已到场人次').value,'1')
  await call(regPath+'/me/cancel',applicant,{})
  const prefill=await call(regPath+'/prefill',applicant)
  assert.ok(Array.isArray(prefill.answers))
  await call(regPath,applicant,{contactPhone:'19999991234',answers:[{questionId:question.id,value:'重新填写'}]})
  const [reg]=await rows('SELECT attended,attended_at FROM registrations WHERE id=?',[id])
  assert.equal(reg.attended,0)
  assert.equal(reg.attended_at,null)
  assert.equal((await rows('SELECT count(*) n FROM attendance_history WHERE registration_id=?',[id]))[0].n,1)
  const work=(input,actor=current,code=200)=>call(base+'/work',actor,{section:'registrations',activity,status:'all',...input},code)
  const visible=await work({})
  assert.equal(visible.columns[3],'主要身份')
  const exportable=visible.columns.filter((_,i)=>i!==3)
  const file=await work({format:'excel',download:true,expected:exportable,fields:[1,2,4]})
  const book=new ExcelJS.Workbook()
  await book.xlsx.load(Buffer.from(file.file,'base64'))
  const sheet=book.worksheets[0]
  assert.deepEqual(sheet.getRow(1).values.slice(1),['名称','到场','备注'])
  assert.deepEqual(sheet.getRow(2).values.slice(1),['试点会员3','未到场','重新填写'])
  const image=await work({format:'image',download:true,fields:[1,2,4]})
  assert.deepEqual(image.items[0].cells,sheet.getRow(2).values.slice(1))
  await work({format:'image',download:true},owner,403)
  await work({format:'image',download:true,fields:[99]},current,400)
  await attendance()
  assert.equal((await work({})).items[0].cells[2],'已到场')
  await rows("UPDATE activities SET lifecycle='cancelled',cancelled_at=utc_timestamp(3),cancellation_reason='演练',cancellation_registration_count=1 WHERE id=?",[activity])
  assert.equal((await work({})).items[0].cells[2],'未到场')
  assert.equal(metric(await query('activity'),'到场人次'),'0')
  await rows("UPDATE activities SET lifecycle='published',cancelled_at=NULL,cancellation_reason=NULL,cancellation_registration_count=NULL WHERE id=?",[activity])
  const newMember=async seq=>{
    const person=randomUUID(),num=person.replaceAll('-','').slice(0,18)
    await insertMember("INSERT INTO members(id,member_number,invite_code,display_name,inviter_member_id) VALUES (?,?,?,?,?)",person,num,'演示'+seq,owner.id)
    return person
  }
  const people=[]
  for(let i=0;i<20;i++) people.push(await newMember(i))
  for(const [total,present] of [[10,5],[20,16]]) {
    const aid=randomUUID()
    await rows("INSERT INTO activities(id,community_id,organizer_member_id,title,description,location,consultation_contact,starts_at,ends_at,fee_type,lifecycle,published_at,active_registration_count) VALUES (?,?,?,'已结束场次','演示','演示','演示',utc_timestamp(3)-interval 4 hour,utc_timestamp(3)-interval 3 hour,'free','published',utc_timestamp(3)-interval 1 day,?)",[aid,a,guest.id,total])
    for(let i=0;i<total;i++) {
      await rows("INSERT INTO registrations(id,activity_id,member_id,contact_phone,first_registered_at,current_registered_at,attended,attended_at,attendance_marked_by_member_id) VALUES (?,?,?,'19999991234',utc_timestamp(3)-interval 5 hour,utc_timestamp(3)-interval 5 hour,?,?,?)",
        [randomUUID(),aid,people[i],i<present,i<present?dbTime(Date.now()-4*3600000):null,i<present?guest.id:null])
    }
  }
  const act=await query('activity')
  for(const [name,value] of [['综合到场率','70%'],['结束场次有效报名','30'],['结束场次到场人次','21'],['重新报名次数','1'],['取消报名次数','1'],['浏览后报名率','—']]) assert.equal(metric(act,name),value,name)
  assert.equal((await query('activity',{mode:'rows',detail:'signed',limit:5})).hasMore,true)
  assert.equal((await query('activity',{mode:'rows',detail:'signed',limit:5,offset:20})).rows.length,1)
  assert.equal((await query('activity',{mode:'rows',detail:'frequency'})).rows.length,17)
  // Two new referrals, one returning member and one conversion from an older cohort.
  await rows('UPDATE community_offices SET created_at=? WHERE community_id=?',[dbTime(today-410*day),b])
  for(const [i,person] of people.slice(0,3).entries()) {
    const joined=dbTime(previous.start+(i===2?-5:1)*day)
    await rows('INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,join_confirmed_at) VALUES (?,?,?,?,?,?)',[b,person,800+i,'B'+i,joined,joined])
    await rows('INSERT INTO group_join_sources(community_id,member_id,inviter_id,first_joined_at) VALUES (?,?,?,?)',[b,person,owner.id,joined])
  }
  for(const [action,actor,data,d] of [['group.leave',people[1],{},2],['group.join',people[1],{first:false},3],
    ['title.enroll',owner.id,{targetId:people[0]},4],['title.enroll',owner.id,{targetId:people[2]},5]]) {
    await rows('INSERT INTO community_events(id,community_id,member_id,action,details,created_at) VALUES (?,?,?,?,?,?)',
      [randomUUID(),b,actor,action,JSON.stringify(data),dbTime(previous.start+d*day)])
  }
  const historic=await query('growth',{period:'last'},current,200,b)
  for(const [name,value] of [['首次加入','2'],['退出人数','1'],['净增成员','2'],['直接邀请加入','2'],['受邀首次在册','2'],['邀请转在册率','50%']])
    assert.equal(metric(historic,name),value,name)
  const old=dbTime(today-40*day)
  for(let i=1;i<=2;i++) {
    const person=await newMember('长期'+i)
    await rows("INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,join_confirmed_at) VALUES (?,?,?,?,?,?)",[a,person,700+i,'OLD'+i,old,old])
    if(i===1) {
      const visitor=randomUUID()
      await rows('INSERT INTO reading_visitors(visitor_hash,member_id) VALUES (?,?)',[visitor,person])
      for(const days of [1,2]) await rows('INSERT INTO reading_events(id,visitor_hash,activity_id,recorded_at) VALUES (?,?,?,?)',[randomUUID(),visitor,activity,dbTime(today-days*day)])
    }
  }
  assert.equal(metric(await query('activity'),'浏览后报名率'),'0%')
  const engaged=await query('active')
  assert.equal(metric(engaged,'满 30 天未参与'),'2')
  assert.equal(metric(engaged,'完全沉默'),'1')
  assert.equal(metric(engaged,'浏览活跃'),'1')
  assert.equal((await query('active',{mode:'rows',detail:'inactive'})).rows.length,2)
  const pending=await newMember('入会')
  await rows("UPDATE members SET avatar_url='/demo.png',avatar_set_by_user=1,name_set_by_user=1,bound_phone='19900088888' WHERE id=?",[pending])
  await rows("INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,join_confirmed_at) VALUES (?,?,703,'DEMO703',utc_timestamp(3),utc_timestamp(3))",[a,pending])
  await rows("INSERT INTO community_membership_applications(id,community_id,member_id,amount_cents,mode) VALUES (?,?,?,0,'free')",[randomUUID(),a,pending])
  const overview=await query('overview')
  const mobile=await query('overview',{},owner)
  assert.deepEqual(overview.metrics,mobile.metrics)
  assert.equal(overview.tasks.find(t=>t.key==='members.free').count,1)
  const inbox=await call(base+'/work',current,{section:'members.free'})
  const [expected]=await rows("SELECT date_format(created_at+interval 8 hour,'%Y-%m-%d %H:%i:%s') stamp FROM community_membership_applications WHERE member_id=? AND community_id=?",[pending,a])
  assert.equal(inbox.items[0].cells[2],expected.stamp)
  assert.ok(overview.tasks.some(t=>t.key==='activity.list' && t.count===1))
  assert.equal((await query('overview',{},current,200,b)).metrics.find(r=>r.label==='成功报名人数').value,'0')
  for(const area of ['growth','active','rank','fees','activity','circle','service']){
    const page=await query(area)
    for(const d of page.details) await query(area,{mode:'rows',detail:d.key,asOf:page.asOf})
  }
  const last=await query('fees',{period:'last'}),fees=await query('fees',{period:'month'})
  assert.deepEqual([metric(last,'应收（元）'),metric(last,'已核对实收（元）'),metric(fees,'应收（元）'),metric(fees,'已核对实收（元）')],['98.00','0.00','0.00','98.00'])
  assert.equal((await query('fees',{mode:'image',detail:'received',fields:[2]})).rows[0].cells[0],'98.00')
  await query('growth',{period:'custom',from:'2026-02-30',to:'2026-04-01'},owner,400)
  await query('overview',{board:'ops'},guestDesk,403)
  const grant=async permissions=>{
    const entry=(await call(base+'/delegates',current)).items.find(r=>r.number===guest.number)
    await call(base+'/delegates',current,{number:guest.number,role:entry.role,revision:entry.revision,action:permissions.length?'edit':'clear',permissions,confirmed:[]})
  }
  await grant(['board.entry','board.summary','board.tasks','members.stats','activity.stats'])
  const ops={board:'ops'}
  const limited=await query('overview',ops,guestDesk)
  assert.equal(limited.tasks.length,0)
  assert.deepEqual(limited.metrics,(await query('overview',ops,guest)).metrics)
  assert.ok(!JSON.stringify(limited).includes('实收'))
  assert.deepEqual((await query('growth',ops,guest)).details,[])
  await query('overview',{},guestDesk,403)
  await query('overview',ops,guestDesk,403,b)
  await query('service',ops,guestDesk,403)
  await query('fees',ops,guestDesk,403)
  await query('growth',{...ops,mode:'rows',detail:'added'},guestDesk,403)
  await query('activity',{...ops,mode:'excel',detail:'signed'},guestDesk,403)
  await grant(['board.entry','board.summary','board.tasks','members.list','members.stats','members.free','fees.follow'])
  assert.equal((await query('fees',ops,guest)).metrics.length,0)
  await query('growth',{...ops,mode:'rows',detail:'added'},guestDesk)
  await query('growth',{...ops,mode:'excel',detail:'added'},guestDesk,403)
  await grant([])
  await query('overview',ops,guest,403)
  await query('growth',{...ops,mode:'rows',detail:'added'},guestDesk,403)
  const rollup=app.get(BoardRollup)
  await rollup.summarize(Date.now())
  await rollup.summarize(Date.now())
  assert.equal((await rows('SELECT count(*) n FROM office_board_days WHERE community_id=?',[a]))[0].n,1)
  assert.deepEqual((await query('activity')).charts,act.charts)
  console.log('4.1–4.6 passed: dual sessions, visibility, withdrawal, actions, attendance history, 21/30, fees, daily rollups, details and worksheet')
}
