import 'reflect-metadata'
import type { AddressInfo } from 'node:net'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { AdminAccountDto } from '../src/admin/dto.js'
import { csrfFor } from '../src/admin/security.js'
import { AppModule } from '../src/app.module.js'
import { FlowDatabase } from '../src/flow/common.js'

const origin = 'https://admin.example.test'
const token = 'a'.repeat(64)
const headers = { Cookie: 'huiju_admin_session=' + token, Origin: origin, 'X-CSRF-Token': csrfFor(token), 'Content-Type': 'application/json' }
const adminId = '987d17d9-4ce7-4892-8e63-9b22248c151e'
const targetId = 'eb6d671f-b6e4-46a2-b7c8-a979c8425e4d'
const activityId = '69ab974a-74f8-4d12-a670-c2438fce19f2'
const start = new Date('2026-12-09T00:00:00Z')
const end = new Date('2026-12-09T02:00:00Z')
const account = { id: adminId, displayName: '后台验收', status: 'active', createdAt: start }
const credential = (role: AdminAccountDto['role']) => ({ username: 'verifier', role })

let app: INestApplication, base: string
let reads: unknown[][] = []
const selected: unknown[] = []
const written: unknown[] = []
function select(fields?: unknown) {
  if (!reads.length) throw new Error('Unexpected database read')
  selected.push(fields)
  const rows = reads.shift()
  const chain = {
    from: () => chain, innerJoin: () => chain, where: () => chain, for: () => chain,
    orderBy: () => chain, limit: () => chain, offset: () => chain, groupBy: () => chain, getSQL: () => sql`select 1`,
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(rows).then(resolve),
  }
  return chain
}
const tx = {
  select,
  update: () => ({ set: (value: unknown) => { written.push(value); return { where: () => undefined } } }),
  insert: () => ({ values: (value: unknown) => { written.push(value) } }),
}
function auth(role: AdminAccountDto['role'], ...queries: unknown[][]) {
  selected.length = 0
  written.length = 0
  reads = [[{ id: 'session', adminAccountId: adminId }], [{ account, credential: credential(role) }], [{ id: 'session' }], ...queries]
}
const send = (path: string, method = 'GET', body?: unknown) => fetch(base + '/api/v1/admin' + path, { headers, method, body: body === undefined ? undefined : JSON.stringify(body) })

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(FlowDatabase).useValue({ db: { transaction: (work: (value: typeof tx) => unknown) => work(tx) } })
    .compile()
  app = module.createNestApplication({ logger: false })
  app.setGlobalPrefix('api/v1')
  await app.listen(0, '127.0.0.1')
  base = 'http://127.0.0.1:' + (app.getHttpServer().address() as AddressInfo).port
})
afterAll(async () => { await app?.close() })
afterEach(() => vi.unstubAllEnvs())

it('allows a basic session and returns only approved summary fields', async () => {
  auth('basic')
  const session = await send('/auth/session')
  expect(session.status).toBe(200)
  expect(await session.json()).toMatchObject({ account: { role: 'basic' } })
  const row = {
    id: activityId, title: '汇总活动', startsAt: start, endsAt: end, lifecycle: 'published', moderation: 'normal',
    registrationCount: 7, memberId: 'private', contactPhone: 'private', answers: ['private'],
  }
  auth('basic', [row, { ...row, id: targetId }], [{ activityId, total: 3 }])
  const summary = await send('/activities/summary?limit=1')
  expect(summary.status).toBe(200)
  expect(await summary.json()).toEqual({ items: [{ id: activityId, title: row.title, status: 'published',
    startsAt: start.toISOString(), endsAt: end.toISOString(), registrationCount: 7, attendanceCount: 3 }], hasMore: true })
  expect(Object.keys(selected[3] as Record<string, unknown>).sort()).toEqual(['endsAt','id','lifecycle','moderation','registrationCount','startsAt','title'])
  expect(Object.keys(selected[4] as Record<string, unknown>).sort()).toEqual(['activityId','total'])
  expect(written).toEqual([])
})

it('denies basic direct sensitive requests before touching business data', async () => {
  vi.stubEnv('ADMIN_ORIGIN', origin)
  const paths = [
    '/activities', '/activities/' + activityId, '/activities/' + activityId + '/report', '/activities/' + activityId + '/registrations',
    '/activities/' + activityId + '/operations', '/members', '/members/' + targetId, '/accounts', '/platform/content', '/platform/brand',
    '/advertising/ads', '/circle/posts', '/membership-fees/organizations', '/membership-applications/access',
    '/membership-applications/organizations/test', '/membership-applications/organizations/test/' + targetId + '/proof',
  ]
  for (const path of paths) {
    auth('basic')
    expect((await send(path)).status, path).toBe(403)
    expect(selected).toHaveLength(3)
    expect(written).toEqual([])
  }
  for (const [path, method, body] of [
    ['/activities/' + activityId + '/remove', 'POST', { reason: '合成验收' }],
    ['/membership-applications/organizations/test/' + targetId + '/approve', 'POST', {}],
    ['/accounts/' + targetId + '/role', 'PUT', { role: 'operator' }],
  ] as const) {
    auth('basic')
    expect((await send(path, method, body)).status, path).toBe(403)
    expect(selected).toHaveLength(3)
    expect(written).toEqual([])
  }
})

it('preserves regular and super access and blocks creation or modification of a super administrator', async () => {
  vi.stubEnv('ADMIN_ORIGIN', origin)
  auth('operator', [{ value: 0 }], [])
  expect((await send('/activities')).status).toBe(200)
  auth('super_admin', [], [])
  expect((await send('/membership-applications/organizations')).status).toBe(200)
  auth('super_admin')
  expect((await send('/accounts', 'POST', { username: 'irrelevant', displayName: '验收', temporaryPassword: 'example-123456', role: 'super_admin' })).status).toBe(400)
  expect((await send('/accounts/' + targetId + '/role', 'PUT', { role: 'super_admin' })).status).toBe(400)
  expect(written).toEqual([])
  auth('super_admin', [{ account: { ...account, id: targetId }, credential: credential('super_admin') }])
  expect((await send('/accounts/' + targetId + '/role', 'PUT', { role: 'basic' })).status).toBe(403)
  expect(written).toEqual([])
  auth('super_admin', [{ account: { ...account, id: targetId }, credential: credential('operator') }])
  const changed = await send('/accounts/' + targetId + '/role', 'PUT', { role: 'basic' })
  expect(changed.status).toBe(200)
  expect(await changed.json()).toMatchObject({ id: targetId, role: 'basic' })
  expect(written).toEqual([{ role: 'basic' }, { expiresAt: expect.any(Date) }, { revokedAt: expect.any(Date) }, expect.objectContaining({ action: 'change_role', targetId })])
})
