import 'reflect-metadata'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { randomBytes, randomUUID } from 'node:crypto'
import process from 'node:process'
import { mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { ValidationPipe } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { createConnection } from 'mysql2/promise'
import { allocateInviteCode } from '../dist/flow/invite-code.js'
import { drizzle } from 'drizzle-orm/mysql2'
import { IdentityService, tokenHash } from '../dist/flow/identity.js'
import { CommunityRosterService } from '../dist/flow/community-roster.js'
import { CommunityRosterController } from '../dist/flow/community-roster-controller.js'
import { CircleController } from '../dist/circle/controller.js'
import { CircleService } from '../dist/circle/service.js'
import { ActivityService } from '../dist/flow/activity.js'
import { FlowController } from '../dist/flow/controller.js'
import { OrganizerController } from '../dist/flow/organizer-controller.js'
import { OrganizerService } from '../dist/flow/organizer.js'
import { FeedbackController } from '../dist/flow/feedback-controller.js'
import { FeedbackService } from '../dist/flow/feedback.js'
import { ReadingService } from '../dist/flow/reading.js'
import { NotificationController } from '../dist/notifications/controller.js'
import { NotificationService } from '../dist/notifications/service.js'
import { ReadingController } from '../dist/flow/reading-controller.js'

let target
try { target = new globalThis.URL(process.env.TEST_DATABASE_URL) } catch { throw new Error('需要指定隔离库地址') }
if (!process.argv.includes('--self-use-test') || target.protocol !== 'mysql:' ||
    target.host !== '127.0.0.1:3328' || target.pathname !== '/yjd_self_11_test' ||
    target.search || target.hash || target.username !== 'selftest') throw new Error('需要指定自用版隔离测试库')
const db = await createConnection({ uri: target.href, timezone: 'Z' })
const rows = async (sql, args = []) => (await db.execute(sql, args))[0]
const marker = randomBytes(6).toString('hex')
const a = 'a' + marker, b = 'b' + marker
const rollback = new Error('rollback test fixtures')
let app
const media = await mkdtemp(join(tmpdir(), 'yjd-self-11-'))
process.env.LOCAL_CIRCLE_DIRECTORY = media
process.env.LOCAL_COVER_DIRECTORY = media
try {
  const [info] = await rows('SELECT DATABASE() db, @@port port, VERSION() version')
  assert.equal(info.db, 'yjd_self_11_test')
  assert.equal(info.port, 3306)
  assert.match(info.version, /^8\.4\./)
  await rows("SET time_zone='+00:00'")
  await rows('SELECT community_id, visibility FROM circle_posts LIMIT 0')
  // All service transactions use savepoints on one isolated connection, including real HTTP requests.
  await drizzle(db).transaction(async tx => {
    const [root] = await rows("SELECT id FROM members WHERE kind='platform_root' FOR UPDATE")
    const database = { db: tx }
    const identity = new IdentityService(database, {})
    const module = await Test.createTestingModule({
      controllers: [FlowController, OrganizerController, CircleController, CommunityRosterController, FeedbackController, ReadingController, NotificationController],
      providers: [ActivityService, OrganizerService, CircleService, CommunityRosterService, FeedbackService, ReadingService, NotificationService]
        .map(Service => ({ provide: Service, useValue: new Service(database, identity) })),
    }).compile()
    app = module.createNestApplication({ logger: ['error'] })
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
    await app.listen(0, '127.0.0.1')
    const origin = await app.getUrl()
    async function request(path, actor, body, expected = 200) {
      const headers = { 'content-type': 'application/json' }
      if (actor) headers.authorization = actor.header
      const response = await globalThis.fetch(origin + path, {
        headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body),
      })
      const result = await response.json()
      assert.equal(response.status, expected, path + ' ' + response.status + ' ' + (result.message ?? ''))
      return result
    }
    await rows("INSERT INTO communities(id,name,number_prefix) VALUES (?, '甲', 'AA'), (?, '乙', 'BB')", [a, b])
    async function actor(seq) {
      const id = randomUUID(), token = randomBytes(32).toString('base64url'), number = marker + seq
      await rows("INSERT INTO members(id,member_number,invite_code,inviter_member_id,display_name,avatar_url,avatar_set_by_user,name_set_by_user,bound_phone) VALUES (?,?,?,?,'合成会员','/demo.png',1,1,?)",
        [id, number, await allocateInviteCode(tx), root.id, '1990000000' + seq])
      await rows('INSERT INTO member_sessions(id,member_id,token_hash,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 10 MINUTE))', [randomUUID(), id, tokenHash(token)])
      return { id, seq, header: 'Bearer ' + token }
    }
    async function join(group, person, registered, confirmed, admin = false) {
      await rows('INSERT INTO community_members(community_id,member_id,sequence_no,user_number,joined_at,is_admin,is_registered,join_confirmed_at) VALUES (?,?,?,?,UTC_TIMESTAMP(3),?,?,IF(?,UTC_TIMESTAMP(3),NULL))',
        [group, person.id, person.seq, group + person.seq, admin, registered, confirmed])
    }
    const owner = await actor(1), other = await actor(2), normal = await actor(3), numbered = await actor(4)
    await join(a, owner, true, true, true)
    await join(b, owner, true, true)
    await join(b, other, true, true, true)
    await join(a, normal, false, true)
    await join(a, numbered, false, false)
    await request('/communities/' + a + '/members', other, undefined, 403)
    await request('/communities/' + b + '/members', owner, undefined, 403)
    const roster = await request('/communities/' + a + '/members', owner)
    assert.equal(roster.total, 2)
    assert.ok(!roster.items.some(row => row.memberId === numbered.id))
    assert.ok(roster.items.some(row => row.memberId === normal.id))
    assert.ok(!roster.items.some(row => row.memberId === other.id))
    const bytes = await sharp({ create: { width: 100, height: 80, channels: 3, background: '#ffaa22' } }).png().toBuffer()
    const file = { base64: bytes.toString('base64'), mimeType: 'image/png' }
    const image = await request('/circle/images', owner, file)
    const { coverUrl } = await request('/media/covers', owner, file)
    async function checkImages(person, status) {
      for (const path of [image.url, coverUrl]) {
        const response = await globalThis.fetch(origin + path.slice('/api/v1'.length), {
          headers: person ? { authorization: person.header } : {},
        })
        assert.equal(response.status, status, path)
        if (status === 200) assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
      }
    }
    const post = { category: 'service', title: marker, body: '内部信息', requestId: randomUUID(), imageIds: [image.id], communityId: a }
    const posts = '/circle/posts'
    await request(posts, other, post, 403)
    await request(posts, numbered, post, 403)
    const pa = await request(posts, owner, post)
    assert.equal((await request(posts, owner, post)).id, pa.id)
    const pb = await request(posts, owner, { ...post, communityId: b, imageIds: [] })
    assert.notEqual(pa.id, pb.id)
    const detail = posts + '/' + pa.id
    await request(detail + '/edit', owner, { ...post, communityId: b }, 409)
    await request(detail, normal)
    await request(detail, other, undefined, 404)
    await request(detail, numbered, undefined, 404)
    await request(detail + '/comments', other, undefined, 404)
    await request(detail + '/comments', other, { body: '禁止回复' }, 404)
    await request(detail + '/comments', normal, { body: '本群回复' })
    assert.equal((await request(detail + '/comments', owner)).items.length, 1)
    assert.equal((await request('/circle/inbox', owner)).items[0].postId, pa.id)
    assert.deepEqual((await request(posts + '?communityId=' + b, owner)).items.map(x => x.id), [pb.id])
    assert.equal((await request(posts + '?communityId=' + a, other)).items.length, 0)
    assert.ok(!(await request(posts)).items.some(x => x.id === pa.id))
    const input = { title: marker, coverUrl, communityId: a, requestId: randomUUID(), description: '内部活动', location: '甲',
      consultationContact: '演示', startsAt: '2099-03-01T10:00:00Z', endsAt: '2099-03-01T12:00:00Z', feeType: 'free', questions: [] }
    await request('/activities', other, { ...input, coverUrl: null }, 403)
    await request('/activities', normal, { ...input, coverUrl: null }, 403)
    const activity = await request('/activities', owner, input)
    const route = '/activities/' + activity.id
    await request(route + '/publish', owner, {})
    await request(route, normal)
    await checkImages(normal, 200)
    await checkImages(other, 404)
    await checkImages(undefined, 404)
    const notice = randomUUID()
    await rows("INSERT INTO notifications(id,recipient_member_id,activity_id,type,title,body) VALUES (?,?,?,'activity_restored','演示','演示')", [notice, normal.id, activity.id])
    assert.equal((await request('/members/me/notifications', normal)).unreadCount, 1)
    for (const suffix of ['', '/comments', '/reviews', '/readers', '/registrations']) {
      await request(route + suffix, other, undefined, 404)
    }
    await request(route + '/registrations', other, { contactPhone: '19900000002', answers: [] }, 404)
    const search = '/activities?q=' + marker
    assert.equal((await request(search)).items.length, 0)
    assert.equal((await request(search + '&communityId=' + a, normal)).items[0].id, activity.id)
    assert.equal((await request(search + '&communityId=' + b, owner)).items.length, 0)
    for (const table of ['activities', 'circle_posts']) {
      await rows("UPDATE " + table + " SET visibility='registered' WHERE community_id=?", [a])
    }
    await request(detail, normal, undefined, 404)
    await request(route, normal, undefined, 404)
    assert.equal((await request('/members/me/notifications', normal)).total, 0)
    await request('/members/me/notifications/' + notice + '/read', normal, {}, 404)
    await request(detail, owner)
    await request(route, owner)
    await rows('INSERT INTO community_offices(community_id,owner_id,account_id) VALUES (?,?,?)',[a,owner.id,randomUUID()])
    const publicDraft = { ...input, requestId:randomUUID(), visibility:'platform', policyVersion:1 }
    const publicPost = { ...post, requestId:randomUUID(), imageIds:[], visibility:'platform', policyVersion:1 }
    await request('/activities',owner,publicDraft,409)
    await request(posts,owner,publicPost,409)
    await request(posts,normal,{...publicPost,visibility:'registered'},403)
    await rows("UPDATE communities SET operating_mode='open' WHERE id=?", [a])
    await request(posts,owner,{...publicPost,policyVersion:2},409)
    const published = await request(posts,owner,publicPost)
    await request(posts+'/'+published.id)
    const draft = await request('/activities',owner,publicDraft)
    assert.equal(draft.visibility,'platform')
    const restricted = await request(posts,owner,{...publicPost,visibility:'registered',requestId:randomUUID()})
    await request(posts+'/'+restricted.id,normal,undefined,404)
    await request(detail, undefined, undefined, 404)
    for (const table of ['activities', 'circle_posts']) {
      await rows("UPDATE " + table + " SET visibility='platform' WHERE community_id=?", [a])
    }
    await request(detail)
    await request(route)
    await checkImages(undefined, 200)
    await rows("UPDATE communities SET operating_mode='private' WHERE id=?", [a])
    await request(detail, other, undefined, 404)
    await request(route, other, undefined, 404)
    await checkImages(undefined, 404)
    await rows('UPDATE community_members SET is_registered=0,join_confirmed_at=NULL WHERE member_id=? AND community_id=?', [owner.id, a])
    await request(detail, owner, undefined, 404)
    await request(route, owner, undefined, 404)
    await request(posts + '/' + pb.id, owner)
    assert.equal((await rows('SELECT COUNT(*) n FROM registrations WHERE activity_id=?', [activity.id]))[0].n, 0)
    throw rollback
  }).catch(error => { if (error !== rollback) throw error })
  assert.equal((await rows('SELECT COUNT(*) n FROM communities WHERE id IN (?,?)', [a, b]))[0].n, 0)
  console.log('Community isolation HTTP/MySQL checks passed, fixtures rolled back.')
} finally {
  await app?.close()
  await db.end()
  for (const name of await readdir(media)) {
    assert.match(name, /^[0-9a-f_-]+\.png$/)
    await unlink(join(media, name))
  }
  await rmdir(media)
}
