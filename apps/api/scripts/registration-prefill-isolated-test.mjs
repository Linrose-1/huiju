import 'reflect-metadata'
import assert from 'node:assert/strict'
import console from 'node:console'
import { randomBytes, randomUUID } from 'node:crypto'
import process from 'node:process'
import { Test } from '@nestjs/testing'
import { createConnection } from 'mysql2/promise'
import { registrationTestTarget, useIsolatedTestMedia } from './local-test-support.mjs'

const {databaseUrl,databaseName} = registrationTestTarget(process.env, process.argv)
process.env.DATABASE_URL = databaseUrl
useIsolatedTestMedia(process.env)
const { AppModule } = await import('../dist/app.module.js')
const { tokenHash } = await import('../dist/flow/identity.js')
const { DEFAULT_COMMUNITY_ID } = await import('../dist/database/schema/communities.js')
const db = await createConnection({ uri: databaseUrl, timezone: 'Z' })
const stamp = randomBytes(5).toString('hex')
const activities = []
const members = []
let app
let checks = 0

try {
  const [[target]] = await db.query('SELECT DATABASE() db, @@port port')
  assert.deepEqual(target, { db: databaseName, port: 3306 })
  const [[root]] = await db.query("SELECT id FROM members WHERE kind='platform_root' LIMIT 1")
  assert.ok(root?.id)
  async function actor(label, phone, organizer = false) {
    const id = randomUUID(), token = randomBytes(32).toString('base64url')
    members.push(id)
    const number = `${stamp}${label}`
    await db.execute(`INSERT INTO members (id,member_number,invite_code,inviter_member_id,display_name,avatar_url,
      avatar_set_by_user,name_set_by_user,bound_phone) VALUES (?,?,?,?,?, '/synthetic.png',true,true,?)`,
    [id, number, number, root.id, `YJD-3 ${label}`, phone])
    await db.execute('INSERT INTO member_sessions (id,member_id,token_hash,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 HOUR))',
      [randomUUID(), id, tokenHash(token)])
    if (organizer) await db.execute(`INSERT INTO community_members (community_id,member_id,sequence_no,user_number,is_registered,joined_at)
      SELECT ?,?,COALESCE(MAX(sequence_no),0)+1,?,true,UTC_TIMESTAMP(3) FROM community_members WHERE community_id=?`,
    [DEFAULT_COMMUNITY_ID, id, number, DEFAULT_COMMUNITY_ID])
    return { id, phone, headers: { Authorization: `Bearer ${token}` } }
  }
  const organizer = await actor('org', '19900031001', true)
  const first = await actor('first', '19900031002')
  const second = await actor('second', '19900031003')
  // Keep the real content service and its identity lookup. The isolated suite never calls WeChat.
  const {WechatAdapter}=await import('../dist/flow/wechat.js')
  process.env.WECHAT_MINIAPP_APP_ID='test-'+stamp
  for(const person of members) await db.execute('INSERT INTO wechat_identities(id,member_id,app_id,open_id) VALUES (?,?,?,?)',
    [randomUUID(),person,process.env.WECHAT_MINIAPP_APP_ID,'test-'+person])
  const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(WechatAdapter).useValue({
    async checkContentText(openId,scene,text) {
      assert.ok(members.some(person=>openId==='test-'+person))
      assert.ok(scene && text)
      return 'pass'
    }
  }).compile()
  app=module.createNestApplication({logger:false})
  app.setGlobalPrefix('api/v1')
  await app.listen(0, '127.0.0.1')
  const base = `${await app.getUrl()}/api/v1`
  async function request(path, status, actor, body) {
    const response = await globalThis.fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...actor?.headers },
      body: body === undefined ? undefined : JSON.stringify(body), signal: globalThis.AbortSignal.timeout(10000),
    })
    const data = await response.json()
    assert.equal(response.status, status, `${path} ${data.code ?? ''}`)
    if (path.includes('/prefill') && status === 200) assert.equal(response.headers.get('cache-control'), 'private, no-store')
    checks++
    return data
  }
  const startsAt = new Date(Date.now() + 3_600_000).toISOString(), endsAt = new Date(Date.now() + 7_200_000).toISOString()
  const common = [
    { type: 'short_text', prompt: '姓名', required: false, commonField: 'name' },
    { type: 'short_text', prompt: '公司', required: false, commonField: 'company' },
    { type: 'short_text', prompt: '职位', required: false, commonField: 'position' },
  ]
  const ordinary = [{ type: 'short_text', prompt: '公司', required: false }, { type: 'short_text', prompt: '自定义备注', required: false }]
  const config = (label, questions, registrationScope = 'all') => ({ title: `YJD-3 ${stamp} ${label}`, description: '合成活动',
    consultationContact: '合成联系方式', startsAt, endsAt, location: '隔离环境', feeType: 'free', registrationScope, questions })
  async function create(input, publish = true) {
    const draft = await request('/activities', 200, organizer, input)
    activities.push(draft.id)
    return publish ? request(`/activities/${draft.id}/publish`, 200, organizer, {}) : draft
  }
  const invalidQuestion = await request('/activities', 400, organizer, config('无效长题', [{ ...common[0], type: 'long_text' }]))
  assert.equal(invalidQuestion.code, 'INVALID_COMMON_QUESTION')
  const duplicated = await request('/activities', 400, organizer, config('重复字段', [common[0], common[0]]))
  assert.equal(duplicated.code, 'INVALID_COMMON_QUESTION')
  const firstActivity = await create(config('首报', [...common, ...ordinary]))
  const newerActivity = await create(config('另一条常用答案', common))
  const legacyActivity = await create(config('同名普通题', ordinary))
  const targetActivity = await create(config('目标场次', [...common, ...ordinary]))
  const nextActivity = await create(config('再下一场', common))
  const restricted = await create(config('限定在册', common, 'registered'))
  const draft = await create(config('未发布草稿', common), false)
  const editedDraft = await request(`/activities/${draft.id}/edit`, 200, organizer, config('未发布草稿', [
    { id: draft.questions[0].id, type: 'short_text', prompt: ' 姓名 ', required: true },
    { id: draft.questions[1].id, type: 'short_text', prompt: '部门', required: false },
    { id: draft.questions[2].id, type: 'long_text', prompt: '职位', required: false },
  ]))
  assert.deepEqual(editedDraft.questions.map(q => q.commonField), ['name', null, null])
  const publicTarget = await request(`/activities/${targetActivity.id}`, 200)
  assert.deepEqual(publicTarget.questions.map(q => q.commonField), ['name', 'company', 'position', null, null])
  const history = await request('/members/me/activity-question-history', 200, organizer)
  assert.ok(history.items.length)
  assert.ok(history.items.every(q => !Object.hasOwn(q, 'commonField')))
  const path = event => `/activities/${event.id}/registrations`
  const prefill = (event, actor, status = 200) => request(`${path(event)}/prefill`, status, actor)
  const answers = (event, values) => values.map((value, index) => ({ questionId: event.questions[index].id, value }))
  const register = (event, actor, contactPhone, values) => request(path(event), 200, actor, { contactPhone, answers: answers(event, values) })
  const editAnswers = (event, actor, values) => request(`${path(event)}/me/answers`, 200, actor, { answers: answers(event, values) })
  const stored = async (event, actor) => (await db.execute(`SELECT r.contact_phone,r.current_registered_at,q.id,a.answer,a.created_at
    FROM registrations r JOIN registration_answers a ON a.registration_id=r.id JOIN registration_questions q ON q.id=a.question_id
    WHERE r.activity_id=? AND r.member_id=? ORDER BY q.sort_order`, [event.id, actor.id]))[0]

  await prefill(targetActivity, undefined, 401)
  assert.equal((await prefill(restricted, first, 403)).code, 'REGISTRATION_SCOPE_MISMATCH')
  await prefill(draft, first, 404)
  assert.deepEqual(await prefill(firstActivity, first), { contactPhone: first.phone, answers: [] })
  assert.deepEqual(await prefill(firstActivity, second), { contactPhone: second.phone, answers: [] })

  const phoneB = '19900031012', phoneC = '19900031013', secondContact = '19900031014'
  await register(legacyActivity, second, secondContact, ['乙的同名普通公司', '乙的普通答案'])
  assert.deepEqual(await prefill(targetActivity, second), { contactPhone: secondContact, answers: [] })
  await register(firstActivity, first, phoneB, ['甲', '甲单位初稿', '工程师', '第一场普通公司', '私人备注'])
  await register(newerActivity, first, phoneB, ['旧称呼', ' ', ''])
  await register(legacyActivity, first, phoneB, ['最新同名普通公司', '普通答案'])
  await register(firstActivity, second, secondContact, ['乙', '乙单位', '经理'])
  await editAnswers(firstActivity, first, ['甲', '甲单位终稿', '工程师', '第一场普通公司', '私人备注'])
  // Give the successful signature timestamps deterministic order without changing the real write path.
  await db.execute('UPDATE registrations SET current_registered_at=UTC_TIMESTAMP(3)-INTERVAL 1 DAY WHERE activity_id=? AND member_id=?', [firstActivity.id, first.id])
  await db.execute(`UPDATE registration_answers a JOIN registrations r ON a.registration_id=r.id
    SET a.created_at=UTC_TIMESTAMP(3)-INTERVAL 1 HOUR WHERE r.activity_id=? AND r.member_id=?`, [newerActivity.id, first.id])
  const previousAnswers = await stored(firstActivity, first)
  assert.deepEqual(await prefill(targetActivity, first), { contactPhone: phoneB, answers: answers(targetActivity, ['甲', '甲单位终稿', '工程师']) })
  assert.deepEqual(await prefill(targetActivity, second), { contactPhone: secondContact, answers: answers(targetActivity, ['乙', '乙单位', '经理']) })

  const legacyEdit = firstActivity.questions.map(({ id, prompt, type, required, options }) => ({ id, prompt, type, required, options }))
  const olderClient = await request(`/activities/${firstActivity.id}/edit`, 200, organizer, config('首报', legacyEdit))
  assert.deepEqual(olderClient.questions.map(q => q.commonField), ['name', 'company', 'position', null, null])
  const locked = await request(`/activities/${firstActivity.id}/edit`, 409, organizer,
    config('首报', [{ ...legacyEdit[0], commonField: null }, ...legacyEdit.slice(1)]))
  assert.equal(locked.code, 'ACTIVITY_FIELDS_LOCKED')
  for (const change of [{ prompt: '部门' }, { type: 'long_text' }]) {
    const legacyLocked = await request(`/activities/${firstActivity.id}/edit`, 409, organizer,
      config('首报', [{ ...legacyEdit[0], ...change }, ...legacyEdit.slice(1)]))
    assert.equal(legacyLocked.code, 'ACTIVITY_FIELDS_LOCKED')
  }

  await register(targetActivity, first, phoneC, ['甲的新称呼', '新单位', '新职位', '本场普通公司', '本场备注'])
  await editAnswers(targetActivity, first, ['甲的新称呼', '本场编辑单位', '新职位', '已修改普通公司', '本场编辑备注'])
  assert.deepEqual(await stored(firstActivity, first), previousAnswers)
  const own = await request(`${path(targetActivity)}/me`, 200, first)
  assert.equal(own.contactPhone, phoneC)
  assert.ok(own.answers.some(answer => answer.questionId === targetActivity.questions[3].id && answer.value === '已修改普通公司'))
  assert.deepEqual(await prefill(nextActivity, first), { contactPhone: phoneC, answers: answers(nextActivity, ['甲的新称呼', '本场编辑单位', '新职位']) })
  assert.deepEqual(await prefill(nextActivity, second), { contactPhone: secondContact, answers: answers(nextActivity, ['乙', '乙单位', '经理']) })
  await request(`${path(targetActivity)}/me/cancel`, 200, first, {})
  assert.deepEqual(await prefill(targetActivity, first), { contactPhone: phoneC, answers: answers(targetActivity, ['甲', '甲单位终稿', '工程师']) })
  console.log(`PASS: ${checks} isolated HTTP checks and historical-answer comparison`)
} finally {
  try {
    await app?.close()
    for (const id of activities) {
      await db.execute('DELETE a FROM registration_answers a JOIN registrations r ON r.id=a.registration_id WHERE r.activity_id=?', [id])
      await db.execute('DELETE FROM activities WHERE id=?', [id])
    }
    for (const id of members) {
      await db.execute('DELETE FROM community_members WHERE member_id=?', [id])
      await db.execute('DELETE FROM members WHERE id=?', [id])
    }
  } finally { await db.end() }
}
