import { Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { complete, IdentityService } from '../flow/identity.js'
import { RecommendationCandidatesService, type RecommendationCandidate } from '../flow/recommendation-candidates.js'
import { fail } from '../common/errors.js'
import { RecommendationProvider } from './provider.js'
import { matchesHardConditions, preferenceDifferences } from './matching.js'
import { RecommendationRecordsService, searchCursor, searchOffset } from './records.js'
import { ActivitySearchInput, ActivitySearchResultDto } from './dto.js'
import type { ActivitySearchScope } from './types.js'
import type { SearchPayload } from '../database/schema/recommendations.js'

export function candidateFingerprint(item: RecommendationCandidate) {
  return createHash('sha256').update(JSON.stringify([item.title, item.description, item.location, item.startsAt, item.endsAt, item.feeType, item.feeAmountCents])).digest('hex')
}

const MAX_SEARCH_RESULTS = 300
const registrationFilter = /(?:仍可|可|还?能|可以|开放|接受)报名|报名中|报名未截止|未截止报名/
const clearRegistrationFilter = /(?:不限|不限制|不必|不要求|不管|不考虑|取消|去掉)[^，。；！？]{0,12}(?:报名|报名限制|可报名)|(?:报名状态|能不能报名|能否报名)[^，。；！？]{0,8}(?:不限|都行|都可以|无所谓)/
function searchContext(messages: string[]) {
  const start = messages.findLastIndex(message => /^(?:请)?帮我(?:找|查|搜).*(?:活动|聚会)|(?:有什么|有哪些)(?:公开)?(?:活动|聚会)/.test(message.trim()))
  return messages.slice(Math.max(start, 0))
}
function searchScope(payload: SearchPayload): ActivitySearchScope {
  return payload.scope ?? (payload.historical ? 'historical' : 'bookable')
}

@Injectable()
export class ActivitySearchService {
  private active = 0
  constructor(private readonly identity: IdentityService, private readonly records: RecommendationRecordsService,
    private readonly candidates: RecommendationCandidatesService,
    private readonly provider: RecommendationProvider) {}

  private async requireMember(header?: string) {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先完善手机号、头像和用户名称', 403)
    return member
  }

  async create(input: ActivitySearchInput, header?: string): Promise<ActivitySearchResultDto> {
    const member = await this.requireMember(header)
    if (input.messages.reduce((total, message) => total + message.length, 0) > 8000) fail('SEARCH_INPUT_TOO_LONG', '本次对话较长，请精简至 8000 字以内', 400)
    if (this.active >= 4) fail('SEARCH_BUSY', '当前检索较多，请稍后手动重试', 429)
    this.active++
    let reservation: Awaited<ReturnType<RecommendationRecordsService['reserve']>> | undefined
    try {
      reservation = await this.records.reserve(member.id, input.requestId.toLowerCase(), input.messages)
      if (!reservation.reservationId) return this.pageFor(reservation.search.id, undefined, member.id)
      const messages = searchContext(input.messages)
      const parsed = await this.provider.parse(messages)
      const bookingRequest = messages.flatMap(message => message.split(/[，。；！？]/)).findLast(part => clearRegistrationFilter.test(part) || registrationFilter.test(part) && !/最好|优先|尽量|不能|不可|已经结束/.test(part))
      const scope: ActivitySearchScope = bookingRequest && !clearRegistrationFilter.test(bookingRequest) ? 'bookable' : 'public'
      const conditions = scope === 'bookable' ? [parsed.summary, '仅查可报名活动'] : [parsed.summary]
      let question = parsed.clarify
      let results: SearchPayload['results'] = []
      if (!question) {
        const candidates = await this.candidates.find(member.id, parsed, MAX_SEARCH_RESULTS + 1, scope)
        if (candidates.length > MAX_SEARCH_RESULTS) question = '符合条件的活动较多，请补充时间、地点或主题。'
        else {
          results = candidates.filter(item => matchesHardConditions(item, parsed)).map(item => ({
            id: item.id, reason: '符合本次查找条件', differences: preferenceDifferences(item, parsed), fingerprint: candidateFingerprint(item),
          })).sort((first, second) => first.differences.length - second.differences.length)
        }
      }
      await this.records.finish(reservation.search, reservation.reservationId, question ? 'clarify' : 'results', {
        scope, conditions, question, results, deliveredIds: [],
      })
      return await this.pageFor(reservation.search.id, undefined, member.id)
    } catch (error) {
      if (reservation?.reservationId) {
        try { await this.records.release(reservation.search, reservation.reservationId) } catch { /* Expiring leases fence off abandoned requests. */ }
      }
      if (error && typeof error === 'object' && 'getResponse' in error && typeof error.getResponse === 'function') {
        const code = (error.getResponse() as { code?: string }).code
        if (code === 'RECOMMENDATION_AI_TIMEOUT') fail('SEARCH_TIMEOUT', '智能匹配超时，请手动重试或浏览全部活动', 504)
        if (code === 'RECOMMENDATION_AI_FAILED') fail('SEARCH_GENERATION_FAILED', '暂时无法智能匹配，请手动重试或浏览全部活动', 502)
      }
      throw error
    } finally { this.active-- }
  }

  async page(id: string, cursor: string | undefined, header?: string) {
    const member = await this.requireMember(header)
    return this.pageFor(id.toLowerCase(), cursor, member.id)
  }
  private async pageFor(id: string, cursor: string | undefined, memberId: string): Promise<ActivitySearchResultDto> {
    const row = await this.records.read(id, memberId)
    const offset = searchOffset(row, cursor)
    const ordered = row.payload.results
    const fingerprints = new Map(ordered.map(item => [item.id, item.fingerprint]))
    const available = new Map((await this.candidates.available(memberId, ordered.slice(offset).map(item => item.id), searchScope(row.payload)))
      .filter(item => candidateFingerprint(item) === fingerprints.get(item.id)).map(item => [item.id, item]))
    const items: ActivitySearchResultDto['items'] = []
    let scanned = offset
    while (scanned < ordered.length && items.length < 3) {
      const result = ordered[scanned++]!, activity = available.get(result.id)
      if (activity) items.push({ id: activity.id, title: activity.title, location: activity.location, startsAt: activity.startsAt, endsAt: activity.endsAt,
        coverUrl: activity.coverUrl, feeType: activity.feeType, feeAmountCents: activity.feeAmountCents, reason: result.reason, differences: result.differences })
    }
    const hasMore = ordered.slice(scanned).some(item => available.has(item.id))
    await this.records.delivered(id, memberId, items.map(item => item.id))
    return { status: row.status, searchId: row.id, conditions: row.payload.conditions, question: row.payload.question,
      items, cursor: hasMore ? searchCursor(row, scanned) : null, hasMore, remainingToday: await this.records.remaining(memberId), expiresAt: row.expiresAt.toISOString() }
  }
  async impressions(id: string, activityIds: string[], header?: string) {
    const member = await this.requireMember(header)
    return this.records.impressions(id.toLowerCase(), member.id, activityIds.map(value => value.toLowerCase()))
  }
  async view(id: string, activityId: string, header?: string) {
    const member = await this.requireMember(header)
    const normalized = activityId.toLowerCase()
    const row = await this.records.read(id.toLowerCase(), member.id)
    if (searchScope(row.payload) === 'historical') return { sourceToken: null }
    if (!(await this.candidates.available(member.id, [normalized], 'bookable')).length) return { sourceToken: null }
    return this.records.view(id.toLowerCase(), member.id, normalized)
  }
}
