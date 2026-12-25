import assert from 'node:assert/strict'
import console from 'node:console'

// Called only by community-phase1-isolated-test after its database and host guards.
export async function checkTitles(ctx) {
  const {a,b,call,rows,owner,current,applicant,guest,guestDesk,other,publishedActivity,publishedPost}=ctx
  const base='/office/communities/',left=base+a,right=base+b
  const catalog=(group=left,as=current)=>call(group+'/titles',as)
  const roster=(group=left,as=current)=>call(group+'/title-members',as)
  const act=(action,target,group=left)=>call(group+'/act',current,{action,target:target.id})
  const edit=async(name,sort,group=left,id='',active=true,code=200,as=current)=>{
    const {settings:{version}}=await catalog(group)
    await call(group+'/titles',as,{id,name,sort,version,active},code)
    return (await catalog(group)).items.find(x=>x.name===name)?.id
  }
  const configure=async(change,group=left,code=200)=>call(group+'/title-settings',current,{...(await catalog(group)).settings,...change},code)
  const mine=(viewer=guest)=>call('/member-titles/mine',viewer)
  const card=(viewer)=>call('/member-titles/card/'+guest.id,viewer)
  const favorite=(communityId,viewer=guest,code=200)=>call('/member-titles/favorite',viewer,{communityId},code)
  const initial=await catalog()
  assert.deepEqual([initial.defaultName,initial.settings.automatic,initial.settings.scope,initial.settings.circle],['会员',true,'registered',true])
  const standard=initial.settings.defaultId
  assert.equal((await roster()).items.find(r=>r.memberId===applicant.id).titles[0].id,standard)
  assert.equal((await roster()).items.find(r=>r.memberId===guest.id).titles.length,0)
  const chair=await edit('会长',10),vice=await edit('副会长',20),secretary=await edit('秘书长',30)
  const partner=await edit('合伙人',5,right)
  await edit('副会长',2,left,'',true,409)
  await edit('小程序改名',10,left,vice,true,403,owner)
  await edit('秘书长',30,left,secretary,false)
  await edit('秘书长',30,left,secretary,true)
  assert.equal((await catalog()).items[0].id,chair)
  await configure({defaultId:partner},left,409)
  await configure({shortName:'乙社群',defaultId:partner},right)
  await call(left+'/title-members',guest,undefined,403)
  const delegates=await call(left+'/delegates',current)
  const delegate=delegates.items.find(r=>r.number===guest.number)
  await call(left+'/delegates',owner,{number:guest.number,role:delegate.role,revision:delegate.revision,action:'edit',
    permissions:[...delegate.permissions,'members.title'],confirmed:['members.title']})
  await edit('越权改名',10,left,vice,true,403,guestDesk)
  await call(right+'/titles',guest,undefined,403)
  const batch=async(keys,targets,group=left,as=current,code=200)=>{
    const page=await roster(group,as)
    const people=targets.map(who=>({memberId:who.id,revision:page.items.find(r=>r.memberId===who.id)?.revision||''}))
    return call(group+'/title-members',as,{version:page.version,targets:people,ids:keys},code)
  }
  // Both clients use the same members.title grant and optimistic versions.
  await batch([vice,secretary],[guest,applicant],left,guest)
  const assigned=await roster(left,guest)
  const targets=assigned.items.filter(r=>r.memberId===guest.id || r.memberId===applicant.id)
    .sort((a,b)=>a.memberId.localeCompare(b.memberId))
    .map(({memberId,revision,titles})=>{
      assert.deepEqual(titles.map(t=>t.id),[vice,secretary])
      assert.ok(revision)
      return {memberId,revision}
    })
  assert.equal(targets.length,2)
  const one=await call(left+'/title-members?memberId='+guest.id,guest)
  assert.deepEqual(one.items.map(r=>r.memberId),[guest.id])
  const staleBatch={version:assigned.version,targets:[targets[0],{...targets[1],revision:''}],ids:[chair]}
  await call(left+'/title-members',guest,staleBatch,409)
  assert.deepEqual(await roster(left,guest),assigned)
  await batch([],[guest],left,guest)
  await batch([standard],[applicant],left,guest)
  await batch([partner],[guest],left,current,409)
  await batch([vice,vice],[guest],left,current,400)
  await batch([chair],[guest,other],left,current,409)
  assert.equal((await roster()).items.find(r=>r.memberId===guest.id).titles.length,0)
  await batch([chair],[guest,applicant])
  await call(left+'/delegates',guest,undefined,403)
  await call(left+'/policy',guest,undefined,403)
  const old=await roster()
  const change={targets:old.items.filter(r=>r.memberId===guest.id).map(({memberId,revision})=>({memberId,revision})),version:old.version,ids:[vice,secretary]}
  const race=await Promise.all([guest,current].map(actor=>call(left+'/title-members',actor,change,[200,409])))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  await edit('副会长',20,left,vice,false,409)
  await edit('秘书长',1,left,secretary)
  assert.deepEqual((await mine()).items[0].names,['副会长','秘书长'])
  assert.equal((await mine()).items[0].label,pilotName(await call(base,current),a))
  await configure({shortName:'甲商会',defaultId:chair})
  assert.deepEqual((await mine()).items[0].names,['副会长','秘书长'])
  await edit('常务副会长',20,left,vice)
  await batch([vice,secretary],[guest],left,guest)
  assert.equal((await card(other)).items.length,0)
  assert.deepEqual((await card(applicant)).items[0].names,['常务副会长','秘书长'])
  // Test fixtures join in opposite order. The subject's first confirmed time determines precedence.
  await rows("INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,join_confirmed_at) VALUES (?,?,500,'B500',NOW(),NOW())",[b,guest.id])
  await act('register',guest,right)
  await act('register',applicant,right)
  await favorite(b,other,403)
  await rows('UPDATE members SET inviter_member_id=? WHERE id=?',[guest.id,applicant.id])
  const all=await mine()
  assert.equal(all.items.length,2)
  assert.equal(all.items[1].names[0],'合伙人')
  const activity='/activities/'+publishedActivity,post='/circle/posts/'+publishedPost
  const titles=async(as=applicant)=>[ (await call(activity,as)).organizer.identityLabel,
    (await call(activity+'/registrations',as)).items[0].identityLabel ]
  const first='甲商会·常务副会长',second='乙社群·合伙人'
  const spaces=await call('/office/spaces',guest)
  assert.deepEqual(spaces.items.find(item=>item.id===a).titles,[first,'甲商会·秘书长'])
  assert.deepEqual(spaces.items.find(item=>item.id===b).titles,[second])
  assert.deepEqual((await call('/office/spaces/'+a,guest)).titles,[first,'甲商会·秘书长'])
  const chain=async()=> (await call('/members/'+guest.id+'/connection-path',applicant)).target.identityLabel
  const author=async(as=applicant)=>(await call(post,as)).author.identityLabel
  assert.deepEqual(await titles(),[first,'甲商会·会长'])
  const hidden=await call(left+'/work',current,{section:'members.list'})
  assert.ok(!JSON.stringify(hidden).includes('甲商会'),'unregistered owner cannot bypass registered-only visibility')
  const work=await call(left+'/work',guestDesk,{section:'members.list'})
  assert.ok(work.items.some(row=>row.cells.includes(first+'、甲商会·秘书长')))
  assert.equal(await chain(),first)
  assert.equal(await author(),first)
  await favorite(b)
  assert.equal(await chain(),second)
  assert.equal(await author(),second)
  assert.deepEqual(await titles(),[first,'甲商会·会长'])
  // Use an existing-comment fixture. Posting requires external WeChat moderation.
  await rows("INSERT INTO circle_comments(id,post_id,author_member_id,request_id,body) VALUES(UUID(),?,?,UUID(),'身份测试')",[publishedPost,guest.id])
  const comment=async()=> (await call(post+'/comments',applicant)).items[0].author.identityLabel
  assert.equal(await comment(),second)
  await configure({circle:false},right)
  assert.equal(await author(),first)
  assert.equal(await comment(),first)
  assert.equal(await chain(),second)
  await configure({circle:false,scope:'private'})
  assert.equal(await comment(),undefined)
  assert.equal((await card(applicant)).items.length,2,'active administrator sees private identities')
  const admin=(await call(left+'/delegates',current)).items.find(r=>r.number===applicant.number)
  await call(left+'/delegates',current,{number:applicant.number,role:admin.role,revision:admin.revision,action:'clear',permissions:[],confirmed:[]})
  assert.equal((await card(applicant)).items.length,1,'empty grant is not active')
  assert.equal((await card(owner)).items[0].label,'甲商会')
  assert.equal((await card(other)).items.length,0)
  await configure({circle:true,scope:'platform'})
  assert.equal((await card(other)).items[0].label,'甲商会')
  await favorite('')
  assert.equal(await chain(),first)
  await configure({scope:'public'})
  const policy=await call(left+'/policy',owner)
  await call(left+'/policy',owner,{...policy,confirmed:true,mode:'open'})
  await rows("UPDATE activities SET visibility='platform' WHERE id=?",[publishedActivity])
  await rows("UPDATE circle_posts SET visibility='platform' WHERE id=?",[publishedPost])
  assert.equal((await call(activity)).organizer.identityLabel,first)
  assert.equal(await author(null),undefined)
  await favorite(a)
  assert.equal(await author(null),first)
  await configure({scope:'platform'})
  assert.equal((await call(activity)).organizer.identityLabel,undefined)
  assert.equal(await author(null),undefined)
  await act('revoke',guest)
  assert.equal((await mine()).items.length,1)
  await act('register',guest)
  assert.deepEqual((await mine()).items[0].names,['会长'])
  assert.ok(!(await mine()).items.some(r=>r.preferred))
  await configure({automatic:false,defaultId:''})
  await act('revoke',guest)
  await act('register',guest)
  assert.deepEqual((await mine()).items[0].names,[])
  await batch([vice,secretary],[guest])
  const history=(await call(left+'/title-history',current)).items
  assert.ok(history.some(row=>row.action==='撤销在册' && row.before==='常务副会长、秘书长'))
  await call(left+'/title-history',guestDesk,undefined,403)
  const grant=(await call(left+'/delegates',current)).items.find(r=>r.number===guest.number)
  await call(left+'/delegates',current,{number:guest.number,role:grant.role,revision:grant.revision,action:'clear',permissions:[],confirmed:[]})
  await call(left+'/title-members',guest,undefined,403)
  await call(left+'/title-members',guestDesk,change,403)
  assert.deepEqual((await mine()).items[0].names,['常务副会长','秘书长'])
  assert.equal((await rows('SELECT COUNT(*) n FROM community_members WHERE member_id=? AND is_registered=1',[guest.id]))[0].n,2)
  // The earlier miniapp roster also changes registration. It cannot grant office title editing rights.
  const legacy='/communities/'+a+'/members'
  const [before]=await rows('SELECT is_admin FROM community_members WHERE community_id=? AND member_id=?',[a,guest.id])
  await rows('UPDATE community_members SET is_admin=1 WHERE community_id=? AND member_id=?',[a,guest.id])
  try {
    const list=await call(legacy,guest)
    assert.deepEqual(list.items.find(r=>r.memberId===guest.id).identityLabels,[first,'甲商会·秘书长'])
    await call(left+'/title-members',guest,undefined,403)
    await configure({automatic:true,defaultId:standard})
    const recognize=isRegistered=>call(legacy+'/'+applicant.id,guest,{isRegistered},200,'PUT')
    assert.equal((await recognize(false)).identityLabels,undefined)
    assert.deepEqual((await recognize(true)).identityLabels,['甲商会·会员'])
    assert.deepEqual((await mine(applicant)).items.find(r=>r.communityId===b).names,['合伙人'])
  } finally {
    await rows('UPDATE community_members SET is_admin=? WHERE community_id=? AND member_id=?',[before.is_admin,a,guest.id])
  }
  console.log('3.1–3.4 passed: catalog and batch, CAS, four scopes, seven surfaces, favorite, circle, history, re-enrollment and permissions')
}
function pilotName(page,id) { return page.items.find(row=>row.communityId===id).name }
