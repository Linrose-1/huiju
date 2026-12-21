import assert from 'node:assert/strict'
import console from 'node:console'

// Only called from the guarded, temporary MySQL integration suite.
export async function checkDelegation(ctx) {
  const {call,rows,admin,platform,operator,desk,review,pilot} = ctx
  const basic = await admin('basic')
  const access = (user,role,access,expected='none',code=200,as=platform) =>
    call('/admin/accounts/'+user.id+'/opening-access',as,{role,access,expected},code,'PUT')
  await call(desk,basic,undefined,403)
  await access(basic,'basic','review','none',403)
  await access(basic,'basic','status','none',403,operator)
  await access(basic,'basic','status')
  const statuses = await call(desk,basic)
  assert.ok(statuses.items.length && statuses.items.every(item=>!item.applicant && !item.contact && !item.memberNumber && !item.reason && !item.communityId))
  await call(review,basic,{approve:true,version:1},403)
  await access(operator,'operator','review')
  assert.equal((await call('/admin/auth/session',operator)).account.openingAccess,'review')
  assert.ok((await call(desk,operator)).items[0].contact)
  await call(desk+'/pilot',operator,pilot,403)
  await call(desk+'/settings',operator,{enabled:true,version:1},403,'PUT')
  await call(review,operator,{approve:true,version:1},409)
  await access(operator,'operator','none','none',409)
  await access(operator,'operator','none','review')
  await call(desk,operator,undefined,403)
  await access(basic,'basic','none','status')
  await call(desk,basic,undefined,403)
  assert.equal((await rows("SELECT COUNT(*) n FROM community_events WHERE admin_id=? AND action='platform.opening'",[platform.id]))[0].n,4)
  console.log('2.1 passed: old rights, explicit grants, masked status, forbidden elevation, stale writes and revocation')
  const {a,b,owner,guest,current,guestDesk,applicant} = ctx
  const base = '/office/communities/', left = base+a, right = base+b
  const path = left+'/delegates', queue = '/admissions/'+a+'/queue'
  const {catalog} = await call(path,current)
  const preset = catalog.filter(r=>r.preset)
  assert.ok(preset.length===14 && !preset.some(r=>r.sensitive || r.group==='会费'))
  const initial = {action:'appoint',number:guest.number,role:'operator',permissions:preset.map(r=>r.key),confirmed:[],revision:''}
  const status = async (who=guestDesk,group=left)=>call(group+'/access',who)
  await call(path,guest,initial,403)
  await call(path,current,{...initial,number:owner.number},400)
  await call(path,current,{...initial,role:'chair'},400)
  await call(path,current,{...initial,permissions:['platform.all']},400)
  assert.equal((await call(left+'/candidate?number='+guest.number,owner)).number,guest.number)
  const pending = {...initial,permissions:['members.join','members.contact']}
  await call(path,current,pending,400)
  await call(path,current,{...pending,confirmed:['members.contact','fees.review']},400)
  await call(path,current,{...pending,confirmed:['members.contact']})
  await call(left+'/chairs',owner,{number:guest.number,action:'appoint'},409)
  assert.deepEqual((await status()).permissions,pending.permissions)
  await call(queue,guestDesk)
  await call(path,guestDesk,undefined,403)
  await call(left+'/policy',guestDesk,undefined,403)
  await call(right+'/access',guest,undefined,403)
  const second = {...initial,number:applicant.number,role:'assistant',permissions:['activity.stats']}
  await call(right+'/delegates',owner,second)
  await call(path,owner,second)
  await call(queue,applicant,undefined,403)
  const edit = {...pending,action:'edit',revision:(await status()).revision,permissions:['members.list']}
  const race = await Promise.all([owner,current].map(who=>call(path,who,edit,[200,409])))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  await call(queue,guestDesk,undefined,403)
  await call(queue,guest,undefined,403)
  const clear = {...edit,action:'clear',revision:(await status()).revision,permissions:[]}
  await call(path,owner,clear)
  assert.deepEqual((await status()).permissions,[])
  assert.equal((await call(base,guest)).items.find(row=>row.communityId===a).role,'operator')
  await call(path,owner,{...clear,action:'remove',revision:(await status()).revision})
  await call(left+'/access',guestDesk,undefined,403)
  await call(path,owner,edit,409)
  await call(path,owner,{...second,action:'remove',revision:(await status(applicant)).revision,permissions:[]})
  assert.deepEqual((await status(applicant,right)).permissions,['activity.stats'])
  const history = (await call(left+'/history',current)).items
  assert.ok(history.some(row=>row.before.includes('联系方式') && row.after.includes('会员名单')))
  assert.ok(history.some(row=>row.action==='清空权限' && row.after.includes('无权限')))
  await call(left+'/history',guest,undefined,403)
  console.log('2.2/2.3/2.5 passed: templates, sensitive changes, race, both sessions, scoped revocation, audit')
}
