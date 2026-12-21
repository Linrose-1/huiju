import 'reflect-metadata'
import assert from 'node:assert/strict'
import console from 'node:console'
import { randomBytes, randomUUID } from 'node:crypto'
import process from 'node:process'
import { ValidationPipe } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { createConnection } from 'mysql2/promise'
import sharp from 'sharp'
import { assertLocalTestTarget } from './local-test-support.mjs'
import { FlowDatabase } from '../dist/database/service.js'
import { IdentityService, tokenHash } from '../dist/flow/identity.js'
import { CommunityRosterService } from '../dist/flow/community-roster.js'
import { ApplicationOrganizationController, CommunityRosterController } from '../dist/flow/community-roster-controller.js'
import { PaidMembershipService } from '../dist/flow/paid-membership.js'
import { PaidMembershipController } from '../dist/flow/paid-membership-controller.js'

const url = assertLocalTestTarget(process.env, process.argv)
process.env.DATABASE_URL = url
const db = await createConnection({ uri: url, timezone: 'Z' })
const group = 'rejoin-' + randomBytes(8).toString('hex')
const admin = randomUUID(), member = randomUUID(), manager = randomUUID()
const database = new FlowDatabase()
const identity = new IdentityService(database, {})
const paid = new PaidMembershipService(database, identity)
const rows = async (sql, args = []) => (await db.execute(sql, args))[0]
let app
let verified = false
try {
  assert.deepEqual((await rows('SELECT DATABASE() db, @@port port'))[0], { db: 'huiju_isolated_test', port: 3306 })
  verified = true
  const [root] = await rows("SELECT id FROM members WHERE kind='platform_root' LIMIT 1")
  assert.ok(root?.id)
  const module = await Test.createTestingModule({
    controllers: [PaidMembershipController, ApplicationOrganizationController, CommunityRosterController],
    providers: [
      { provide: PaidMembershipService, useValue: paid },
      { provide: CommunityRosterService, useValue: new CommunityRosterService(database, identity) },
    ],
  }).compile()
  app = module.createNestApplication({ logger: false })
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  await app.listen(0, '127.0.0.1')
  const origin = await app.getUrl()
  await rows("INSERT INTO admin_accounts(id, display_name) VALUES (?, '合成审核人')", [admin])
  await rows("INSERT INTO communities(id,name,number_prefix) VALUES (?, '合成组织', 'ZZ')", [group])
  await rows("INSERT INTO community_membership_fees(community_id,mode,updated_by) VALUES (?, 'free', ?)", [group, admin])
  async function actor(id, seq) {
    const number = group + seq, token = randomBytes(32).toString('base64url')
    await rows("INSERT INTO members(id,member_number,invite_code,inviter_member_id,display_name,avatar_url,avatar_set_by_user,name_set_by_user,bound_phone) VALUES (?,?,?,?,'合成会员','/demo.png',1,1,?)",
      [id, number, number, root.id, '1990000000' + seq])
    await rows('INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,is_admin,join_confirmed_at) VALUES (?,?,?,?,UTC_TIMESTAMP(3),?,UTC_TIMESTAMP(3))',
      [group, id, seq, number, id === manager])
    await rows('INSERT INTO member_sessions(id,member_id,token_hash,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 10 MINUTE))', [randomUUID(), id, tokenHash(token)])
    return 'Bearer ' + token
  }
  const user = await actor(member, 1), owner = await actor(manager, 2)
  const org = '/membership-application/organizations/' + group
  const path = org + '/application'
  async function http(route, method = 'GET', body, auth = user, expected = 200) {
    const response = await globalThis.fetch(origin + route, {
      method, headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    assert.equal(response.status, expected, method + ' ' + route + ' returned ' + response.status)
    return response.json()
  }
  const approve = (id, community = group) => database.db.transaction(tx => paid.approve(tx, community, id, admin))
  const change = (isRegistered, auth = owner, expected = 200) => http('/communities/' + group + '/members/' + member, 'PUT', { isRegistered }, auth, expected)
  const registered = async () => (await http('/communities/' + group + '/me')).isRegistered
  assert.equal((await http(path)).application, null)
  const first = (await http(path, 'POST', {})).application
  await approve(first.id)
  await change(false, user, 403)
  assert.equal(await registered(), true)
  await change(false)
  assert.equal((await http(path)).application, null)
  await assert.rejects(approve(first.id), e => e.getStatus() === 404)
  assert.equal(await registered(), false)
  await rows("UPDATE community_membership_fees SET mode='paid',amount_cents=10000 WHERE community_id=?", [group])
  assert.equal((await http(org)).fee.amountCents, 10000)
  await rows('UPDATE community_membership_fees SET amount_cents=20000 WHERE community_id=?', [group])
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'green' } }).png().toBuffer()
  const proof = { mimeType: 'image/png', base64: image.toString('base64') }
  const submissions = await Promise.all([http(path, 'POST', proof), http(path, 'POST', proof)])
  const second = submissions[0].application
  assert.deepEqual(submissions[1].application, second)
  assert.notEqual(first.id, second.id)
  assert.equal(second.amountCents, 20000)
  assert.equal(second.status, 'pending_review')
  await rows('UPDATE community_membership_fees SET amount_cents=30000 WHERE community_id=?', [group])
  assert.deepEqual((await http(path)).application, second)
  assert.deepEqual((await http(path, 'POST', proof)).application, second)
  const pending = await database.db.transaction(tx => paid.pending(tx, group, { mode: 'paid', offset: 0, limit: 10 }))
  assert.deepEqual(pending.items.map(x => [x.id, x.amountCents]), [[second.id, 20000]])
  await assert.rejects(approve(second.id, 'other-' + group), e => e.getStatus() === 404)
  await assert.rejects(approve(first.id), e => e.getStatus() === 404)
  assert.equal(await registered(), false)
  await approve(second.id)
  assert.equal(await registered(), true)
  await change(false)
  await rows("UPDATE community_membership_fees SET mode='free',amount_cents=NULL WHERE community_id=?", [group])
  const third = (await http(path, 'POST', {})).application
  assert.equal(third.mode, 'free')
  assert.equal(third.amountCents, 0)
  await approve(third.id)
  const history = await rows('SELECT id,is_current,approved_by,proof FROM community_membership_applications WHERE community_id=?', [group])
  assert.equal(history.length, 3)
  assert.deepEqual(history.filter(x => x.is_current).map(x => x.id), [third.id])
  assert.ok(history.every(x => x.approved_by === admin))
  assert.deepEqual(history.find(x => x.id === second.id).proof, image)
  console.log('Passed: free → revoked → paid → revoked → free, concurrent submit, amount snapshot, stale and cross-group approval, history')
} finally {
  await app?.close()
  await database.onModuleDestroy()
  if (verified) {
    await rows('DELETE FROM community_membership_applications WHERE community_id=? AND member_id=?', [group, member])
    await rows('DELETE FROM community_members WHERE community_id=? AND member_id IN (?,?)', [group, member, manager])
    await rows('DELETE FROM members WHERE id IN (?,?)', [member, manager])
    await rows('DELETE FROM communities WHERE id=?', [group])
    await rows('DELETE FROM admin_accounts WHERE id=?', [admin])
    assert.equal((await rows('SELECT id FROM members WHERE id IN (?,?)', [member, manager])).length, 0)
    console.log('Synthetic records cleaned')
  }
  await db.end()
}
