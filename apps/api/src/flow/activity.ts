import { visibleActivity } from './community-scope.js'
import { Inject, Injectable } from '@nestjs/common'
import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  lte,
  ne,
  sql
} from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { ContentSafetyService } from '../content-safety/service.js'
import { activities, registrationQuestions } from '../database/schema/activities.js'
import { members } from '../database/schema/members.js'
import { readingEvents, readingVisitors } from '../database/schema/interactions.js'
import { resetAttendance, archiveAttendance } from './attendance.js'
import { registrations, registrationAnswers, registrationOperations } from '../database/schema/registrations.js'
import { fail, FlowDatabase } from './common.js'
import { complete, IdentityService } from './identity.js'
import { registrationScopeEligible, requireRegistrationScope } from './community-roster.js'
import { ActivityDto, ActivityListDto, AnswerInput, MyActivitySummaryDto, PublicMemberDto, RegistrationDto, RegistrationInput, RegistrationPrefillDto } from './dto.js'
import { ActivityListQuery } from './activity-list-dto.js'
import type { LeaderboardQuery } from './leaderboard-dto.js'
import { readLeaderboard } from './leaderboard.js'
import { PageQuery, MyRegistrationQuery, activityStatusSql, activityCounts, answersForRegistrations } from './pagination.js'
import { RecommendationRecordsService } from '../recommendations/records.js'
import { activityImages } from './activity-images.js'
import { SpecialInviteService } from './special-invite.js'
import { contactQuestion } from './question-visibility.js'
type Activity = typeof activities.$inferSelect
type Question = typeof registrationQuestions.$inferSelect

export function registrationState(activity: Activity, now = new Date()) {
  if (activity.moderation === 'removed') {
    return 'removed'
  }
  if (activity.lifecycle === 'cancelled') {
    return 'cancelled'
  }
  if (activity.lifecycle !== 'published'
    || now >= (activity.registrationDeadline ?? activity.startsAt)
    || now >= activity.startsAt) {
    return 'closed'
  }
  if (activity.capacity !== null
    && activity.activeRegistrationCount >= activity.capacity) {
    return 'full'
  }
  return 'open'
}

function requireRegistrationWindow(activity: Activity, now: Date, needsSeat: boolean) {
  const state = registrationState(activity, now)
  if (state === 'removed' || state === 'cancelled') {
    fail('ACTIVITY_UNAVAILABLE', state === 'removed' ? '活动已下架' : '活动已取消', 409)
  }
  if (state === 'closed') fail('REGISTRATION_CLOSED', '报名已截止', 409)
  if (needsSeat && state === 'full') fail('CAPACITY_FULL', '活动名额已满', 409)
}

export function validateAnswers(questions: Question[], answers: AnswerInput[]) {
  const seen = new Set<string>()
  for (const answer of answers) {
    const question = questions.find(q => q.id === answer.questionId)
    if (!question || seen.has(answer.questionId)) {
      fail('INVALID_ANSWERS', '报名问题无效或重复')
    }
    seen.add(answer.questionId)
    const value = answer.value
    if (question.type === 'multiple') {
      if (!Array.isArray(value) || value.length > 100
        || new Set(value).size !== value.length
        || value.some(v => typeof v !== 'string' || !question.options?.includes(v))) {
        fail('INVALID_ANSWERS', '请选择有效的报名选项')
      }
    } else if (typeof value !== 'string'
      || value.length > (question.type === 'long_text' ? 10000 : 1000)
      || (question.type === 'single' && value !== ''
        && !question.options?.includes(value))) {
      fail('INVALID_ANSWERS', '报名答案格式不正确')
    }
    if (question.required
      && (Array.isArray(value) ? value.length === 0 : !value.trim())) {
      fail('REQUIRED_ANSWER', '请回答所有必填问题')
    }
  }
  if (questions.some(q => q.required && !seen.has(q.id))) {
    fail('REQUIRED_ANSWER', '请回答所有必填问题')
  }
}

function participantTextAnswers(questions: Question[], answers: AnswerInput[]) {
  const textIds = new Set(questions.filter(question => question.publicToParticipants && !contactQuestion(question.prompt)
    && (question.type === 'short_text' || question.type === 'long_text')).map(question => question.id))
  return answers.flatMap(answer => textIds.has(answer.questionId) && typeof answer.value === 'string' && answer.value.trim()
    ? [[answer.questionId, answer.value] as const] : [])
}

@Injectable()
export class ActivityService {
  constructor(
    private readonly database: FlowDatabase,
    private readonly identity: IdentityService,
    private readonly recommendations: RecommendationRecordsService = new RecommendationRecordsService(database),
    private readonly specialInvites: SpecialInviteService = new SpecialInviteService(database, identity),
    @Inject(ContentSafetyService) private readonly safety?: ContentSafetyService
  ) {}

  private async present(activity: Activity, memberId?: string): Promise<ActivityDto> {
    const state = registrationState(activity)
    const historical = memberId ? (await this.database.db
      .select({ id: registrations.id })
      .from(registrations)
      .where(and(eq(registrations.activityId, activity.id), eq(registrations.memberId, memberId)))
      .limit(1))[0] : undefined
    const canContact = memberId === activity.organizerMemberId || Boolean(historical)
    const questions = state === 'removed' ? [] : await this.database.db
      .select({
        id: registrationQuestions.id,
        type: registrationQuestions.type,
        commonField: registrationQuestions.commonField,
        prompt: registrationQuestions.prompt,
        required: registrationQuestions.required,
        publicToParticipants: registrationQuestions.publicToParticipants,
        options: registrationQuestions.options
      })
      .from(registrationQuestions)
      .where(eq(registrationQuestions.activityId, activity.id))
      .orderBy(asc(registrationQuestions.sortOrder))
    const organizer = state === 'removed' ? null : (await this.database.db
      .select({
        memberId: members.id, avatarUrl: members.avatarUrl,
        displayName: members.displayName
      })
      .from(members)
      .where(eq(members.id, activity.organizerMemberId))
      .limit(1))[0] ?? null
    return {
      organizer,
      registrationScope: activity.registrationScope,
      id: activity.id,
      title: state === 'removed' ? '活动已下架' : activity.title,
      hostOrganization: state === 'removed' ? null : activity.hostOrganization ?? null,
      audienceTypes: state === 'removed' ? [] : activity.audienceTypes ?? [],
      audienceOther: state === 'removed' ? null : activity.audienceOther ?? null,
      organizingOrganization: state === 'removed' ? null : activity.organizingOrganization ?? null,
      sponsorOrganization: state === 'removed' ? null : activity.sponsorOrganization ?? null,
      description: state === 'removed' ? '' : activity.description,
      descriptionDelta: state === 'removed' ? null : activity.descriptionDelta ?? null,
      registrationNotice: state === 'removed' ? null : activity.registrationNotice ?? null,
      coverUrl: state === 'removed' ? null : activity.coverUrl,
      imageUrls: state === 'removed' ? [] : activityImages(activity),
      location: state === 'removed' ? '' : activity.location,
      locationLatitude: state === 'removed' ? null : activity.locationLatitude ?? null,
      locationLongitude: state === 'removed' ? null : activity.locationLongitude ?? null,
      startsAt: activity.startsAt.toISOString(),
      endsAt: activity.endsAt.toISOString(),
      registrationDeadline: (activity.registrationDeadline ?? activity.startsAt).toISOString(),
      capacity: activity.capacity,
      activeRegistrationCount: activity.activeRegistrationCount,
      cancellationRegistrationCount: activity.cancellationRegistrationCount,
      feeType: activity.feeType,
      feeAmountCents: activity.feeAmountCents,
      registrationState: state,
      cancellationReason: state === 'cancelled' ? activity.cancellationReason : null,
      ...(canContact ? { consultationContact: activity.consultationContact } : {}),
      questions
    }
  }

  async list(query: ActivityListQuery = new ActivityListQuery(), header?: string): Promise<ActivityListDto> {
    const pageSize = 10
    const member = query.communityId ? await this.identity.require(header, true) : undefined
    const keyword = query.q?.trim()
    const where = and(
      visibleActivity(member?.id),
      query.communityId ? eq(activities.communityId, query.communityId) : undefined,
      eq(activities.lifecycle, 'published'),
      eq(activities.moderation, 'normal'),
      query.sort === 'upcoming' ? gt(activities.startsAt, new Date()) : undefined,
      keyword ? sql`(instr(${activities.title}, ${keyword}) > 0 or instr(${activities.description}, ${keyword}) > 0 or instr(${activities.location}, ${keyword}) > 0)` : undefined
    )
    const rows = await this.database.db
      .select()
      .from(activities)
      .where(where)
      .orderBy(...(query.sort === 'upcoming'
        ? [asc(activities.startsAt), asc(activities.id)]
        : [desc(activities.publishedAt), desc(activities.createdAt), desc(activities.id)]))
      .limit(pageSize + 1)
      .offset(query.offset)
    const hasMore = rows.length > pageSize
    rows.length = Math.min(rows.length, pageSize)
    if (!rows.length) return { items: [], hasMore: false }
    const activityIds = rows.map(row => row.id)
    const counts = await this.database.db.select({ activityId: readingEvents.activityId, total: countDistinct(readingVisitors.memberId) })
      .from(readingEvents).innerJoin(readingVisitors, eq(readingVisitors.visitorHash, readingEvents.visitorHash))
      .where(inArray(readingEvents.activityId, activityIds)).groupBy(readingEvents.activityId)
    const readersByActivity = new Map(counts.map(row => [row.activityId, row.total]))
    const ranked = this.database.db
      .select({
        activityId: registrations.activityId,
        memberId: members.id,
        avatarUrl: members.avatarUrl,
        displayName: members.displayName,
        rank: sql<number>`row_number() over (partition by ${registrations.activityId} order by ${registrations.currentRegisteredAt} desc, ${registrations.id} desc)`.as('rank')
      })
      .from(registrations)
      .innerJoin(members, eq(members.id, registrations.memberId))
      .where(and(inArray(registrations.activityId, activityIds), eq(registrations.status, 'active')))
      .as('ranked')
    const previews = await this.database.db
      .select({
        activityId: ranked.activityId,
        memberId: ranked.memberId,
        avatarUrl: ranked.avatarUrl,
        displayName: ranked.displayName
      })
      .from(ranked)
      .where(lte(ranked.rank, 4))
      .orderBy(asc(ranked.activityId), asc(ranked.rank))
    const membersByActivity = new Map<string, PublicMemberDto[]>()
    for (const { activityId, ...member } of previews) {
      const list = membersByActivity.get(activityId) ?? []
      list.push(member)
      membersByActivity.set(activityId, list)
    }
    return { hasMore, items: await Promise.all(rows.map(async row => ({
      ...await this.present(row),
      readerCount: readersByActivity.get(row.id) ?? 0,
      registeredMembers: membersByActivity.get(row.id) ?? []
    }))) }
  }

  async detail(id: string, header?: string) {
    const member = await this.identity.require(header, true)
    const [activity] = await this.database.db
      .select()
      .from(activities)
      .where(and(eq(activities.id, id), visibleActivity(member?.id)))
      .limit(1)
    if (!activity || activity.lifecycle === 'draft') {
      fail('NOT_FOUND', '活动不存在', 404)
    }
    const detail = await this.present(activity, member?.id)
    if (member) detail.registrationScopeEligible = await registrationScopeEligible(this.database.db, activity, member.id)
    return detail
  }

  async roster(id: string, query: PageQuery = new PageQuery(), header?: string) {
    const viewer = header ? await this.identity.require(header, true) : undefined
    const [activity] = await this.database.db
      .select()
      .from(activities)
      .where(and(eq(activities.id, id), visibleActivity(viewer?.id)))
      .limit(1)
    if (!activity || activity.lifecycle === 'draft') fail('NOT_FOUND', '活动不存在', 404)
    if (activity.moderation === 'removed') {
      return { items: [], total: 0, hasMore: false }
    }
    const rows = await this.database.db
      .select({
        memberId: members.id, avatarUrl: members.avatarUrl,
        displayName: members.displayName
      })
      .from(registrations)
      .innerJoin(members, eq(members.id, registrations.memberId))
      .where(and(eq(registrations.activityId, id), eq(registrations.status, 'active')))
      .orderBy(desc(registrations.currentRegisteredAt), desc(registrations.id))
      .limit(query.limit + 1).offset(query.offset)
    const [total] = await this.database.db.select({ value: count() }).from(registrations)
      .where(and(eq(registrations.activityId, id), eq(registrations.status, 'active')))
    const page = rows.slice(0, query.limit)
    const answers = new Map<string, { questionId: string; prompt: string; value: string | string[] }[]>()
    const caller = viewer
    if (caller && complete(caller) && activity.lifecycle !== 'cancelled' && page.length) {
      const [registered] = await this.database.db.select({ id: registrations.id }).from(registrations)
        .where(and(eq(registrations.activityId, id), eq(registrations.memberId, caller.id), eq(registrations.status, 'active'))).limit(1)
      if (registered) {
        const visible = await this.database.db.select({ memberId: registrations.memberId, questionId: registrationQuestions.id, prompt: registrationQuestions.prompt, value: registrationAnswers.answer })
          .from(registrationAnswers)
          .innerJoin(registrations, eq(registrations.id, registrationAnswers.registrationId))
          .innerJoin(registrationQuestions, eq(registrationQuestions.id, registrationAnswers.questionId))
          .where(and(eq(registrations.activityId, id), eq(registrations.status, 'active'), eq(registrationQuestions.activityId, id), eq(registrationQuestions.publicToParticipants, true), inArray(registrations.memberId, page.map(row => row.memberId))))
          .orderBy(asc(registrationQuestions.sortOrder))
        for (const row of visible) {
          if (contactQuestion(row.prompt) || (Array.isArray(row.value) ? !row.value.some(value => value.trim()) : !row.value.trim())) continue
          const items = answers.get(row.memberId) ?? []
          items.push({ questionId: row.questionId, prompt: row.prompt, value: row.value })
          answers.set(row.memberId, items)
        }
      }
    }
    return { items: page.map(row => ({ ...row, publicAnswers: answers.get(row.memberId) ?? [] })), total: Number(total!.value), hasMore: rows.length > query.limit }
  }

  private async registrationDto(row: typeof registrations.$inferSelect, knownAnswers?: RegistrationDto['answers']): Promise<RegistrationDto> {
    const answers = knownAnswers ?? await this.database.db
      .select({
        questionId: registrationAnswers.questionId,
        value: registrationAnswers.answer
      })
      .from(registrationAnswers)
      .where(eq(registrationAnswers.registrationId, row.id))
    return {
      id: row.id,
      activityId: row.activityId,
      status: row.status,
      feeQualification: row.feeQualification ?? 'ordinary',
      contactPhone: row.contactPhone,
      answers,
      currentRegisteredAt: row.currentRegisteredAt.toISOString(),
      cancelledAt: row.cancelledAt?.toISOString() ?? null
    }
  }

  async mine(id: string, header?: string) {
    const member = (await this.identity.require(header))!
    const [row] = await this.database.db
      .select()
      .from(registrations)
      .where(and(eq(registrations.activityId, id), eq(registrations.memberId, member.id)))
      .limit(1)
    if (!row) {
      fail('REGISTRATION_NOT_FOUND', '尚未报名此活动', 404)
    }
    return this.registrationDto(row)
  }

  async registrationPrefill(id: string, header?: string): Promise<RegistrationPrefillDto> {
    const member = (await this.identity.require(header))!
    const [activity] = await this.database.db.select().from(activities).where(and(eq(activities.id, id), visibleActivity(member.id))).limit(1)
    if (!activity || activity.lifecycle === 'draft') fail('NOT_FOUND', '活动不存在', 404)
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
    requireRegistrationWindow(activity, new Date(), true)
    await requireRegistrationScope(this.database.db, activity, member.id)

    // Cancellation and answer edits do not change the time of the last successful contact submission.
    const db = this.database.db
    const [lastRegistration] = await db.select({ contactPhone: registrations.contactPhone })
      .from(registrations).where(eq(registrations.memberId, member.id))
      .orderBy(desc(registrations.currentRegisteredAt), desc(registrations.id)).limit(1)
    const targetQuestions = await db.select({ id: registrationQuestions.id, commonField: registrationQuestions.commonField })
      .from(registrationQuestions).where(and(eq(registrationQuestions.activityId, id), isNotNull(registrationQuestions.commonField)))
      .orderBy(asc(registrationQuestions.sortOrder), asc(registrationQuestions.id))
    const answers: AnswerInput[] = []
    const answerText = sql<string>`json_unquote(${registrationAnswers.answer})`
    for (const { id: questionId, commonField } of targetQuestions) {
      if (!commonField) continue
      const [latest] = await db.select({ value: answerText }).from(registrationAnswers)
        .innerJoin(registrations, eq(registrationAnswers.registrationId, registrations.id))
        .innerJoin(registrationQuestions, and(eq(registrationAnswers.questionId, registrationQuestions.id), eq(registrations.activityId, registrationQuestions.activityId)))
        .where(and(eq(registrations.memberId, member.id), ne(registrations.activityId, id), eq(registrationQuestions.commonField, commonField),
          sql`json_type(${registrationAnswers.answer}) = 'STRING'`, sql`regexp_like(${answerText}, '[^[:space:]]')`))
        .orderBy(desc(registrationAnswers.createdAt), desc(registrations.currentRegisteredAt), desc(registrationAnswers.id)).limit(1)
      if (latest) answers.push({ questionId, value: latest.value })
    }
    return { contactPhone: lastRegistration?.contactPhone ?? member.boundPhone!, answers }
  }

  async leaderboard(query: LeaderboardQuery, header?: string) {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先完善手机号、头像和用户名称', 403)
    return readLeaderboard(this.database.db, query)
  }

  async myActivitySummary(header?: string): Promise<MyActivitySummaryDto> {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先完善手机号、头像和用户名称', 403)
    const registered = and(visibleActivity(member.id), eq(registrations.memberId, member.id), eq(registrations.status, 'active'))
    const organized = and(visibleActivity(member.id), eq(activities.organizerMemberId, member.id))
    const published = and(eq(activities.lifecycle, 'published'), eq(activities.moderation, 'normal'))
    return this.database.db.transaction(async tx => {
      const [registrationTotal] = await tx.select({ total: count() }).from(registrations).innerJoin(activities, eq(activities.id, registrations.activityId)).where(registered)
      const [organizedTotal] = await tx.select({ total: count() }).from(activities).where(organized)
      const [next] = await tx.select({ id: activities.id, title: activities.title, location: activities.location, startsAt: activities.startsAt })
        .from(registrations).innerJoin(activities, eq(activities.id, registrations.activityId))
        .where(and(registered, published, gt(activities.startsAt, new Date())))
        .orderBy(asc(activities.startsAt), asc(activities.id)).limit(1)
      const [latest] = await tx.select({ id: activities.id, title: activities.title,
        activeRegistrationCount: activities.activeRegistrationCount, capacity: activities.capacity })
        .from(activities).where(and(organized, published)).orderBy(desc(activities.publishedAt), desc(activities.id)).limit(1)
      return {
        registeredCount: registrationTotal.total, organizedCount: organizedTotal.total,
        nextRegistration: next ? { ...next, startsAt: next.startsAt.toISOString() } : null,
        latestOrganized: latest ?? null,
      }
    })
  }

  async allMine(header?: string, query: MyRegistrationQuery = new MyRegistrationQuery()) {
    const member = (await this.identity.require(header))!
    const status = activityStatusSql(true)
    const where = and(visibleActivity(member.id), eq(registrations.memberId, member.id))
    const totals = await this.database.db.select({ status, value: count() }).from(registrations)
      .innerJoin(activities, eq(activities.id, registrations.activityId)).where(where).groupBy(status)
    const counts = activityCounts(totals)
    const [active] = await this.database.db.select({ value: count() }).from(registrations).innerJoin(activities, eq(activities.id, registrations.activityId))
      .where(and(where, eq(registrations.status, 'active')))
    const rows = await this.database.db
      .select({
        registration: registrations,
        activity: activities
      })
      .from(registrations)
      .innerJoin(activities, eq(activities.id, registrations.activityId))
      .where(and(where, query.status !== 'all' ? sql`${status} = ${query.status}` : undefined))
      .orderBy(desc(registrations.currentRegisteredAt), desc(registrations.id))
      .limit(query.limit + 1).offset(query.offset)
    const page = rows.slice(0, query.limit)
    const answers = await answersForRegistrations(this.database.db, page.map(row => row.registration.id))
    return {
      hasMore: rows.length > query.limit, total: counts.all, counts, activeCount: Number(active!.value),
      items: await Promise.all(page.map(async (row) => ({
        ...await this.registrationDto(row.registration, answers.get(row.registration.id) ?? []),
        activity: await this.present(row.activity, member.id)
      })))
    }
  }

  async write(
    id: string,
    header: string | undefined,
    action: 'register' | 'edit' | 'cancel',
    input?: RegistrationInput | {
      answers: AnswerInput[]
    }
  ) {
    const member = (await this.identity.require(header))!
    let approved: ReturnType<typeof participantTextAnswers> = []
    if (this.safety && action !== 'cancel') {
      const db = this.database.db
      const [activity] = await db.select().from(activities).where(and(eq(activities.id, id), visibleActivity(member.id)))
      if (!activity || activity.lifecycle === 'draft') fail('NOT_FOUND', '活动不存在', 404)
      const [existing] = await db.select({ status: registrations.status }).from(registrations)
        .where(and(eq(registrations.activityId, id), eq(registrations.memberId, member.id)))
      if (!(action === 'register' && existing?.status === 'active')) {
        if (action === 'register' && !complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
        requireRegistrationWindow(activity, new Date(), action === 'register')
        if (action === 'register') await requireRegistrationScope(db, activity, member.id)
        if (action === 'edit' && existing?.status !== 'active') fail('REGISTRATION_NOT_FOUND', '没有可修改的有效报名', 404)
        const questions = await db.select().from(registrationQuestions).where(eq(registrationQuestions.activityId, id))
        validateAnswers(questions, input!.answers)
        approved = participantTextAnswers(questions, input!.answers)
        if (approved.length) await this.safety.checkText(member.id, 3, approved.map(([, value]) => value))
      }
    }
    await this.database.db.transaction(async (tx) => {
      // All seat-changing actions lock the activity before the registration.
      // This serializes the last seat, cancellation and re-registration.
      const [activity] = await tx
        .select()
        .from(activities)
        .where(and(eq(activities.id, id), visibleActivity(member.id)))
        .for('update')
      if (!activity || activity.lifecycle === 'draft') {
        fail('NOT_FOUND', '活动不存在', 404)
      }
      const [owner] = await tx
        .select()
        .from(members)
        .where(eq(members.id, member.id))
      if (action === 'register' && !complete(owner)) {
        fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
      }
      const [existing] = await tx
        .select()
        .from(registrations)
        .where(and(eq(registrations.activityId, id), eq(registrations.memberId, member.id)))
        .for('update')
      const now = new Date()
      if (action === 'cancel') {
        if (!existing) {
          fail('REGISTRATION_NOT_FOUND', '尚未报名此活动', 404)
        }
        if (existing.status === 'cancelled') {
          return
        }
        if (now >= activity.startsAt) {
          fail('CANCELLATION_CLOSED', '活动已开始，不能取消报名', 409)
        }
        await archiveAttendance(tx,existing,now)
        await tx
          .update(registrations)
          .set({
            ...resetAttendance,
            status: 'cancelled',
            cancelledAt: now
          })
          .where(eq(registrations.id, existing.id))
        await tx
          .update(activities)
          .set({ activeRegistrationCount: sql`${activities.activeRegistrationCount} - 1` })
          .where(eq(activities.id, id))
        await tx
          .insert(registrationOperations)
          .values({
            id: randomUUID(),
            registrationId: existing.id,
            actorMemberId: member.id,
            action: 'cancelled'
          })
        return
      }
      if (action === 'register' && existing?.status === 'active') {
        // An already accepted request must never occupy another seat.
        return
      }
      requireRegistrationWindow(activity, now, action === 'register')
      if (action === 'register') await requireRegistrationScope(tx, activity, member.id, true)
      if (action === 'edit' && existing?.status !== 'active') {
        fail('REGISTRATION_NOT_FOUND', '没有可修改的有效报名', 404)
      }
      const questions = await tx
        .select()
        .from(registrationQuestions)
        .where(eq(registrationQuestions.activityId, id))
      validateAnswers(questions, input!.answers)
      if (this.safety && JSON.stringify(approved) !== JSON.stringify(participantTextAnswers(questions, input!.answers))) {
        fail('REGISTRATION_CHANGED_RETRY', '报名问题的公开范围已变化，请重新提交', 409)
      }
      const registrationId = existing?.id ?? randomUUID()
      if (action === 'register') {
        const { contactPhone: rawPhone, specialInviteCode } = input as RegistrationInput
        const contactPhone = rawPhone.trim()
        if (!/^(?:(?:\+?86)?1[3-9]\d{9}|\+(?!86)[1-9]\d{6,14})$/.test(contactPhone)) {
          fail('INVALID_CONTACT_PHONE', '请输入有效的手机号，国际号码请带上 + 和区号', 400)
        }
        const inviteId = specialInviteCode ? await this.specialInvites.prepare(tx, activity, specialInviteCode, owner.boundPhone!) : null
        const feeQualification = inviteId ? 'invited_free' as const : 'ordinary' as const
        if (existing) {
          await archiveAttendance(tx,existing,now)
          await tx
            .update(registrations)
            .set({
              ...resetAttendance,
              status: 'active',
              contactPhone,
              feeQualification,
              currentRegisteredAt: now,
              cancelledAt: null
            })
            .where(eq(registrations.id, existing.id))
        } else {
          await tx
            .insert(registrations)
            .values({
              id: registrationId,
              activityId: id,
              memberId: member.id,
              contactPhone,
              feeQualification,
              firstRegisteredAt: now,
              currentRegisteredAt: now
            })
        }
        await tx
          .update(activities)
          .set({
            activeRegistrationCount: sql`${activities.activeRegistrationCount} + 1`,
            // Cancellation never unlocks the original questions or fee.
            hasRegistrationEver: true
          })
          .where(eq(activities.id, id))
        const operationId = randomUUID()
        await tx
          .insert(registrationOperations)
          .values({
            id: operationId,
            registrationId,
            actorMemberId: member.id,
            action: existing ? 'reregistered' : 'registered'
          })
        const sourceToken = (input as RegistrationInput).recommendationToken
        if (inviteId) await this.specialInvites.consume(tx, inviteId, member.id, operationId, now)
        if (sourceToken) await this.recommendations.conversion(tx, sourceToken, member.id, activity.id, operationId)
      }
      await tx
        .delete(registrationAnswers)
        .where(eq(registrationAnswers.registrationId, registrationId))
      if (input!.answers.length) {
        await tx
          .insert(registrationAnswers)
          .values(input!.answers.map(answer => ({
            id: randomUUID(),
            registrationId,
            questionId: answer.questionId,
            answer: answer.value
          })))
      }
    })
    return this.mine(id, header)
  }
}
