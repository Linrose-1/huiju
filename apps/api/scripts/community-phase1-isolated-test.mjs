import 'reflect-metadata'
import { checkSettlement,channel } from './community-settlement-checks.mjs'
import { WechatPay } from '../dist/communities/wechat-pay.js'
import { checkSubscriptions } from './community-subscription-checks.mjs'
import { drizzle } from 'drizzle-orm/mysql2'
import { allocateInviteCode } from '../dist/flow/invite-code.js'
import { checkBoards } from './community-board-checks.mjs'
import { checkTitles } from './community-title-checks.mjs'
import { checkDelegation } from './community-delegation-checks.mjs'
import assert from 'node:assert/strict'
import console from 'node:console'
import { randomBytes, randomUUID } from 'node:crypto'
import process from 'node:process'
import { Test } from '@nestjs/testing'
import { createConnection } from 'mysql2/promise'
import { WechatAdapter } from '../dist/flow/wechat.js'
import { AppModule } from '../dist/app.module.js'
import { tokenHash } from '../dist/flow/identity.js'
import { hashPassword } from '../dist/admin/security.js'

// Run exclusively on a new, disposable MySQL container. Concurrency checks use independent commits.
let target
try { target = new globalThis.URL(process.env.TEST_DATABASE_URL) } catch { throw new Error('请配置隔离测试库') }
if (!process.argv.includes('--self-use-test') || target.protocol !== 'mysql:' || target.username !== 'selftest' ||
  target.host !== '127.0.0.1:3328' || target.pathname !== '/yjd_self_11_test' || target.search || target.hash) {
  throw new Error('仅支持自用版专用隔离库')
}
process.env.DATABASE_URL = target.href
process.env.ADMIN_ORIGIN = 'http://127.0.0.1:5328'
process.env.ADMIN_ALLOW_LOCAL_HTTP = 'true'
const db = await createConnection({ uri: target.href, timezone: 'Z' })
const rows = async (query, values = []) => (await db.execute(query, values))[0]
const suffix = randomBytes(6).toString('hex')
let app
try {
  const [info] = await rows('SELECT DATABASE() db, @@port port, VERSION() version')
  assert.equal(info.db, 'yjd_self_11_test')
  assert.equal(info.port, 3306)
  assert.match(info.version, /^8\.4\./)
  await rows('SELECT owner_id FROM community_offices LIMIT 0')
  const [root] = await rows("SELECT id FROM members WHERE kind='platform_root'")
  let scene
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(WechatPay).useValue(channel).overrideProvider(WechatAdapter)
    .useValue({ communityCode: async value => { scene = value; return { base64: 'cXItZml4dHVyZQ==', mimeType: 'image/png' } } }).compile()
  app = module.createNestApplication({ logger: false })
  app.setGlobalPrefix('api/v1')
  await app.listen(0, '127.0.0.1')
  const base = await app.getUrl() + '/api/v1'
  async function call(path, actor, body, expected = 200, method = body ? 'POST' : 'GET') {
    const res = await globalThis.fetch(base + path, {
      method, headers: { 'content-type': 'application/json', origin: process.env.ADMIN_ORIGIN, ...actor?.headers },
      body: JSON.stringify(body),
    })
    const result = await res.json()
    if (Array.isArray(expected)) {
      assert.ok(expected.includes(res.status),path + ' ' + res.status)
      return { status: res.status }
    }
    assert.equal(res.status, expected, path + ' ' + res.status + ' ' + (result.message ?? ''))
    if (path === '/admin/auth/login') result.cookie = res.headers.get('set-cookie').split(';')[0]
    return result
  }
  const fixtures = drizzle(db)
  async function insertMember(query, id, number, ...fields) {
    await fixtures.transaction(async tx => {
      await rows('SELECT id FROM members WHERE id=? FOR UPDATE', [root.id])
      await rows(query, [id, number, await allocateInviteCode(tx), ...fields])
    })
  }
  async function member(seq) {
    const id = randomUUID(), number = 'U' + suffix + seq, token = randomBytes(32).toString('base64url')
    await insertMember("INSERT INTO members(id,member_number,invite_code,inviter_member_id,display_name,avatar_url,avatar_set_by_user,name_set_by_user,bound_phone) VALUES (?,?,?,?,?,'/demo.png',1,1,?)",
      id, number, root.id, '试点会员' + seq, '1990000000' + seq)
    await rows('INSERT INTO member_sessions(id,member_id,token_hash,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE))', [randomUUID(), id, tokenHash(token)])
    return { id, number, headers: { authorization: 'Bearer ' + token } }
  }
  async function admin(role) {
    const id = randomUUID(), username = role + suffix, password = randomBytes(24).toString('hex')
    await rows("INSERT INTO admin_accounts(id,display_name) VALUES (?,'试点管理员')", [id])
    await rows('INSERT INTO admin_credentials(admin_account_id,username,role,password_hash,must_change_password) VALUES (?,?,?,?,false)', [id, username, role, await hashPassword(password)])
    const { cookie, csrfToken } = await call('/admin/auth/login', null, { username, password })
    return { id, username, password, headers: { cookie, 'x-csrf-token': csrfToken } }
  }
  const owner = await member(1), guest = await member(2)
  const platform = await admin('super_admin'), operator = await admin('operator')
  const mine = '/community-openings', desk = '/admin/community-openings'
  const config = await call(desk, platform)
  const toggle = (enabled, version) => call(desk + '/settings', platform, { enabled, version }, 200, 'PUT')
  await call(desk, operator, undefined, 403)
  await call(mine, null, undefined, 401)
  const form = { name: '试点甲' + suffix, id: randomUUID(), contact: '19900000001', version: 0 }
  const closed = config.enabled ? await toggle(false, config.version) : config
  await call(mine, owner, form, 403)
  await call(desk + '/settings', { headers: { cookie: platform.headers.cookie } }, { enabled: true, version: closed.version }, 403, 'PUT')
  const pilot = { ...form, prefix: 'SD', memberNumber: owner.number }
  await call(desk + '/pilot', operator, pilot, 403)
  await Promise.all([call(desk + '/pilot', platform, pilot), call(desk + '/pilot', platform, pilot)])
  await call(desk + '/pilot', platform, { ...pilot, id: randomUUID() }, 409)
  const a = (await call(mine, owner)).items[0].communityId
  const [initialOffice] = await rows('SELECT owner_id, operating_mode FROM community_offices JOIN communities ON id=community_id WHERE community_id=?', [a])
  assert.deepEqual(initialOffice, { owner_id: owner.id, operating_mode: 'private' })
  assert.equal((await rows('SELECT * FROM community_chairs WHERE community_id=?', [a])).length, 1)
  assert.equal((await rows('SELECT * FROM community_members WHERE community_id=?', [a])).length, 0)
  const byName = desk+'?channel=pilot&q='+encodeURIComponent(pilot.name)
  const pilotList = await call(byName,platform)
  assert.deepEqual(pilotList.items.map(item=>item.id),[pilot.id])
  assert.equal(pilotList.items[0].subscriptionStatus,'免费试点')
  assert.equal((await call(desk+'?channel=self&q='+encodeURIComponent(pilot.name),platform)).items.length,0)
  assert.equal((await call(desk+'?q=%25',platform)).items.length,0)
  await call(desk+'?billing=payment',operator,undefined,403)
  await call(desk+'?billing=refund',operator,undefined,403)
  await call(desk+'?channel=all',platform,undefined,400)
  const enabled = await toggle(true, closed.version)
  const apply = { ...form, id: randomUUID(), name: '自主开户' + suffix }
  await Promise.all([call(mine, guest, apply), call(mine, guest, apply)])
  assert.equal((await call(mine, guest)).items.length, 1)
  assert.equal((await call(mine, owner)).items.length, 1)
  const review = desk + '/' + apply.id + '/review'
  await call(review, operator, { approve: true, version: 1 }, 403)
  await call(review, platform, { approve: false, version: 1 }, 400)
  await call(review, platform, { approve: false, version: 1, reason: '需补全名称' })
  assert.equal((await call(mine, guest)).items[0].reason, '需补全名称')
  const revised = { ...apply, version: 2, name: '已补全' + suffix }
  await call(mine, owner, revised, 409)
  await call(mine, guest, revised)
  await toggle(false, enabled.version)
  await call(mine, guest, { ...apply, id: randomUUID() }, 403)
  await call(review, platform, { approve: true, version: 1 }, 409)
  await call(review, platform, { approve: true, version: 3 })
  const pending = (await call(mine, guest)).items[0]
  assert.equal(pending.state, 'awaiting_payment')
  assert.equal(pending.communityId, null)
  assert.equal((await rows('SELECT * FROM communities WHERE name=?', [revised.name])).length, 0)
  console.log('1.2 passed: roles, CSRF, concurrent retries, applicant isolation, resubmission, closed gate, no unpaid activation')
  const office = '/office/communities', login = '/office/login', binding = '/admin/office-binding'
  const auth = token => ({ headers: { authorization: 'Bearer ' + token } })
  const second = { ...pilot, id: randomUUID(), name: '试点乙' + suffix }
  await call(desk + '/pilot', platform, second)
  const both = await call(office, owner)
  const b = both.items.find(item => item.communityId !== a).communityId
  assert.equal(both.items.length, 2)
  assert.equal((await call(office, guest)).items.length, 0)
  assert.equal((await call(office + '?limit=1', owner)).hasMore, true)
  const password = 'Test1' + randomBytes(18).toString('hex')
  await call('/office/password', owner, { password })
  await call(login, null, { method: 'personal', username: owner.number, password: 'wrong' }, 401)
  const desktop = auth((await call(login, null, { method: 'personal', username: owner.number, password })).token)
  assert.deepEqual(await call(office, desktop), both)
  await call(desk, desktop, undefined, 401)
  await call('/office/password', desktop, { password }, 401)
  const qr = await call('/office/code', null, {})
  assert.equal((await call('/office/poll', null, { secret: qr.secret })).status, 'waiting')
  assert.equal((await call('/office/preview', owner, { scene })).binding, false)
  await call('/office/confirm', owner, { scene, accept: true })
  await call('/office/confirm', guest, { scene, accept: true }, 409)
  const fromQr = auth((await call('/office/poll', null, { secret: qr.secret })).token)
  assert.deepEqual(await call(office, fromQr), both)
  await call('/office/poll', null, { secret: qr.secret }, 409)
  const expired = await call('/office/code', null, {})
  await rows('UPDATE office_login_tickets SET expires_at=UTC_TIMESTAMP() WHERE polling_hash=SHA2(?,256)', [expired.secret])
  await call('/office/confirm', owner, { scene, accept: true }, 409)
  await call('/office/preview', owner, { scene }, 409)
  await call('/office/poll', null, { secret: expired.secret }, 409)
  for (const confirmed of [false, true]) {
    const edge = await call('/office/code', null, {})
    if (confirmed) await call('/office/confirm', owner, { scene, accept: true })
    await rows('UPDATE office_login_tickets SET expires_at=UTC_TIMESTAMP(3) WHERE polling_hash=SHA2(?,256)', [edge.secret])
    if (!confirmed) await Promise.all(Array.from({length: 4}, () => call('/office/confirm', owner, { scene, accept: true }, 409)))
    await call('/office/poll', null, { secret: edge.secret }, 409)
  }
  const link = await call(binding + '/code', platform, {})
  const poll = { secret: link.secret }
  const bindingPreview = await call('/office/preview', owner, { scene })
  assert.equal(bindingPreview.binding, true)
  assert.ok(!bindingPreview.account.includes(platform.username))
  await call('/office/confirm', owner, { scene, accept: true })
  await call(binding + '/poll', operator, poll, 409)
  assert.equal((await call(binding + '/poll', platform, poll)).status, 'confirm')
  await call(binding + '/poll', platform, { ...poll, accept: true })
  const linked = auth((await call(login, null, { method: 'linked', username: platform.username, password: platform.password })).token)
  assert.deepEqual(await call(office, linked), both)
  await call(desk, linked, undefined, 401)
  const conflict = await call(binding + '/code', operator, {})
  await call('/office/confirm', owner, { scene, accept: true })
  await call(binding + '/poll', operator, { secret: conflict.secret, accept: true }, 409)
  assert.equal((await rows('SELECT admin_id FROM office_bindings WHERE member_id=?', [owner.id]))[0].admin_id, platform.id)
  await call('/office/logout', fromQr, {})
  await call(office, fromQr, undefined, 401)
  assert.deepEqual(await call(office, owner), both)
  await call('/office/password', owner, { password: password + 'a' })
  await call(office, desktop, undefined, 401)
  assert.ok(b)
  console.log('1.3 passed: independent sessions, fresh rights, passwords, QR confirmation, expiry, replay, account conflict and separation')
  const chair = office + '/' + a + '/chairs', inbox = '/office/handovers', reply = office + '/' + a + '/handovers'
  const assist = '/admin/handovers'
  const appoint = { action: 'appoint', number: guest.number }
  const remove = { action: 'remove', number: guest.number }
  const transfer = { action: 'transfer', number: guest.number, password: password + 'a' }
  const latest = async actor => (await call(inbox, actor)).items[0]
  const getOwner = async () => (await rows('SELECT owner_id FROM community_offices WHERE community_id=?', [a]))[0].owner_id
  const current = auth((await call(login, null, { method: 'personal', username: owner.number, password: password + 'a' })).token)
  await call(chair, guest, undefined, 403)
  await call(chair, current, appoint, 400)
  await rows("INSERT INTO community_members(community_id,member_id,sequence_no,user_number,join_confirmed_at,joined_at) VALUES (?,?,1,'SD1',NOW(),NOW())",[a, guest.id])
  await rows("UPDATE communities SET last_sequence=1 WHERE id=?",[a])
  await call(chair, owner, transfer, 403)
  await call(chair, current, appoint)
  await call(chair, guest, remove, 403)
  await call(office + '/' + b + '/chairs', guest, undefined, 403)
  await call(chair, owner, { ...transfer, password: 'invalid' }, 403)
  await call(chair, current, transfer)
  const first = await latest(guest)
  assert.equal(first.state,'invited')
  assert.equal(await getOwner(),owner.id)
  await call(reply, owner, { action: 'accept', id:first.id },403)
  await call(reply, owner, { action: 'withdraw', id:first.id })
  await call(reply, guest, { action: 'accept', id:first.id },409)
  await call(chair, owner, transfer)
  const late = await latest(guest)
  await rows('UPDATE office_handovers SET expires_at=UTC_TIMESTAMP() WHERE id=?',[late.id])
  await call(reply, guest, { action: 'accept', id:late.id },409)
  assert.equal((await latest(owner)).state,'expired')
  await call(chair, owner, transfer)
  const id = (await latest(guest)).id
  const race = await Promise.all([call(reply, guest, { action:'accept', id }, [200,409]),call(reply, current, { action:'withdraw', id }, [200,409])])
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  if (race[1].status === 200) {
    await call(chair, owner, transfer)
    await call(reply, guest, { action:'accept', id:(await latest(guest)).id })
  }
  assert.equal(await getOwner(), guest.id)
  assert.equal((await call(byName,platform)).items[0].memberNumber,guest.number)
  assert.equal((await call(mine,owner)).items.find(item=>item.id===pilot.id).memberNumber,owner.number)
  assert.equal((await call(chair,current)).items.length,2)
  await call(chair, current, remove, 403)
  assert.equal((await call(office,current)).items.find(i=>i.communityId === b).owner,true)
  await call('/office/password',guest,{ password })
  await call(chair,guest,{action:'transfer',number:owner.number,password})
  const superseded = await latest(owner)
  const manual = { communityId:a, number:owner.number, evidence:'授权代表证明编号及失联原因备查', authorizedApplicant:true }
  await call(assist,operator,manual,403)
  await call(assist,platform,{...manual, authorizedApplicant:false},400)
  await call(assist,platform,manual)
  const request = await latest(owner)
  assert.ok(request.manual && !request.evidence)
  const decision = { communityId:a, id:request.id, approve:true, verified:true, contact:'已尝试联系原负责人',reason:'已核验授权证明' }
  await call(assist+'/review',platform,decision,409)
  await call(reply,owner,{action:'accept', id:request.id})
  await call(assist+'/review',platform,{...decision,verified:false},400)
  assert.equal(await getOwner(),guest.id)
  await call(assist+'/review',platform,decision)
  await call(reply,owner,{action:'accept',id:superseded.id},409)
  assert.equal(await getOwner(),owner.id)
  assert.equal((await latest(guest)).state,'accepted')
  const guestDesk = auth((await call(login,null,{method:'personal',username:guest.number,password})).token)
  assert.equal((await call(chair,guestDesk)).items.length,2)
  await call(chair, owner, remove)
  await call(chair, guestDesk, undefined,403)
  await call(chair, guest, undefined,403)
  assert.equal((await call(inbox,guest)).items[0].state,'accepted')
  console.log('1.4 passed: chair isolation, identity, 24h expiry, withdrawal race, assisted review, stale invitations and immediate revocation')
  const policy = office+'/'+a+'/policy'
  const initial = await call(policy,owner)
  assert.deepEqual(initial,{mode:'private',version:1,circleName:'',join:'default',invite:'default'})
  const publish = { ...initial, mode:'open', confirmed:true, circleName:'学友圈',invite:'admins' }
  await call(policy,guest,publish,403)
  await call(policy,current,{...publish,confirmed:false},400)
  await call(policy,current,{...publish,circleName:'学友圈名称'},400)
  assert.deepEqual(await call(policy,owner),initial)
  const open = await call(policy,current,publish)
  await call(policy,owner,publish,409)
  assert.equal((await call('/office/spaces/'+a,guest)).circleName,'学友圈')
  await call('/office/spaces/'+b,guest,undefined,403)
  assert.equal((await call('/office/spaces',guest)).items.length,1)
  assert.equal((await call(office+'/'+b+'/policy',owner)).mode,'private')
  const publishedPost = randomUUID(), publishedActivity = randomUUID()
  await rows("INSERT INTO circle_posts(id,community_id,visibility,author_id,request_id,category,title,body) VALUES (?,?,'platform',?,?,'service','公开帖子','演示')",[publishedPost,a,guest.id,randomUUID()])
  await rows("INSERT INTO activities(id,community_id,visibility,organizer_member_id,title,description,location,consultation_contact,starts_at,ends_at,fee_type,lifecycle) VALUES (?,?,'platform',?,'公开活动','演示','演示','演示','2099-01-01','2099-01-02','free','published')",[publishedActivity,a,guest.id])
  const links = ['/circle/posts/'+publishedPost,'/activities/'+publishedActivity]
  for (const link of links) await call(link)
  const privateState = await call(policy,owner,{...open,mode:'private',confirmed:true})
  for (const link of links) {
    await call(link,null,undefined,404)
    await call(link,guest)
  }
  const reopened = await call(policy,owner,{...privateState,mode:'open',confirmed:true})
  assert.equal(reopened.invite,'admins')
  for (const link of links) await call(link,null,undefined,404)
  assert.equal((await rows("SELECT COUNT(*) n FROM community_events WHERE community_id=? AND action='policy.change'",[a]))[0].n,3)
  console.log('1.5 passed: confirmed versioned settings, per-community names, private links, irreversible narrowing and audit')
  const applicant = await member(3), other = await member(4)
  const route = '/admissions/', preview = route+'preview/', confirm = route+'confirm/'
  const queue = route+a+'/queue', bQueue = route+b+'/queue'
  const agreed = version => ({version,confirmed:true})
  const sources = async (groupId,person) => rows('SELECT inviter_id FROM group_join_sources WHERE community_id=? AND member_id=?',[groupId,person.id])
  const directory = await call(route+'discover?q='+suffix)
  assert.deepEqual(directory.items.map(r=>r.id),[a])
  await call(preview+b,applicant,undefined,404)
  await call(route+b+'/invite',guest,{},403)
  const privateInvite = await call(route+b+'/invite',owner,{})
  assert.equal((await call(route+b+'/code',owner,{})).scene,privateInvite.scene)
  const privateRef = privateInvite.scene
  await call(preview+privateRef,applicant)
  await call(confirm+privateRef,applicant,{version:1,confirmed:false},400)
  assert.equal((await sources(b,applicant)).length,0)
  await call('/office/spaces/'+b,applicant,undefined,403)
  const chairJoined = await call(confirm+privateRef,owner,agreed(1))
  assert.ok(chairJoined.joined && !chairJoined.registered)
  assert.deepEqual(await sources(b,owner),[{inviter_id:null}])
  await call(route+b+'/leave',owner,agreed(1),409)
  const joins = await Promise.all([1,2].map(()=>call(confirm+privateRef,applicant,agreed(1))))
  assert.ok(joins.every(r=>r.joined && !r.registered))
  assert.deepEqual(await sources(b,applicant),[{inviter_id:owner.id}])
  await call(route+b+'/invite',applicant,{},403)
  const ownSpace = await call('/office/spaces/'+b,owner)
  assert.equal(ownSpace.canViewRoster,true)
  assert.equal(ownSpace.canInvite,true)
  const ordinarySpace = await call('/office/spaces/'+b,applicant)
  assert.equal(ordinarySpace.canViewRoster,false)
  assert.equal(ordinarySpace.canInvite,false)
  assert.deepEqual(ordinarySpace.titles,[])
  assert.equal('grants' in ownSpace,false)
  const rosterPath = '/office/spaces/'+b+'/roster'
  await call(rosterPath,applicant,undefined,403)
  await call(rosterPath,guest,undefined,403)
  const firstRoster = await call(rosterPath+'?limit=1',owner)
  const lastRoster = await call(rosterPath+'?limit=1&offset=1',owner)
  assert.equal(firstRoster.hasMore,true)
  assert.equal(lastRoster.hasMore,false)
  assert.deepEqual(Object.keys(firstRoster.items[0]).sort(),['name','number','registered','titles'])
  assert.notEqual(firstRoster.items[0].number,lastRoster.items[0].number)
  const voluntary = await call(confirm+a,other,agreed(reopened.version))
  assert.ok(voluntary.joined && !voluntary.canInvite)
  assert.deepEqual(await sources(a,other),[{inviter_id:null}])
  const reviewMode = await call(policy,owner,{...reopened,join:'review',invite:'default',confirmed:true})
  const one = (await call(route+a+'/invite',guest,{})).scene
  const two = (await call(route+a+'/invite',other,{})).scene
  await call(preview+one,applicant)
  await call(confirm+two,applicant,agreed(reopened.version),409)
  await call(confirm+two,applicant,agreed(reviewMode.version))
  await call(confirm+one,applicant,agreed(reviewMode.version))
  assert.equal((await sources(a,applicant)).length,0)
  await call('/office/spaces/'+a,applicant,undefined,403)
  await call(queue,guest,undefined,403)
  const pendingItems = (await call(queue,current)).items
  assert.equal(pendingItems.length,1)
  const deny = {id:pendingItems[0].id,approve:false}
  await call(bQueue,current,deny,409)
  await call(queue,current,deny)
  assert.equal((await call(route+'mine',applicant)).items[0].state,'rejected')
  assert.equal((await sources(a,applicant)).length,0)
  await call(confirm+two,applicant,agreed(reviewMode.version))
  const accept = {id:(await call(queue,owner)).items[0].id,approve:true}
  const duplicate = await Promise.all([owner,current].map(actor=>call(queue,actor,accept,[200,409])))
  assert.deepEqual(duplicate.map(r=>r.status).sort(),[200,409])
  assert.deepEqual(await sources(a,applicant),[{inviter_id:other.id}])
  assert.equal((await call('/office/spaces',applicant)).items.length,2)
  const applicantSpaces = (await call('/office/spaces',applicant)).items
  assert.equal(applicantSpaces.find(item=>item.id===a).canInvite,true)
  assert.equal(applicantSpaces.find(item=>item.id===b).canInvite,false)
  const freeMode = await call(policy,owner,{...reviewMode,join:'default',confirmed:true})
  const repeated = await call(confirm+one,applicant,agreed(freeMode.version))
  assert.equal(repeated.joined,true)
  const beforeLeave = await rows('SELECT user_number FROM community_members WHERE community_id=? AND member_id=?',[a,applicant.id])
  await call(route+a+'/leave',applicant,agreed(freeMode.version))
  await call('/office/spaces/'+a,applicant,undefined,403)
  await call(links[0],applicant,undefined,404)
  await call(confirm+one,applicant,agreed(freeMode.version))
  assert.deepEqual(await sources(a,applicant),[{inviter_id:other.id}])
  assert.deepEqual(await rows('SELECT user_number FROM community_members WHERE community_id=? AND member_id=?',[a,applicant.id]),beforeLeave)
  assert.equal((await rows('SELECT inviter_member_id FROM members WHERE id=?',[applicant.id]))[0].inviter_member_id,root.id)
  const limited = await call(policy,owner,{...freeMode,mode:'private',confirmed:true})
  await call(preview+one,other,undefined,404)
  await call(confirm+one,other,agreed(limited.version),404)
  await rows('UPDATE community_members SET is_registered=1 WHERE community_id=? AND member_id=?',[a,guest.id])
  assert.equal((await call(preview+one,other)).join,'invitation')
  await call(route+a+'/leave',guest,agreed(limited.version),409)
  assert.equal((await call(route+'discover?q='+suffix)).items.length,0)
  console.log('1.6 passed: discovery, personal consent, invitations, admission race, rejection, cross-community denial, exit, immutable attribution and membership number')
  await checkDelegation({call,rows,admin,platform,operator,desk,review,pilot,a,b,owner,guest,current,guestDesk,applicant,other,member,publishedActivity,publishedPost})
  await checkTitles({a,b,call,rows,owner,current,applicant,guest,guestDesk,other,publishedActivity,publishedPost})
  await checkBoards({insertMember,app,a,b,call,rows,owner,current,applicant,guest,guestDesk,publishedActivity})
  await checkSubscriptions({insertMember,call,rows,platform,operator,owner,current,guest,member,a,b,pilot,second,pending})
  await checkSettlement({call,rows,platform,owner,current,guest,pilot,second,module})
  assert.equal((await rows("SELECT COUNT(*) n FROM members WHERE kind='member' AND (invite_code IS NULL OR invite_code NOT REGEXP '^[0-9]{6}$')"))[0].n, 0)
} finally {
  await app?.close()
  await db.end()
}
