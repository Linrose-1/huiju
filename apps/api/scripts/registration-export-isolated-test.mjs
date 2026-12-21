import 'reflect-metadata'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { NestFactory } from '@nestjs/core'
import ExcelJS from 'exceljs'
import { createConnection } from 'mysql2/promise'
import { registrationTestTarget } from './local-test-support.mjs'

const {databaseUrl,databaseName} = registrationTestTarget(process.env, process.argv)
process.env.DATABASE_URL = databaseUrl
process.env.ADMIN_ALLOW_LOCAL_HTTP = 'true'
process.env.ADMIN_ORIGIN = 'http://127.0.0.1:0'
const { AppModule } = await import('../dist/app.module.js')
const { hashPassword } = await import('../dist/admin/security.js')
const db = await createConnection({ uri: databaseUrl, timezone: 'Z' })
const stamp = randomBytes(4).toString('hex')
const activityId = randomUUID(), otherId = randomUUID(), draftId = randomUUID()
const questionId = randomUUID(), multipleId = randomUUID(), otherQuestionId = randomUUID()
const accountIds = []
const memberIds = []
const accounts = {}
const communityId = `yjd3-export-${stamp}`
const activityTitle = `YJD-3 报名导出 ${stamp}`
const activeCount = 205
const phone = '00123456789'
const formula = '=SUM(1,2)'
const wrappedAnswer = '另有补充信息\n' + '名单图片需要完整保留报名备注。'.repeat(10)
const workbookMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
let app, keepFixture = false

try {
  const [[target]] = await db.query('SELECT DATABASE() db, @@port port')
  assert.deepEqual(target, { db: databaseName, port: 3306 })
  await db.beginTransaction()
  const [[root]] = await db.query("SELECT id FROM members WHERE kind='platform_root' LIMIT 1")
  assert.ok(root?.id)
  for (const [key, role] of Object.entries({ super: 'super_admin', operator: 'operator', basic: 'basic' })) {
    const id = randomUUID(), username = `yjd3-${key}-${stamp}`
    const password = `Qa9-${randomBytes(18).toString('hex')}`
    accountIds.push(id)
    accounts[key] = { id, username, password }
    await db.execute('INSERT INTO admin_accounts (id,display_name) VALUES (?,?)', [id, `YJD-3 ${key} ${stamp}`])
    await db.execute('INSERT INTO admin_credentials (admin_account_id,username,role,password_hash,must_change_password) VALUES (?,?,?,?,false)',
      [id, username, role, await hashPassword(password)])
  }
  await db.execute('INSERT INTO communities (id,name,number_prefix) VALUES (?,?,?)', [communityId, `YJD-3 隔离组织 ${stamp}`, 'QA'])
  const memberNumber = index => `${stamp.replace(/[a-f]/g, '7').padStart(14, '0')}${String(index).padStart(3, '0')}`
  for (let index = 0; index <= activeCount + 2; index++) {
    const id = randomUUID()
    memberIds.push(id)
    await db.execute('INSERT INTO members (id,member_number,invite_code,inviter_member_id,display_name) VALUES (?,?,?,?,?)',
      [id, memberNumber(index), `ex${stamp}${index}`, root.id, `报名人 ${index}`])
  }
  for (const [id, title, count] of [[activityId, activityTitle, activeCount], [otherId, `YJD-3 对照场次 ${stamp}`, 1]]) {
    await db.execute(`INSERT INTO activities
      (id,organizer_member_id,title,community_id,description,location,consultation_contact,starts_at,ends_at,active_registration_count,has_registration_ever,fee_type,lifecycle,published_at)
      VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR),?,true,'free','published',UTC_TIMESTAMP(3))`,
    [id, memberIds[0], title, communityId, '合成活动说明', '隔离环境', '合成咨询联系方式', count])
  }
  await db.execute(`INSERT INTO activities (id,organizer_member_id,title,community_id,description,location,consultation_contact,
    starts_at,ends_at,fee_type,lifecycle) VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR),'free','draft')`,
  [draftId, memberIds[0], `YJD-3 私有草稿 ${stamp}`, communityId, '合成草稿', '隔离环境', '合成咨询联系方式'])
  for (const [id, activity, type, prompt, position] of [[questionId, activityId, 'short_text', '报名备注', 1],
    [multipleId, activityId, 'multiple', '参与偏好', 2], [otherQuestionId, otherId, 'short_text', '其他场次题目', 1]]) {
    await db.execute('INSERT INTO registration_questions (id,activity_id,type,prompt,sort_order) VALUES (?,?,?,?,?)', [id, activity, type, prompt, position])
  }
  for (let index = 1; index <= activeCount + 2; index++) {
    const id = randomUUID(), cancelled = index === activeCount + 1, other = index === activeCount + 2
    const time = new Date(Date.UTC(2026, 11, 8, 0, 0, index))
    await db.execute('INSERT INTO registrations (id,activity_id,member_id,status,contact_phone,first_registered_at,current_registered_at,cancelled_at) VALUES (?,?,?,?,?,?,?,?)',
      [id, other ? otherId : activityId, memberIds[index], cancelled ? 'cancelled' : 'active', phone, time, time, cancelled ? time : null])
    const answers = other ? [[otherQuestionId, '仅其他场次答案']]
      : index === activeCount ? [[questionId, formula], [multipleId, ['选项甲', '选项乙']]]
        : index === activeCount - 1 ? [[questionId, '@作为普通文本']]
          : index === activeCount - 3 ? [[questionId, wrappedAnswer]] : []
    for (const [question, answer] of answers) {
      await db.execute('INSERT INTO registration_answers (id,registration_id,question_id,answer) VALUES (?,?,?,?)',
        [randomUUID(), id, question, JSON.stringify(answer)])
    }
  }
  await db.commit()

  app = await NestFactory.create(AppModule, { logger: false })
  app.setGlobalPrefix('api/v1')
  await app.listen(0, '127.0.0.1')
  process.env.ADMIN_ORIGIN = await app.getUrl()
  const api = `${process.env.ADMIN_ORIGIN}/api/v1/admin`
  let requests = 0
  async function response(path, status, actor, body, extraHeaders = {}) {
    const result = await globalThis.fetch(api + path, { method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: process.env.ADMIN_ORIGIN, 'Content-Type': 'application/json', ...actor, ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body), signal: globalThis.AbortSignal.timeout(10000) })
    assert.equal(result.status, status, `${path} ${result.status === status ? '' : await result.text()}`)
    requests++
    return result
  }
  async function session(account, role) {
    const result = await response('/auth/login', 200, undefined, { username: account.username, password: account.password })
    const data = await result.json()
    assert.equal(data.account.role, role)
    return { Cookie: result.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': data.csrfToken }
  }
  const superAdmin = await session(accounts.super, 'super_admin')
  const operator = await session(accounts.operator, 'operator')
  const basic = await session(accounts.basic, 'basic')
  const base = `/activities/${activityId}/registrations`
  const options = `${base}/export-options`, exportPath = `${base}/export`, imagePath = `${base}/export-image-data`
  const columns = [`question:${questionId}`, 'contactPhone', 'memberNumber', `question:${multipleId}`, 'status']
  const active = { status: 'active', columns }
  const expectedLabels = ['报名备注', '本次联系手机号', '会员编号', '参与偏好', '报名状态']
  const responseOptions = await (await response(options, 200, operator)).json()
  assert.equal(responseOptions.imageAvailable, true)
  assert.deepEqual(responseOptions.columns.slice(-2), [{ key: columns[0], label: expectedLabels[0] }, { key: columns[3], label: expectedLabels[3] }])
  assert.ok(!responseOptions.columns.some(column => column.key === `question:${otherQuestionId}`))
  await response(options, 200, superAdmin)
  await response(options, 403, basic)
  await response(options, 401)
  await response(options, 401, { Authorization: 'Bearer member-session-not-admin' })
  await response(`/activities/${draftId}/registrations/export-options`, 404, operator)
  for (const action of ['export', 'export-image-data']) {
    const path = `${base}/${action}`
    await response(path, 403, basic, active)
    await response(path, 401, undefined, active)
    await response(path, 401, { Authorization: 'Bearer member-session-not-admin' }, active)
    await response(path, 403, operator, active, { 'X-CSRF-Token': '' })
    await response(path, 403, operator, active, { Origin: 'http://127.0.0.1:1' })
    await response(`/activities/${randomUUID()}/registrations/${action}`, 404, operator, active)
    await response(`/activities/${draftId}/registrations/${action}`, 404, superAdmin, active)
    for (const invalid of [{ ...active, status: 'invalid' }, { ...active, columns: [] },
      { ...active, columns: ['memberId'] }, { ...active, columns: [`question:${otherQuestionId}`] },
      { ...active, columns: ['status', 'status'] }, { ...active, offset: 40 }]) await response(path, 400, operator, invalid)
  }
  const page = await (await response(`${base}?status=active&offset=40`, 200, operator)).json()
  assert.deepEqual([page.items.length, page.total, page.hasMore], [40, activeCount, true])

  async function download(actor, body) {
    const result = await response(exportPath, 200, actor, body)
    assert.equal(result.headers.get('content-type'), workbookMime)
    assert.equal(result.headers.get('cache-control'), 'private, no-store')
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff')
    assert.match(decodeURIComponent(result.headers.get('content-disposition')), new RegExp(`${activityTitle}-报名名单\\.xlsx`))
    const bytes = Buffer.from(await result.arrayBuffer())
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(bytes)
    const sheet = workbook.getWorksheet('报名名单')
    assert.ok(sheet)
    return { sheet, bytes }
  }
  const { sheet, bytes } = await download(operator, active)
  assert.deepEqual(sheet.getRow(1).values.slice(1), expectedLabels)
  assert.equal(sheet.rowCount, activeCount + 1)
  assert.deepEqual(sheet.getRow(2).values.slice(1), [formula, phone, memberNumber(activeCount), '选项甲、选项乙', '有效报名'])
  assert.equal(sheet.getCell('A2').type, ExcelJS.ValueType.String)
  assert.equal(sheet.getCell('A3').value, '@作为普通文本')
  assert.equal(sheet.getCell('A4').value, null)
  assert.equal(sheet.getCell('D4').value, null)
  assert.equal(sheet.getCell('A5').value, wrappedAnswer)
  for (let index = 0; index < activeCount; index++) {
    assert.equal(sheet.getCell(`B${index + 2}`).value, phone)
    assert.equal(sheet.getCell(`C${index + 2}`).value, memberNumber(activeCount - index))
    assert.equal(sheet.getCell(`E${index + 2}`).value, '有效报名')
  }
  const cancelledRequest = { status: 'cancelled', columns: ['status', 'memberNumber'] }
  const allRequest = { status: 'all', columns: ['memberNumber'] }
  const onlyQuestionRequest = { status: 'active', columns: [columns[0]] }
  const cancelled = (await download(superAdmin, cancelledRequest)).sheet
  assert.equal(cancelled.rowCount, 2)
  assert.equal(cancelled.getCell('A2').value, '已取消')
  const all = (await download(superAdmin, allRequest)).sheet
  assert.equal(all.rowCount, activeCount + 2)
  const onlyQuestion = (await download(superAdmin, onlyQuestionRequest)).sheet
  assert.equal(onlyQuestion.rowCount, activeCount + 1)
  assert.equal(onlyQuestion.getCell(`A${activeCount + 1}`).value, null)
  async function compareImageData(actor, body, xlsx) {
    const result = await response(imagePath, 200, actor, body)
    assert.match(result.headers.get('content-type'), /^application\/json\b/)
    assert.equal(result.headers.get('cache-control'), 'private, no-store')
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff')
    const expectedCells = row => body.columns.map((_, index) => xlsx.getRow(row).getCell(index + 1).value)
    const expected = { filenameStem: activityTitle + '-报名名单', headers: expectedCells(1),
      rows: Array.from({ length: xlsx.rowCount - 1 }, (_, index) => expectedCells(index + 2)) }
    const data = await result.json()
    assert.deepEqual(data, expected)
    return data
  }
  const activeImageData = await compareImageData(operator, active, sheet)
  await compareImageData(superAdmin, cancelledRequest, cancelled)
  await compareImageData(superAdmin, allRequest, all)
  await compareImageData(superAdmin, onlyQuestionRequest, onlyQuestion)
  const empty = await (await response(`/activities/${otherId}/registrations/export-image-data`, 200, operator, cancelledRequest)).json()
  assert.deepEqual(empty, { filenameStem: `YJD-3 对照场次 ${stamp}-报名名单`, headers: ['报名状态', '会员编号'], rows: [] })
  const [[unchanged]] = await db.execute('SELECT COUNT(*) total FROM registrations WHERE activity_id=?', [activityId])
  assert.equal(unchanged.total, activeCount + 1)

  if (process.argv.includes('--keep-fixture')) {
    const output = new URL(`../../../.codex-runtime-logs/yjd3-export-${stamp}/`, import.meta.url)
    await mkdir(output, { recursive: true })
    await writeFile(new URL('http-export.xlsx', output), bytes, { flag: 'wx' })
    await writeFile(new URL('http-export-image-data.json', output), JSON.stringify(activeImageData), { flag: 'wx' })
    await writeFile(new URL('browser-fixture.json', output), JSON.stringify({ activityId, otherId, activityTitle, selectedStatus: '有效报名',
      expectedRows: activeCount, expectedHttpLabels: expectedLabels,
      expectedBrowserLabels: responseOptions.columns.filter(({ key }) => columns.includes(key)).map(({ label }) => label),
      expectedFirstMemberNumber: memberNumber(activeCount), expectedLastMemberNumber: memberNumber(1), wrappedAnswer,
      columns, route: `/activities/${activityId}/registrations`,
      operator: accounts.operator, basic: accounts.basic }, null, 2), { flag: 'wx' })
    console.log(`Browser fixture: ${fileURLToPath(output)}`)
    keepFixture = true
  }
  console.log(`PASS: ${requests} HTTP checks, ${activeCount} matching rows, three roles, and identical Excel and image data`)
} finally {
  try {
    await app?.close()
    await db.rollback()
    if (keepFixture) {
      await db.execute("UPDATE admin_accounts SET status='disabled' WHERE id=?", [accounts.super.id])
      await db.execute('UPDATE admin_sessions SET revoked_at=UTC_TIMESTAMP(3) WHERE admin_account_id=?', [accounts.super.id])
    } else {
      await db.execute('DELETE a FROM registration_answers a JOIN registrations r ON r.id=a.registration_id WHERE r.activity_id IN (?,?)', [activityId, otherId])
      await db.execute('DELETE FROM activities WHERE id IN (?,?,?)', [activityId, otherId, draftId])
      for (const id of accountIds) {
        await db.execute('DELETE FROM admin_sessions WHERE admin_account_id=?', [id])
        await db.execute('DELETE FROM admin_credentials WHERE admin_account_id=?', [id])
        await db.execute('DELETE FROM admin_accounts WHERE id=?', [id])
      }
      for (const id of memberIds) await db.execute('DELETE FROM members WHERE id=?', [id])
      await db.execute('DELETE FROM communities WHERE id=?', [communityId])
    }
  } finally { await db.end() }
}
