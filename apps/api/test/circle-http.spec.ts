import 'reflect-metadata'
import type { AddressInfo } from 'node:net'
import { ValidationPipe, type INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { CircleController } from '../src/circle/controller.js'
import { AdminCircleController } from '../src/admin/circle-controller.js'
import { CircleService } from '../src/circle/service.js'
import { AdminService } from '../src/admin/service.js'
import { FlowDatabase, SafeExceptionFilter } from '../src/flow/common.js'
describe('circle HTTP DTOs and administrator authorization without a database', () => {
  let app: INestApplication, base: string
  const circle = { recordView: vi.fn(async () => ({ ok: true })), readers: vi.fn(async () => ({ items: [], total: 0, hasMore: false })), list: vi.fn(async () => ({ items: [], hasMore: false })), save: vi.fn(async () => ({ id: randomUUID() })), intent: vi.fn(async () => ({ ok: true })), comment: vi.fn(async () => ({ id: randomUUID() })), comments: vi.fn(async () => ({ items: [], hasMore: false, nextOffset: 0 })) }
  const inbox = vi.fn(async () => ({ items: [], total: 22, hasMore: false }))
  const intents = vi.fn(async () => ({ items: [], nextOffset: 20, hasMore: false }))
  const accessed = vi.fn(() => { throw new Error('Database access forbidden in this test') })
  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [CircleController, AdminCircleController], providers: [AdminService,
      { provide: CircleService, useValue: { ...circle, inbox, intents } }, { provide: FlowDatabase, useValue: { get db() { return accessed() } } }] }).compile()
    app = module.createNestApplication(); app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })); app.useGlobalFilters(new SafeExceptionFilter())
    await app.listen(0, '127.0.0.1'); base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`
  })
  afterAll(async () => { await app.close() })
  it('allows anonymous public browsing and transforms pagination', async () => {
    const response = await fetch(base + '/circle/posts?offset=20&limit=5&category=store')
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ items: [], hasMore: false })
    expect(circle.list).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 20, limit: 5, category: 'store' }), undefined)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
  it.each(['/circle/posts?limit=101', '/circle/posts?offset=-1', '/circle/posts?category=unknown', '/circle/posts?following=yes'])('rejects invalid query %s', async path => {
    expect((await fetch(base + path)).status).toBe(400)
  })
  it('returns the unread total with bounded inbox pagination', async () => {
    const headers = { authorization: 'Bearer session' }
    expect((await fetch(base + '/circle/inbox?limit=101', { headers })).status).toBe(400)
    expect(inbox).not.toHaveBeenCalled()
    const response = await fetch(base + '/circle/inbox?offset=22&limit=2', { headers })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ items: [], total: 22, hasMore: false })
    expect(inbox).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 22, limit: 2 }), 'Bearer session')
  })
  it('validates the intent target and forwards it only with the requested post', async () => {
    const headers = { authorization: 'Bearer session' }
    const id = randomUUID(), intentId = randomUUID()
    expect((await fetch(base + '/circle/posts/' + id + '/intents?intentId=bad', { headers })).status).toBe(400)
    expect(intents).not.toHaveBeenCalled()
    expect((await fetch(base + '/circle/posts/' + id + '/intents?intentId=' + intentId, { headers })).status).toBe(200)
    expect(intents).toHaveBeenLastCalledWith(id, expect.objectContaining({ intentId }), 'Bearer session')
  })
  it('forwards the account and predicate for the followed-members feed', async () => {
    const headers = { authorization: 'Bearer session' }
    expect((await fetch(base + '/circle/posts?following=true&category=store', { headers })).status).toBe(200)
    expect(circle.list).toHaveBeenLastCalledWith(expect.objectContaining({ following: 'true', category: 'store' }), 'Bearer session')
  })
  it('validates comment target and author boundaries', async () => {
    const headers = { 'content-type': 'application/json', authorization: 'Bearer session' }
    const id = randomUUID(), parentId = randomUUID(), path = base + '/circle/posts/' + id + '/comments'
    for (const body of [{ body: ' ' }, { body: '回复', parentId: 'bad' }, { body: '评论', authorMemberId: randomUUID() }]) {
      expect((await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) })).status).toBe(400)
    }
    expect((await fetch(path + '?commentId=bad')).status).toBe(400)
    expect((await fetch(path + '?commentId=' + parentId)).status).toBe(200)
    expect(circle.comments).toHaveBeenLastCalledWith(id, expect.objectContaining({ commentId: parentId }))
    expect((await fetch(path, { method: 'POST', headers, body: JSON.stringify({ body: '回复', parentId }) })).status).toBe(200)
    expect(circle.comment).toHaveBeenLastCalledWith(id, expect.objectContaining({ parentId }), 'Bearer session')
  })
  it('rejects external URLs, seven images and unexpected fields before service calls', async () => {
    const body = { requestId: randomUUID(), category: 'service', title: '服务', body: '内容', imageIds: [] }
    for (const fields of [{ imageIds: ['https://external/image.png'] }, { imageIds: Array.from({ length: 7 }, () => randomUUID()) }, { officialStore: true }]) {
      const response = await fetch(base + '/circle/posts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, ...fields }) })
      expect(response.status).toBe(400)
    }
    expect(circle.save).not.toHaveBeenCalled()
  })
  it('accepts a view UUID only and forwards reader identity and pagination', async () => {
    const path = base + '/circle/posts/' + randomUUID(), eventId = randomUUID()
    const submit = (body: object) => fetch(path + '/views', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect((await submit({ eventId: 'bad' })).status).toBe(400)
    expect((await submit({ eventId, memberId: randomUUID() })).status).toBe(400)
    expect(circle.recordView).not.toHaveBeenCalled()
    expect((await submit({ eventId })).status).toBe(200)
    expect((await fetch(path + '/readers?offset=2&limit=1', { headers: { authorization: 'Bearer session' } })).status).toBe(200)
    expect(circle.readers).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ offset: 2, limit: 1 }), 'Bearer session')
  })
  it('requires explicit phone and request identifier for intent submission', async () => {
    const response = await fetch(base + '/circle/posts/' + randomUUID() + '/intents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(response.status).toBe(400); expect(circle.intent).not.toHaveBeenCalled()
  })
  it('rejects anonymous and member-token admin reads/writes without database access', async () => {
    for (const authorization of ['', 'Bearer member-token']) for (const method of ['GET', 'POST']) {
      const path = '/admin/circle/posts' + (method === 'POST' ? '/' + randomUUID() + '/remove' : '')
      const response = await fetch(base + path, { method, headers: { authorization, 'content-type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify({ reason: '原因' }) } : {}) })
      expect(response.status).toBe(401)
    }
    expect(accessed).not.toHaveBeenCalled()
  })
})
