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
}
