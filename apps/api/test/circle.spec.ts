import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import { drizzle } from 'drizzle-orm/mysql2'
import type { Connection } from 'mysql2/promise'
import { describe, expect, it, vi } from 'vitest'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { CircleService, postValues, postState, type CircleTx } from '../src/circle/service.js'
import { CircleWriteInput, CircleIntentInput, CircleQuery } from '../src/circle/dto.js'
import { FlowDatabase } from '../src/flow/common.js'
import { IdentityService } from '../src/flow/identity.js'
import { circlePosts, circleIntents, circleOperations } from '../src/database/schema/circle.js'
import { circleComments, circleInboxItems } from '../src/database/schema/circle-interactions.js'
import type { SQL } from 'drizzle-orm'

const author = { id: randomUUID(), boundPhone: '19900000001', displayName: '学友', avatarUrl: '/avatar.png', avatarSetByUser: true, nameSetByUser: true }
const viewer = { ...author, id: randomUUID() }
const input = (): CircleWriteInput => ({ requestId: randomUUID(), category: 'park', subtype: 'rent', title: ' 空间出租 ', body: ' 完整正文 ', imageIds: [] })
const post = () => ({ id: randomUUID(), authorId: author.id, requestId: randomUUID(), category: 'park', subtype: 'rent', title: '空间出租', body: '完整正文',
  location: '园区东侧', area: '120㎡', price: '5000元/月', validUntil: null, storeName: null, lifecycle: 'open', moderation: 'normal', removalReason: null,
  createdAt: new Date('2026-09-30'), updatedAt: new Date('2026-09-30') })
function fixture(results: unknown[][] = [], user: typeof author | undefined | null = author) {
  const filters: SQL[] = [], calls: { method: string; args: unknown[] }[] = [], writes: { table: unknown; values: unknown }[] = []
  const tx = {
    select: vi.fn(() => {
      const query: Record<string, unknown> = {}
      for (const method of ['from', 'innerJoin', 'leftJoin', 'groupBy', 'as', 'orderBy', 'limit', 'offset', 'for']) query[method] = (...args: unknown[]) => { calls.push({ method, args }); return query }
      query.where = (filter: SQL) => { filters.push(filter); return query }
      query.then = (resolve: (rows: unknown[]) => unknown) => { if (!results.length) throw new Error('Unexpected query'); return Promise.resolve(results.shift()!).then(resolve) }
      return query
    }),
    insert: vi.fn((table: unknown) => ({ values: async (values: unknown) => { writes.push({ table, values }) } })),
    update: vi.fn((table: unknown) => ({ set: (values: unknown) => ({ where: async () => { writes.push({ table, values }) } }) })),
    delete: vi.fn((table: unknown) => ({ where: async () => { writes.push({ table, values: 'delete' }) } })),
  } as unknown as CircleTx
  const transaction = vi.fn(async (callback: (tx: CircleTx) => Promise<unknown>) => callback(tx))
  const require = vi.fn(async (_header?: string, optional = false) => {
    if (!user && !optional) throw new Error('请先登录')
    return user
  })
  const service = new CircleService({ db: { ...tx, transaction } } as unknown as FlowDatabase, { require } as unknown as IdentityService)
  return { service, tx, results, writes, calls, filters, require, transaction }
}
describe('circle input and ownership rules', () => {
  it('normalizes required fields and keeps optional blank fields absent', () => {
    expect(postValues({ ...input(), location: ' ', area: '' })).toMatchObject({ title: '空间出租', body: '完整正文', location: null, area: null })
    expect(postValues({ ...input(), category: 'operation', area: '忽略' })).toMatchObject({ subtype: null, area: null, price: null })
  })
  it.each([{ title: ' ' }, { body: '\n' }, { subtype: null }, { validUntil: '2026-02-30' }, { validUntil: 'xxxx' }])('rejects incomplete fields: %j', change => {
    expect(() => postValues({ ...input(), ...change } as CircleWriteInput)).toThrow()
  })
  it('requires store name without introducing official-store fields', () => {
    expect(() => postValues({ ...input(), category: 'store' })).toThrow('门店名称')
    expect(postValues({ ...input(), category: 'store', storeName: ' 门店 ' })).toMatchObject({ storeName: '门店', subtype: null })
  })
  it('validates six own image IDs, phone format and bounded pagination at protocol boundary', async () => {
    for (const patch of [{ imageIds: Array.from({ length: 7 }, () => randomUUID()) }, { imageIds: [randomUUID(), 'https://external/image'] }, { title: ' ' }]) {
      expect((await validate(plainToInstance(CircleWriteInput, { ...input(), ...patch }))).length).toBeGreaterThan(0)
    }
    expect(await validate(plainToInstance(CircleWriteInput, input()))).toEqual([])
    expect((await validate(plainToInstance(CircleIntentInput, { requestId: randomUUID(), phone: 'private text' }))).length).toBeGreaterThan(0)
    for (const query of [{ limit: 101 }, { offset: -1 }, { category: 'unknown' }]) expect((await validate(plainToInstance(CircleQuery, query))).length).toBeGreaterThan(0)
  })
  it('gives moderation precedence without changing the ended lifecycle', () => {
    expect(postState({ moderation: 'removed', lifecycle: 'ended' })).toBe('removed')
    expect(postState({ moderation: 'normal', lifecycle: 'ended' })).toBe('ended')
  })
})
describe('circle service with query-result substitute', () => {
  it('redacts removed public details and does not query author or attachments', async () => {
    const p = { ...post(), moderation: 'removed' }, f = fixture([[p]], null)
    const result = await f.service.detail(p.id)
    expect(result).toMatchObject({ title: '内容已下架', body: '', images: [], author: null, removalReason: null, state: 'removed' })
    expect(JSON.stringify(result)).not.toContain(p.location)
    expect(f.tx.select).toHaveBeenCalledTimes(1)
  })
  it('rejects another member before exposing manage details or intent contacts', async () => {
    const p = post()
    for (const action of ['detail', 'intents'] as const) {
      const f = fixture([[p]], viewer)
      await expect(action === 'detail' ? f.service.detail(p.id, 'token', true) : f.service.intents(p.id, { offset: 0, limit: 20 }, 'token')).rejects.toThrow('仅发布者')
      expect(f.tx.select).toHaveBeenCalledTimes(1)
    }
  })
  it('does not expose phone fields in public details', async () => {
    const p = post(), f = fixture([[p], [], [{ id: author.id, displayName: author.displayName, avatarUrl: author.avatarUrl }], []], viewer)
    expect(JSON.stringify(await f.service.detail(p.id, 'token'))).not.toMatch(/phone|boundPhone|19900000001/)
  })
  it('skips reads from the author, an anonymous visitor, an incomplete profile, and a removed post', async () => {
    const p = post()
    for (const [state, user] of [[p, null], [p, author], [p, { ...viewer, avatarSetByUser: false }], [{ ...p, moderation: 'removed' }, viewer]] as const) {
      const f = fixture([[state]], user)
      expect(await f.service.recordView(p.id, { eventId: randomUUID() })).toEqual({ ok: true })
      expect(f.tx.insert).not.toHaveBeenCalled()
    }
  })
  it('discloses read frequency and latest read time only to the author', async () => {
    const p = post(), lastRead = new Date('2026-11-14T04:00:00Z')
    const reader = { memberId: viewer.id, avatarUrl: viewer.avatarUrl, displayName: viewer.displayName }
    for (const user of [null, viewer, author]) {
      const f = fixture([[p], [{ total: 1 }], [{ ...reader, readCount: 3, lastRead }]], user)
      const expected = user === author ? { ...reader, readCount: 3, lastReadAt: lastRead.toISOString() } : reader
      expect(await f.service.readers(p.id, { offset: 0, limit: 20 })).toEqual({ items: [expected], total: 1, hasMore: false })
    }
  })
  it('rejects incomplete profiles before writes', async () => {
    const f = fixture([[{ ...author, avatarSetByUser: false }]])
    await expect(f.service.save(input(), 'token')).rejects.toThrow('绑定手机号')
    expect(f.writes).toEqual([])
  })
  it('rejects images belonging to another uploader and propagates transaction failure', async () => {
    const p = post(), f = fixture([[author], [], [{ id: randomUUID(), ownerId: viewer.id }]])
    await expect(f.service.save({ ...input(), imageIds: [randomUUID()] }, 'token')).rejects.toThrow('本人上传')
    expect(f.transaction).toHaveBeenCalledTimes(1)
    expect(f.writes.filter(w => w.table === circlePosts)).toHaveLength(1)
    expect(p.authorId).toBe(author.id)
  })
  it.each(['ended', 'removed'])('rejects new intent after %s under a post row lock', async state => {
    const p = { ...post(), lifecycle: state === 'ended' ? 'ended' : 'open', moderation: state === 'removed' ? 'removed' : 'normal' }
    const f = fixture([[viewer], [p], []], viewer)
    await expect(f.service.intent(p.id, { phone: '13800000000', requestId: randomUUID() }, 'token')).rejects.toThrow('不再接收')
    expect(f.writes).toEqual([])
    expect(f.calls.filter(c => c.method === 'for')).toHaveLength(2)
  })
  it('returns acknowledged retries without creating duplicate intents even after removal', async () => {
    const p = { ...post(), moderation: 'removed' }, f = fixture([[viewer], [p], [{ id: randomUUID() }]], viewer)
    expect(await f.service.intent(p.id, { phone: '13800000000', requestId: randomUUID() }, 'token')).toEqual({ ok: true })
    expect(f.writes).toEqual([])
  })
  it('stores only the explicitly supplied phone, not the bound phone', async () => {
    const p = post(), f = fixture([[viewer], [p], []], viewer)
    await f.service.intent(p.id, { phone: '13800000000', requestId: randomUUID() }, 'token')
    expect(f.writes[0]).toMatchObject({ table: circleIntents, values: { phone: '13800000000', memberId: viewer.id, postId: p.id } })
    expect(f.writes[1]).toMatchObject({ table: circleInboxItems, values: { kind: 'intent', recipientMemberId: author.id, postId: p.id, intentId: (f.writes[0].values as { id: string }).id } })
  })
  it('writes a comment and its unread notification together and deduplicates retries', async () => {
    const p = post(), requestId = randomUUID()
    const f = fixture([[viewer], [p], []], viewer)
    const item = await f.service.comment(p.id, { body: ' 一起交流 ', requestId }, 'token')
    expect(f.writes).toEqual([
      expect.objectContaining({ table: circleComments, values: expect.objectContaining({ id: item.id, authorMemberId: viewer.id, body: '一起交流' }) }),
      expect.objectContaining({ table: circleInboxItems, values: expect.objectContaining({ commentId: item.id, recipientMemberId: author.id, kind: 'comment' }) }),
    ])
    f.results.push([viewer], [p], [f.writes[0].values])
    expect(await f.service.comment(p.id, { body: '一起交流', requestId }, 'token')).toEqual(item)
    expect(f.writes).toHaveLength(2)
  })
  it('notifies the replied-to author and rejects a missing or cross-post parent', async () => {
    const p = post(), parentId = randomUUID(), requestId = randomUUID()
    const parent = { authorMemberId: randomUUID(), displayName: '商友甲' }
    const f = fixture([[viewer], [p], [], [parent]], viewer)
    const item = await f.service.comment(p.id, { body: '你好', parentId, requestId })
    expect(item).toMatchObject({ parentId, replyToDisplayName: parent.displayName })
    expect(f.writes[1]).toMatchObject({ table: circleInboxItems, values: { recipientMemberId: parent.authorMemberId, kind: 'reply' } })
    f.results.push([viewer], [p], [f.writes[0].values], [parent])
    expect(await f.service.comment(p.id, { body: '你好', parentId, requestId })).toEqual(item)
    expect(f.writes).toHaveLength(2)
    const denied = fixture([[viewer], [p], [], []], viewer)
    await expect(denied.service.comment(p.id, { body: '你好', parentId })).rejects.toThrow('回复目标不存在')
    expect(denied.writes).toEqual([])
    expect(new MySqlDialect().sqlToQuery(denied.filters[3]!).params).toContain(p.id)
  })
  it('locates a later comment page, and does not treat reading the post or comment as marking the inbox', async () => {
    const p = post(), comment = { id: randomUUID(), body: '你好', parentId: randomUUID(), createdAt: new Date() }
    const f = fixture([[p], [comment], [{ before: 41 }], [{ comment, author, replyToDisplayName: '商友甲' }]], viewer)
    const page = await f.service.comments(p.id, { offset: 0, limit: 20, commentId: comment.id })
    expect(f.calls).toContainEqual({ method: 'offset', args: [40] })
    expect(page).toMatchObject({ items: [{ id: comment.id, parentId: comment.parentId, replyToDisplayName: '商友甲' }], hasMore: false, nextOffset: 41 })
    expect(f.writes).toEqual([])
  })
  it('counts and pages unread notices across both sources with global SQL ordering', async () => {
    const id = randomUUID(), p = post(), requestId = randomUUID(), intentId = randomUUID()
    const query = vi.fn()
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[[23]], []])
      .mockResolvedValueOnce([[
        [requestId, 'friend_request', null, null, null, '商友甲', '2026-11-11 00:00:00.000'],
        [id, 'intent', p.id, null, intentId, p.title, '2026-11-10 00:00:00.000'],
      ], []])
      .mockResolvedValueOnce([[], []])
    const db = drizzle({ client: { query } as unknown as Connection })
    const service = new CircleService({ db } as FlowDatabase, { require: async () => viewer } as unknown as IdentityService)
    expect(await service.inbox({ offset: 20, limit: 2 }, 'token')).toEqual({ total: 23, hasMore: true, items: [
      { id: requestId, kind: 'friend_request', summary: '商友甲' },
      { id, kind: 'intent', postId: p.id, intentId, summary: p.title },
    ] })
    const [[countQuery, countParams], [pageQuery, pageParams]] = query.mock.calls.slice(1, 3)
    expect(countQuery.sql.replaceAll('\n', ' ')).toMatch(/count\(\*\).*union all.*\x60unread\x60/i)
    expect(pageQuery.sql.replaceAll('\n', ' ')).toMatch(/union all.*order by .*\x60created_at\x60 desc, .*\x60id\x60 desc, .*\x60kind\x60 desc limit \? offset \?/i)
    expect(pageParams).toEqual([...countParams, 2, 20])
    expect(countParams).toEqual([viewer.id, viewer.id, 'normal', 'intent', viewer.id, viewer.id, 'pending'])
    expect(query).toHaveBeenCalledTimes(4)
  })
  it('keeps read mutations scoped to the recipient', async () => {
    const id = randomUUID(), f = fixture([[{ id }]], viewer)
    expect(f.writes).toEqual([])
    await expect(f.service.readInbox(id, 'token')).resolves.toEqual({ ok: true })
    expect(new MySqlDialect().sqlToQuery(f.filters[0]!).params).toEqual([id, viewer.id, viewer.id])
    const denied = fixture([[]], author)
    await expect(denied.service.readInbox(id, 'token')).rejects.toThrow('消息不存在')
    expect(denied.writes).toEqual([])
  })
  it('rechecks a changed profile inside the intent transaction before locking or writing the post', async () => {
    const f = fixture([[{ ...viewer, nameSetByUser: false }]], viewer)
    await expect(f.service.intent(randomUUID(), { phone: '13800000000', requestId: randomUUID() }, 'token')).rejects.toThrow('绑定手机号')
    expect(f.tx.select).toHaveBeenCalledTimes(1)
    expect(f.calls.filter(c => c.method === 'for')).toEqual([{ method: 'for', args: ['update'] }])
    expect(f.writes).toEqual([])
  })
  it.each(['ended', 'removed'])('preserves author-only historical contacts after %s', async state => {
    const p = { ...post(), lifecycle: state === 'ended' ? 'ended' : 'open', moderation: state === 'removed' ? 'removed' : 'normal' }
    const rows = [{ intent: { id: randomUUID(), phone: '13800000000', createdAt: new Date() }, member: { id: viewer.id, displayName: '访客', avatarUrl: null } }]
    const own = fixture([[p], rows])
    expect((await own.service.intents(p.id, { limit: 20, offset: 0 }, 'token')).items[0]!.phone).toBe('13800000000')
    const other = fixture([[p]], viewer)
    await expect(other.service.intents(p.id, { limit: 20, offset: 0 }, 'token')).rejects.toThrow('仅发布者')
    expect(other.tx.select).toHaveBeenCalledTimes(1)
    const anonymous = fixture([], null)
    await expect(anonymous.service.intents(p.id, { limit: 20, offset: 0 })).rejects.toThrow('请先登录')
    expect(anonymous.tx.select).not.toHaveBeenCalled()
  })
  it('locates an addressed intent for its author without marking it read', async () => {
    const p = post(), intent = { id: randomUUID(), phone: '13800000000', createdAt: new Date() }
    const rows = [{ intent, member: { id: viewer.id, displayName: '商友甲', avatarUrl: null } }]
    const own = fixture([[p], [intent], [{ before: 25 }], rows])
    const query = { limit: 20, offset: 0, intentId: intent.id }
    expect(await own.service.intents(p.id, query, 'token')).toMatchObject({
      items: [{ id: intent.id }], hasMore: false, nextOffset: 21,
    })
    expect(own.calls).toContainEqual({ method: 'offset', args: [20] })
    expect(new MySqlDialect().sqlToQuery(own.filters[1]!).params).toEqual([p.id, intent.id])
    expect(own.writes).toEqual([])
    const absent = fixture([[p], []])
    await expect(absent.service.intents(p.id, query, 'token')).rejects.toThrow('合作意向不存在')
    expect(absent.writes).toEqual([])
    const denied = fixture([[p]], viewer)
    await expect(denied.service.intents(p.id, query, 'token')).rejects.toThrow('仅发布者')
    expect(denied.tx.select).toHaveBeenCalledTimes(1)
    expect(denied.writes).toEqual([])
  })
  it('acknowledges a create retry without overwriting the existing post or its images', async () => {
    const p = post(), f = fixture([[author], [p], [p], [], [{ id: author.id, displayName: '作者', avatarUrl: null }], []])
    const result = await f.service.save({ ...input(), requestId: p.requestId, title: '重试时已更改的标题', imageIds: [randomUUID()] }, 'token')
    expect(result).toMatchObject({ id: p.id, title: p.title })
    expect(f.writes).toEqual([])
  })
  it('ends only an owned open post and makes the repeated action a no-op', async () => {
    const p = post(), f = fixture([[p], [{ ...p, lifecycle: 'ended' }]])
    expect(await f.service.end(p.id, 'token')).toEqual({ ok: true })
    expect(await f.service.end(p.id, 'token')).toEqual({ ok: true })
    expect(f.writes).toHaveLength(1)
    expect(f.writes[0]).toMatchObject({ table: circlePosts, values: { lifecycle: 'ended' } })
    const other = fixture([[p]], viewer)
    await expect(other.service.end(p.id, 'token')).rejects.toThrow('仅发布者')
    expect(other.writes).toEqual([])
  })
  it('rejects author editing an ended public post or ending a removed post', async () => {
    const p = post(), ended = fixture([[author], [{ ...p, lifecycle: 'ended' }]])
    await expect(ended.service.save(input(), 'token', p.id)).rejects.toThrow('已结束')
    expect(ended.writes).toEqual([])
    const removed = fixture([[{ ...p, moderation: 'removed' }]])
    await expect(removed.service.end(p.id, 'token')).rejects.toThrow('下架帖子不能主动结束')
    expect(removed.writes).toEqual([])
  })
  it('does not reopen a removed post when its author edits', async () => {
    const p = { ...post(), moderation: 'removed' }, f = fixture([[author], [p], [p], [{ id: author.id, displayName: '作者', avatarUrl: null }], []])
    await f.service.save(input(), 'token', p.id)
    const write = f.writes.find(w => w.table === circlePosts)!.values
    expect(write).not.toHaveProperty('moderation')
    expect(write).not.toHaveProperty('lifecycle')
  })
  it('paginates owner-only intent records in stable order', async () => {
    const p = post(), f = fixture([[p], Array.from({ length: 3 }, (_, i) => ({ intent: { id: String(i), phone: '13800000000', createdAt: new Date() }, member: { id: viewer.id, displayName: '访客', avatarUrl: null } }))])
    const result = await f.service.intents(p.id, { limit: 2, offset: 2 }, 'token')
    expect(result.items).toHaveLength(2); expect(result.hasMore).toBe(true)
    expect(f.calls).toContainEqual({ method: 'limit', args: [3] }); expect(f.calls).toContainEqual({ method: 'offset', args: [2] })
    expect(f.calls.find(c => c.method === 'orderBy')!.args).toHaveLength(2)
  })
  it('filters public lists by moderation and category before paging', async () => {
    const f = fixture([[]])
    expect(await f.service.list({ category: 'service', offset: 20, limit: 20 })).toEqual({ items: [], hasMore: false })
    expect(new MySqlDialect().sqlToQuery(f.filters[0]!).params).toEqual(['normal', 'service'])
    expect(f.calls).toContainEqual({ method: 'offset', args: [20] })
  })
  it('restricts followed posts to the current account and applies the predicate before pagination', async () => {
    const query = vi.fn<(statement: { sql: string }, params?: unknown[]) => Promise<unknown[]>>(async () => [[], []])
    const db = drizzle({ client: { query } as unknown as Connection })
    const require = vi.fn(async () => viewer)
    const service = new CircleService({ db } as FlowDatabase, { require } as unknown as IdentityService)
    expect(await service.list({ category: 'operation', following: 'true', offset: 20, limit: 10 }, 'session')).toEqual({ items: [], hasMore: false })
    expect(require).toHaveBeenCalledExactlyOnceWith('session')
    const [statement, params] = query.mock.calls.find(([statement]) => statement.sql?.includes('member_follows'))!
    expect(statement.sql).toMatch(/exists .*member_follows.*follower_member_id.*target_member_id.*circle_posts.*author_id.*order by.*limit.*offset/i)
    expect(params).toEqual(['normal', 'operation', viewer.id, 11, 20])
  })
  it('requires a session and a complete profile before querying followed posts', async () => {
    const query = { category: 'all', following: 'true' as const, offset: 0, limit: 20 }
    const anonymous = fixture([], null)
    const incomplete = fixture([], { ...viewer, avatarSetByUser: false })
    await expect(anonymous.service.list(query)).rejects.toThrow('请先登录')
    await expect(incomplete.service.list(query, 'session')).rejects.toThrow('绑定手机号')
    expect(anonymous.transaction).not.toHaveBeenCalled()
    expect(incomplete.transaction).not.toHaveBeenCalled()
  })
  it('moderation requires a reason, changes only moderation and audits once', async () => {
    const p = { ...post(), lifecycle: 'ended' }, f = fixture([[p], [{ ...p, moderation: 'removed' }]])
    await expect(f.service.moderate(f.tx, p.id, 'remove', '  ', 'admin')).rejects.toThrow('操作原因')
    await f.service.moderate(f.tx, p.id, 'remove', '违规', 'admin')
    await f.service.moderate(f.tx, p.id, 'remove', '重复', 'admin')
    expect(f.writes).toHaveLength(2)
    expect(f.writes[0].values).not.toHaveProperty('lifecycle')
    expect(f.writes[1]).toMatchObject({ table: circleOperations, values: { action: 'remove', reason: '违规', adminId: 'admin' } })
  })
  it('restores moderation without reopening an ended post and audits only the first restoration', async () => {
    const p = { ...post(), lifecycle: 'ended', moderation: 'removed' }, f = fixture([[p], [{ ...p, moderation: 'normal' }]])
    await f.service.moderate(f.tx, p.id, 'restore', '复核通过', 'admin')
    await f.service.moderate(f.tx, p.id, 'restore', '重复复核', 'admin')
    expect(f.writes).toHaveLength(2)
    expect(f.writes[0]).toMatchObject({ table: circlePosts, values: { moderation: 'normal', removalReason: null } })
    expect(f.writes[0].values).not.toHaveProperty('lifecycle')
    expect(f.writes[1]).toMatchObject({ table: circleOperations, values: { action: 'restore', reason: '复核通过' } })
  })
})
