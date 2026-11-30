import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import type { FlowDatabase } from '../src/flow/common.js'
import { fail } from '../src/common/errors.js'
import { recommendationSearches } from '../src/database/schema/recommendations.js'
import { IdentityService } from '../src/flow/identity.js'
import { RecommendationCandidatesService, type RecommendationCandidate } from '../src/flow/recommendation-candidates.js'
import { RecommendationProvider, validateParsedSearch } from '../src/recommendations/provider.js'
import { RecommendationRecordsService } from '../src/recommendations/records.js'
import { ActivitySearchService } from '../src/recommendations/service.js'
import type { ParsedSearch, RankedCandidate } from '../src/recommendations/types.js'
import { recommendationRepository } from './recommendation-repository.js'

const parsed: ParsedSearch = { hard: {}, preferences: [], summary: '公开活动', clarify: null }
const candidate = (): RecommendationCandidate => ({ id: randomUUID(), title: '产业园交流会', description: '介绍产业园运营经验', location: '深圳产业园',
  startsAt: '2027-10-20T06:00:00.000Z', endsAt: '2027-10-20T08:00:00.000Z', feeType: 'free', feeAmountCents: null, coverUrl: '/public-cover' })
function fixture(length = 7) {
  const store = recommendationRepository(['member', 'other', 'third', 'fourth', 'fifth'])
  const records = new RecommendationRecordsService(store.database)
  const inventory = Array.from({ length }, candidate)
  const visible = new Map(inventory.map(item => [item.id, item]))
  const identity = { require: vi.fn(async (header = 'member') => ({ id: header, boundPhone: '13800000000', avatarUrl: '/avatar', displayName: '会员', avatarSetByUser: true, nameSetByUser: true })),
    recommendationProfile: vi.fn(async () => ({ resources: '私人资源字样', needs: '私人需求字样', hometown: '私人家乡字样', bio: '私人简介字样' })) }
  const candidates = { find: vi.fn(async () => inventory), available: vi.fn(async (_member: string, ids: string[]) => ids.flatMap(id => visible.has(id) ? [visible.get(id)!] : [])),
    registrationHistory: vi.fn(async () => [{ title: '私人报名历史字样', location: '历史活动地点' }]) }
  const reading = { recommendationHistory: vi.fn(async () => [{ title: '私人浏览历史字样', location: '浏览活动地点' }]) }
  const provider = { parse: vi.fn(async () => { expect(store.activeTransactions).toBe(0); return parsed }),
    rank: vi.fn(async (_messages: string[], _parsed: ParsedSearch, entries: RecommendationCandidate[]): Promise<RankedCandidate[]> => {
      expect(store.activeTransactions).toBe(0)
      return entries.map(item => ({ id: item.id, reason: '活动公开信息介绍产业园运营经验', preferenceDifferences: [] }))
    }) }
  const service = new ActivitySearchService(identity as unknown as IdentityService, records, candidates as unknown as RecommendationCandidatesService,
    provider as unknown as RecommendationProvider)
  return { service, store, records, inventory, visible, identity, candidates, reading, provider }
}
const input = () => ({ requestId: randomUUID(), messages: ['找个产业园活动'] })
afterEach(() => { vi.useRealTimers() })

describe('recommendation orchestration without database or real provider', () => {
  it('queries all public activities by default and applies registration eligibility only for bookable scope', async () => {
    const filters: SQL[] = []
    const query = {
      from: () => query, where: (sql: SQL) => { filters.push(sql); return query }, orderBy: () => query,
      limit: async () => [], then: (resolve: (value: unknown[]) => void) => resolve([]),
    }
    const service = new RecommendationCandidatesService({ db: { select: () => query } } as unknown as FlowDatabase)
    const member = randomUUID(), id = randomUUID()
    await service.find(member, parsed, 61, 'bookable')
    await service.find(member, parsed, 61, 'public')
    await service.available(member, [id], 'public')
    const [upcoming, ...publicQueries] = filters.map(filter => new MySqlDialect().sqlToQuery(filter))
    expect(upcoming!.sql).toMatch(/registration_deadline/)
    expect(upcoming!.sql).toContain('registration_scope')
    expect(upcoming!.sql).toContain('`community_members`.`community_id` = `activities`.`community_id`')
    expect(upcoming!.sql).toContain('registrations')
    expect(upcoming!.params).toContain(member)
    expect(publicQueries).toHaveLength(2)
    for (const { sql, params } of publicQueries) {
      expect(params).toEqual(expect.arrayContaining(['published', 'normal']))
      expect(sql).not.toMatch(/registrations|registration_scope|community_members|registration_deadline|active_registration_count|organizer_member_id|ends_at/)
      expect(params).not.toContain(member)
    }
    expect(publicQueries[1]!.params).toContain(id)
  })
  it('finds October events in November, retains historical scope on the next page and issues no registration source', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-12T02:20:00Z'))
    const f = fixture(4), request = { requestId: randomUUID(), messages: ['帮我找2026年十月份的活动'] }
    const october = { from: '2026-10-01T00:00:00+08:00', to: '2026-11-01T00:00:00+08:00', evidence: '2026年十月份' }
    f.provider.parse.mockResolvedValue(validateParsedSearch({ ...parsed, hard: { time: october } }, request.messages))
    for (const item of f.inventory) Object.assign(item, { startsAt: '2026-10-26T01:00:00Z', endsAt: '2026-10-27T12:00:00Z' })
    const first = await f.service.create(request)
    expect(first.items).toHaveLength(3)
    expect(f.candidates.find).toHaveBeenCalledWith('member', expect.anything(), expect.any(Number), 'public')
    const last = await f.service.page(first.searchId!, first.cursor!)
    expect(last.items.map(item => item.id)).toEqual([f.inventory[3].id])
    expect(f.candidates.available).toHaveBeenLastCalledWith('member', [f.inventory[3].id], 'public')
    f.visible.delete(f.inventory[0].id)
    await f.service.impressions(first.searchId!, [f.inventory[0].id])
    expect(await f.service.view(first.searchId!, f.inventory[0].id)).toEqual({ sourceToken: null })
  })
  it.each([
    ['找个活动', undefined],
    ['这个月', { from: '2026-11-01T00:00:00+08:00', to: '2026-12-01T00:00:00+08:00', evidence: '这个月' }],
    ['下个月', { from: '2026-12-01T00:00:00+08:00', to: '2027-01-01T00:00:00+08:00', evidence: '下个月' }],
  ] as const)('keeps the public default for %s', async (message, time) => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-12T02:20:00Z'))
    const f = fixture(0)
    f.provider.parse.mockResolvedValue(validateParsedSearch({ ...parsed, hard: { ...(time && { time }) } }, [message]))
    await f.service.create({ requestId: randomUUID(), messages: [message] })
    expect(f.candidates.find).toHaveBeenCalledWith('member', expect.anything(), expect.any(Number), 'public')
  })
  it.each([
    [['帮我找广州最近可以报名的活动'], 'bookable'],
    [['帮我找广州最近可以报名的活动', '最好免费'], 'bookable'],
    [['帮我找广州最近可以报名的活动', '不限制报名状态'], 'public'],
    [['帮我找 AI 相关的聚会', '上个月广州有哪些活动', '那这个月的广州活动呢'], 'public'],
  ] as const)('uses the current search and explicit registration filter for %j', async (messages, scope) => {
    const f = fixture()
    const results = await f.service.create({ requestId: randomUUID(), messages: [...messages] })
    expect(f.candidates.find).toHaveBeenCalledWith('member', expect.anything(), expect.any(Number), scope)
    expect(f.candidates.available).toHaveBeenLastCalledWith('member', expect.any(Array), scope)
    expect(results.conditions.includes('仅查可报名活动')).toBe(scope === 'bookable')
    if (messages.length === 3) expect(f.provider.parse).toHaveBeenCalledWith(messages.slice(1))
  })
  it('returns both ended and upcoming public events for this month without sending candidates to the model', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-18T08:54:00Z'))
    const f = fixture(3), messages = ['这个月广州有哪些活动']
    const month = { from: '2026-11-01T00:00:00+08:00', to: '2026-12-01T00:00:00+08:00', evidence: '这个月' }
    f.provider.parse.mockResolvedValue(validateParsedSearch({
      ...parsed, hard: { time: month, location: { value: '广州', evidence: '广州' } },
    }, messages))
    Object.assign(f.inventory[0], { title: '往期交流', location: '广州', startsAt: '2026-11-12T02:00:00Z', endsAt: '2026-11-12T04:00:00Z' })
    Object.assign(f.inventory[1], { title: '周末读书会', location: '广东省广州市', startsAt: '2026-11-22T02:00:00Z', endsAt: '2026-11-22T04:00:00Z' })
    Object.assign(f.inventory[2], { location: '深圳', startsAt: '2026-11-22T02:00:00Z' })
    const result = await f.service.create({ requestId: randomUUID(), messages })
    expect(result.items.map(item => item.title)).toEqual(['往期交流', '周末读书会'])
    expect(f.provider.rank).not.toHaveBeenCalled()
  })
  it('clarifies alternative themes without querying candidates, ranking or consuming a success', async () => {
    const f = fixture()
    const request = { requestId: randomUUID(), messages: ['商业或地产'] }
    f.provider.parse.mockResolvedValue(validateParsedSearch({ ...parsed, hard: { themes: [
      { value: '商业', evidence: '商业' }, { value: '地产', evidence: '地产' },
    ] } }, request.messages))
    const result = await f.service.create(request)
    expect(result).toMatchObject({ status: 'clarify', items: [], remainingToday: 10, conditions: ['待确认：任选条件'] })
    expect(result.question).toContain('任选')
    expect(f.candidates.find).not.toHaveBeenCalled()
    expect(f.provider.rank).not.toHaveBeenCalled()
  })
  it('allows a complete member and keeps profile/history out of provider arguments and result reasons', async () => {
    const f = fixture()
    const request = input(), result = await f.service.create(request)
    expect(result.items).toHaveLength(3)
    expect(result.remainingToday).toBe(9)
    expect(f.provider.parse).toHaveBeenCalledWith(request.messages)
    expect(f.identity.recommendationProfile).not.toHaveBeenCalled()
    expect(f.reading.recommendationHistory).not.toHaveBeenCalled()
    expect(f.candidates.registrationHistory).not.toHaveBeenCalled()
    expect(f.provider.rank).not.toHaveBeenCalled()
    expect(JSON.stringify(result)).not.toMatch(/私人|boundPhone|description|fingerprint|inputHash|cursorSecret/)
  })
  it.each((['create', 'page', 'impressions', 'view'] as const).flatMap(action => [
    { action, missing: { boundPhone: '' } }, { action, missing: { avatarUrl: '' } }, { action, missing: { displayName: '  ' } },
    { action, missing: { avatarSetByUser: false } }, { action, missing: { nameSetByUser: false } },
  ]))('rejects visitor $action with $missing before quota, model or record access', async ({ action, missing }) => {
    const f = fixture()
    f.identity.require.mockResolvedValueOnce({ id: 'member', boundPhone: '13800000000', avatarUrl: '/avatar', displayName: '游客', avatarSetByUser: true, nameSetByUser: true, ...missing })
    const reserve = vi.spyOn(f.records, 'reserve'), read = vi.spyOn(f.records, 'read')
    const impressions = vi.spyOn(f.records, 'impressions'), view = vi.spyOn(f.records, 'view')
    const id = randomUUID(), activityId = randomUUID()
    const call = action === 'create' ? f.service.create(input()) : action === 'page' ? f.service.page(id, undefined)
      : action === 'impressions' ? f.service.impressions(id, [activityId]) : f.service.view(id, activityId)
    await expect(call).rejects.toMatchObject({ status: 403, response: { code: 'PROFILE_INCOMPLETE' } })
    for (const spy of [reserve, read, impressions, view, f.provider.parse, f.provider.rank, f.candidates.find, f.candidates.available]) expect(spy).not.toHaveBeenCalled()
    expect(f.store.rows(recommendationSearches)).toEqual([])
  })
  it('paginates at most three and skips removed, enrolled or changed public fields without another model call or charge', async () => {
    const f = fixture(), first = await f.service.create(input())
    expect(first.items.map(item => item.id)).toEqual(f.inventory.slice(0, 3).map(item => item.id))
    f.visible.delete(f.inventory[3].id)
    f.visible.set(f.inventory[4].id, { ...f.inventory[4], feeType: 'paid', feeAmountCents: 100 })
    const next = await f.service.page(first.searchId!, first.cursor!)
    expect(next.items.map(item => item.id)).toEqual(f.inventory.slice(5).map(item => item.id))
    expect(next.hasMore).toBe(false)
    expect(next.cursor).toBeNull()
    expect(await f.service.page(first.searchId!, first.cursor!)).toEqual(next)
    expect(next.remainingToday).toBe(9)
    expect(f.provider.parse).toHaveBeenCalledTimes(1)
    expect(f.provider.rank).not.toHaveBeenCalled()
  })
  it('skips a public-field change between the query and result delivery', async () => {
    const f = fixture(1)
    f.visible.set(f.inventory[0].id, { ...f.inventory[0], description: '活动已改成其他主题' })
    const result = await f.service.create(input())
    expect(result.items).toEqual([])
    expect(result.remainingToday).toBe(9)
  })
  it('replays a completed request after its response failed without invoking either model stage again', async () => {
    const f = fixture(1), request = input()
    const delivered = vi.spyOn(f.records, 'delivered').mockRejectedValueOnce(new Error('response unavailable'))
    await expect(f.service.create(request)).rejects.toThrow('response unavailable')
    expect(await f.records.remaining('member')).toBe(9)
    delivered.mockRestore()
    const result = await f.service.create(request)
    expect(result.items).toHaveLength(1)
    expect(result.remainingToday).toBe(9)
    expect(f.provider.parse).toHaveBeenCalledTimes(1)
    expect(f.provider.rank).not.toHaveBeenCalled()
  })
  it('counts a legitimate no-match response while bypassing ranking for an empty candidate set', async () => {
    const f = fixture(0), result = await f.service.create(input())
    expect(result).toMatchObject({ status: 'results', items: [], remainingToday: 9, hasMore: false })
    expect(f.provider.rank).not.toHaveBeenCalled()
  })
  it('distinguishes clarification and candidate budget from no matches without charging success', async () => {
    const f = fixture(301)
    const broad = await f.service.create(input())
    expect(broad).toMatchObject({ status: 'clarify', items: [], remainingToday: 10 })
    expect(broad.question).toContain('活动较多')
    expect(f.provider.rank).not.toHaveBeenCalled()
    f.provider.parse.mockResolvedValue({ ...parsed, clarify: '请确认地点' })
    expect(await f.service.create(input())).toMatchObject({ status: 'clarify', question: '请确认地点', remainingToday: 10 })
    expect(f.candidates.find).toHaveBeenCalledTimes(1)
    const largeText = fixture(1)
    largeText.inventory[0].description = '正'.repeat(61000)
    expect(await largeText.service.create(input())).toMatchObject({ status: 'results', remainingToday: 9 })
    expect(largeText.provider.rank).not.toHaveBeenCalled()
  })
  it('does not charge or retain a reservation on parsing failure', async () => {
    const f = fixture(1)
    f.provider.parse.mockImplementationOnce(async () => fail('RECOMMENDATION_AI_TIMEOUT', 'hidden upstream', 504))
    await expect(f.service.create(input())).rejects.toMatchObject({ response: { code: 'SEARCH_TIMEOUT' } })
    f.provider.parse.mockImplementationOnce(async () => fail('RECOMMENDATION_AI_FAILED', 'hidden upstream', 502))
    await expect(f.service.create(input())).rejects.toMatchObject({ response: { code: 'SEARCH_GENERATION_FAILED' } })
    expect(await f.records.remaining('member')).toBe(10)
    expect((await f.service.create(input())).remainingToday).toBe(9)
  })
  it('requires authentication before reservation or provider and rejects oversized conversation before provider', async () => {
    const f = fixture()
    f.identity.require.mockRejectedValueOnce(new Error('login required'))
    await expect(f.service.create(input())).rejects.toThrow('login required')
    await expect(f.service.create({ requestId: randomUUID(), messages: Array(5).fill('长'.repeat(2000)) })).rejects.toMatchObject({ response: { code: 'SEARCH_INPUT_TOO_LONG' } })
    expect(f.provider.parse).not.toHaveBeenCalled()
    expect(f.store.rows(recommendationSearches)).toEqual([])
  })
  it('limits process-wide concurrency while no database transaction is held during provider waits', async () => {
    const f = fixture(0)
    const resolve: ((value: ParsedSearch) => void)[] = []
    f.provider.parse.mockImplementation(() => new Promise<ParsedSearch>(yes => { resolve.push(yes) }))
    const calls = ['member', 'other', 'third', 'fourth'].map(member => f.service.create(input(), member))
    await vi.waitFor(() => expect(f.provider.parse).toHaveBeenCalledTimes(4))
    expect(f.store.activeTransactions).toBe(0)
    await expect(f.service.create(input(), 'fifth')).rejects.toMatchObject({ response: { code: 'SEARCH_BUSY' } })
    resolve.forEach(complete => complete(parsed))
    await Promise.all(calls)
  })
  it('sorts explicit preferences first without dropping other matches', async () => {
    const f = fixture(2)
    const paid = f.inventory[0]
    Object.assign(paid, { feeType: 'paid', feeAmountCents: 100 })
    f.provider.parse.mockResolvedValue({ ...parsed, preferences: [{ kind: 'feeType', value: 'free', evidence: '最好免费' }] })
    const result = await f.service.create(input())
    expect(result.items.map(item => item.id)).toEqual([f.inventory[1].id, paid.id])
  })
})
