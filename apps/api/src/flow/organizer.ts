import { archiveAttendance,effectiveAttendance,hasAttendance } from './attendance.js'
import { DEFAULT_COMMUNITY_ID } from '../database/schema/communities.js'
import { guardService } from '../communities/subscription-state.js'
import { publicationScope, visibleActivity } from './community-scope.js'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { and, asc, count, desc, eq, sql } from 'drizzle-orm'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import sharp from 'sharp'
import { ContentSafetyService } from '../content-safety/service.js'
import { PublicationReviewService, reviewImages, type PublicationReviewJob } from '../content-safety/publication-review.js'
import { activities, activityOperations, registrationQuestions } from '../database/schema/activities.js'
import { members } from '../database/schema/members.js'
import { NotificationService } from '../notifications/service.js'
import { NotificationDelivery } from '../notifications/delivery.js'
import { registrations } from '../database/schema/registrations.js'
import { registrationState } from './activity.js'
import { fail, FlowDatabase } from './common.js'
import { complete, IdentityService, validAvatar } from './identity.js'
import { requireGatheringMembership } from './community-roster.js'
import { AvatarInput } from './dto.js'
import { ActivityCreateInput, ActivityQuestionHistoryDto, ActivityWriteInput, AttendanceDto, ManagedActivityDto } from './organizer-dto.js'
import { PageQuery, MyActivityQuery, RosterQuery, activityStatusSql, activityCounts, answersForRegistrations } from './pagination.js'
import { activityDescription, activityRegistrationNotice } from './activity-description.js'
import { activityImages, activityImageValues, activityCoverSource, type ActivityImageData } from './activity-images.js'
import { validateQuestionVisibility } from './question-visibility.js'

type Activity = typeof activities.$inferSelect
type Question = typeof registrationQuestions.$inferSelect
type Tx = Parameters<Parameters<FlowDatabase['db']['transaction']>[0]>[0]
const coverName = /^[a-f0-9-]{36}_[a-f0-9-]{36}(?:_review)?\.(png|jpg)$/
const coverPrefix = '/api/v1/media/covers/'
const stagedCoverName = /_review\.(png|jpg)$/

function publicActivityText(values: ReturnType<typeof activityValues> | Activity, questions: { prompt: string; options?: string[] | null }[]) {
  return [values.title, values.description, values.registrationNotice, values.location, values.audienceOther,
    values.hostOrganization, values.organizingOrganization, values.sponsorOrganization,
    ...questions.flatMap(question => [question.prompt, ...(question.options ?? [])])]
}

function publicActivityImages(values: { coverUrl: string | null; imageUrls: ActivityImageData | null }) {
  const source = activityCoverSource(values)
  return [...new Set([...activityImages(values), ...(source ? [source] : [])])]
}

function publicationSnapshot(activity: Activity, questions: Question[]) {
  return createHash('sha256').update(JSON.stringify([activity, questions])).digest('hex')
}

function moderationCode(error: unknown) {
  const body = error && typeof error === 'object' && 'getResponse' in error && typeof error.getResponse === 'function'
    ? error.getResponse() as { code?: string } : undefined
  return body?.code
}

export function activityValues(input: ActivityWriteInput) {
  const audienceTypes = input.audienceTypes?.length ? input.audienceTypes : null
  const audienceOther = audienceTypes?.includes('other') ? input.audienceOther?.trim() || null : null
  if (audienceTypes?.includes('other') && !audienceOther) fail('INVALID_ACTIVITY_AUDIENCE', '请填写其他聚会人员')
  const latitude = input.locationLatitude ?? null, longitude = input.locationLongitude ?? null
  if ((latitude === null) !== (longitude === null)
    || (latitude !== null && (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90))
    || (longitude !== null && (typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    fail('INVALID_ACTIVITY_LOCATION', '请重新选择有效的地图位置，经纬度须成对提供')
  }
  const description = activityDescription(input.description, input.descriptionDelta)
  if ([input.title, input.location, input.consultationContact].some(value => !value?.trim())) fail('INVALID_ACTIVITY', '请填写完整的活动必填信息')
  const startsAt = new Date(input.startsAt)
  const endsAt = new Date(input.endsAt)
  const registrationDeadline = input.registrationDeadline ? new Date(input.registrationDeadline) : null
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt
    || (registrationDeadline && (!Number.isFinite(registrationDeadline.getTime()) || registrationDeadline > startsAt))) {
    fail('INVALID_ACTIVITY_TIME', '结束时间须晚于开始时间，报名截止时间不能晚于开始时间')
  }
  if ((input.feeType === 'paid' && (!Number.isInteger(input.feeAmountCents) || input.feeAmountCents! <= 0))
    || (input.feeType === 'free' && input.feeAmountCents != null)) fail('INVALID_ACTIVITY_FEE', '收费活动须填写正数金额，免费活动不能设置金额')
  if (input.coverUrl && !/^https:\/\/[^\s]+$/.test(input.coverUrl)
    && !(input.coverUrl.startsWith(coverPrefix) && coverName.test(input.coverUrl.slice(coverPrefix.length)))) fail('INVALID_COVER', '请选择有效的活动封面')
  const ids = input.questions.flatMap(q => q.id ? [q.id] : [])
  if (new Set(ids).size !== ids.length) fail('INVALID_QUESTIONS', '报名问题不能重复')
  const commonFields = input.questions.flatMap(q => q.commonField ? [q.commonField] : [])
  if (new Set(commonFields).size !== commonFields.length || input.questions.some(q => q.commonField && q.type !== 'short_text')) {
    fail('INVALID_COMMON_QUESTION', '每种常用填写项只能添加一次，且必须是短文本')
  }
  for (const q of input.questions) {
    validateQuestionVisibility(q)
    if (!q.prompt?.trim()) fail('INVALID_QUESTIONS', '请填写报名问题')
    const choices = q.type === 'single' || q.type === 'multiple'
    if (choices ? !q.options?.length || q.options.some(o => !o.trim()) || new Set(q.options).size !== q.options.length : Boolean(q.options?.length)) {
      fail('INVALID_QUESTIONS', '选择题须设置不重复的有效选项，文本题不能设置选项')
    }
  }
  return {
    audienceTypes, audienceOther, registrationScope: input.registrationScope ?? 'all',
    hostOrganization: input.hostOrganization?.trim() || null,
    organizingOrganization: input.organizingOrganization?.trim() || null,
    sponsorOrganization: input.sponsorOrganization?.trim() || null,
    title: input.title.trim(), ...description, registrationNotice: activityRegistrationNotice(input.registrationNotice), ...activityImageValues(input),
    location: input.location.trim(), locationLatitude: latitude, locationLongitude: longitude, consultationContact: input.consultationContact.trim(),
    startsAt, endsAt, registrationDeadline, capacity: input.capacity ?? null,
    feeType: input.feeType, feeAmountCents: input.feeAmountCents ?? null
  }
}

export function requireOrganizer(activity: Activity | undefined, memberId: string): asserts activity is Activity {
  if (!activity) fail('NOT_FOUND', '活动不存在', 404)
  if (activity.organizerMemberId !== memberId) fail('FORBIDDEN', '仅活动发起人可以管理此活动', 403)
}

export function validateActivityEdit(activity: Activity, questions: Question[], input: ActivityWriteInput, now = new Date()) {
  const nextQuestions = input.questions.map(question => {
    const previous = questions.find(old => old.id === question.id)
    const samePromptAndType = previous?.type === question.type && previous.prompt.trim() === question.prompt.trim()
    const commonField = question.commonField === undefined && samePromptAndType ? previous.commonField : question.commonField
    const resolved = { ...question, commonField: commonField ?? null }
    validateQuestionVisibility({ ...resolved, publicToParticipants: question.publicToParticipants ?? previous?.publicToParticipants ?? false })
    return resolved
  })
  const preserveCoordinates = input.locationLatitude === undefined && input.locationLongitude === undefined && input.location.trim() === activity.location
  const nextCover = input.imageUrls !== undefined ? input.imageUrls[0] ?? null : input.coverUrl === undefined ? activity.coverUrl : input.coverUrl
  const values = activityValues({ ...input,
    questions: nextQuestions,
    registrationScope: input.registrationScope ?? activity.registrationScope,
    audienceTypes: input.audienceTypes === undefined ? activity.audienceTypes ?? [] : input.audienceTypes,
    audienceOther: input.audienceOther === undefined ? activity.audienceOther : input.audienceOther,
    hostOrganization: input.hostOrganization === undefined ? activity.hostOrganization : input.hostOrganization,
    organizingOrganization: input.organizingOrganization === undefined ? activity.organizingOrganization : input.organizingOrganization,
    sponsorOrganization: input.sponsorOrganization === undefined ? activity.sponsorOrganization : input.sponsorOrganization,
    coverSourceUrl: input.coverSourceUrl === undefined && nextCover === activity.coverUrl ? activityCoverSource(activity) : input.coverSourceUrl,
    coverUrl: input.imageUrls !== undefined ? input.coverUrl : input.coverUrl === undefined ? activity.coverUrl : input.coverUrl,
    imageUrls: input.imageUrls !== undefined ? input.imageUrls : input.coverUrl !== undefined && input.coverUrl !== activity.coverUrl
      ? input.coverUrl ? [input.coverUrl, ...activityImages(activity).slice(1)] : [] : activityImages(activity),
    locationLatitude: preserveCoordinates ? activity.locationLatitude : input.locationLatitude,
    locationLongitude: preserveCoordinates ? activity.locationLongitude : input.locationLongitude,
    descriptionDelta: input.descriptionDelta === undefined && input.description.trim() === activity.description ? activity.descriptionDelta : input.descriptionDelta,
    registrationNotice: input.registrationNotice === undefined ? activity.registrationNotice : input.registrationNotice,
  })
  if (activity.lifecycle === 'cancelled' || activity.moderation === 'removed') fail('ACTIVITY_UNAVAILABLE', '活动已取消或下架，不能编辑', 409)
  const sameQuestions = questions.length === nextQuestions.length && questions.every((q, index) => {
    const other = nextQuestions[index]
    return q.id === other.id && q.type === other.type && q.prompt === other.prompt.trim() && q.required === other.required
      && (q.commonField ?? null) === other.commonField
      && JSON.stringify(q.options ?? []) === JSON.stringify(other.options ?? [])
  })
  const existingQuestionsUnchanged = questions.every(q => {
    const other = nextQuestions.find(item => item.id === q.id)
    return other && q.type === other.type && q.prompt === other.prompt.trim() && q.required === other.required
      && (q.commonField ?? null) === other.commonField
      && JSON.stringify(q.options ?? []) === JSON.stringify(other.options ?? [])
  })
  if (activity.hasRegistrationEver && (!existingQuestionsUnchanged || activity.feeType !== values.feeType || activity.feeAmountCents !== values.feeAmountCents)) {
    fail('ACTIVITY_FIELDS_LOCKED', '已有报名记录，已有报名问题、收费模式和金额不能修改或删除', 409)
  }
  if (activity.hasRegistrationEver && input.questions.some(q => q.publicToParticipants === true && !questions.find(old => old.id === q.id)?.publicToParticipants)) {
    fail('QUESTION_VISIBILITY_LOCKED', '已有报名记录，不能将私密填写项改为公开', 409)
  }
  if (values.capacity !== null && values.capacity < activity.activeRegistrationCount) fail('CAPACITY_BELOW_REGISTRATIONS', '人数上限不能低于当前有效报名人数', 409)
  if (activity.lifecycle === 'published' && now >= activity.endsAt) fail('ACTIVITY_ENDED', '活动已结束，不能编辑', 409)
  if (activity.lifecycle === 'published' && now >= activity.startsAt) {
    const changed = Object.entries(values).some(([key, value]) => {
      if (key === 'consultationContact') return false
      const original = activity[key as keyof typeof values]
      if (key === 'audienceTypes') return JSON.stringify(value) !== JSON.stringify(original ?? null)
      if (key === 'audienceOther') return value !== (original ?? null)
      if (key === 'descriptionDelta') return JSON.stringify(value) !== JSON.stringify(original == null ? null : activityDescription(activity.description, activity.descriptionDelta).descriptionDelta)
      if (key === 'imageUrls') return JSON.stringify(value) !== JSON.stringify({ urls: activityImages(activity), coverSourceUrl: activityCoverSource(activity) })
      if (key === 'registrationNotice') return value !== (original ?? null)
      if (key === 'locationLatitude' || key === 'locationLongitude') return value !== (original ?? null)
      // A missing deadline and the start time have identical meaning.
      if (key === 'registrationDeadline') return (value as Date | null)?.getTime() !== (activity.registrationDeadline ?? activity.startsAt).getTime()
        && (value as Date | null)?.getTime() !== activity.registrationDeadline?.getTime()
      return value instanceof Date ? value.getTime() !== (original as Date).getTime() : value !== original
    })
    if (changed || !sameQuestions) fail('ACTIVITY_STARTED', '活动已开始，仅可修改活动咨询联系方式', 409)
  } else if (values.startsAt <= now) fail('INVALID_ACTIVITY_TIME', '开始时间须晚于当前时间')
  const known = new Set(questions.map(q => q.id))
  if (input.questions.some(q => q.id && !known.has(q.id))) fail('INVALID_QUESTIONS', '报名问题不属于此活动')
  return { values, sameQuestions, nextQuestions }
}

@Injectable()
export class OrganizerService implements OnModuleInit {
  constructor(private readonly database: FlowDatabase, private readonly identity: IdentityService,
    private readonly delivery: NotificationDelivery = new NotificationDelivery(),
    private readonly notificationQueries: NotificationService = new NotificationService(database, identity),
    @Inject(ContentSafetyService) private readonly safety?: ContentSafetyService,
    @Inject(PublicationReviewService) private readonly publication?: PublicationReviewService) {}

  onModuleInit() {
    this.publication?.register('activity', job => this.finishPublicationReview(job))
  }

  private coverDirectory() { return resolve(process.env.LOCAL_COVER_DIRECTORY || '.local-uploads/covers') }

  async uploadCover(input: AvatarInput, header?: string, deferred = false) {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
    const bytes = await validAvatar(input)
    if (!deferred) await this.safety?.checkImage(member.id, 3, bytes, input.mimeType === 'image/png' ? 'image/png' : 'image/jpeg')
    const name = `${member.id}_${randomUUID()}${deferred ? '_review' : ''}.${input.mimeType === 'image/png' ? 'png' : 'jpg'}`
    const directory = deferred ? resolve(this.coverDirectory(), '.review') : this.coverDirectory()
    await mkdir(directory, { recursive: true })
    await writeFile(resolve(directory, name), bytes, { flag: 'wx' })
    return { coverUrl: coverPrefix + name }
  }

  private async readCover(name: string) {
    if (!coverName.test(name)) fail('NOT_FOUND', '图片不存在', 404)
    const directory = stagedCoverName.test(name) ? resolve(this.coverDirectory(), '.review') : this.coverDirectory()
    try { return await readFile(resolve(directory, name)) }
    catch { fail('NOT_FOUND', '图片不存在', 404) }
  }

  async coverImage(name: string, header?: string) {
    if (!coverName.test(name)) fail('NOT_FOUND', '图片不存在', 404)
    const member = header ? await this.identity.require(header, true) : undefined
    if (!member || !name.startsWith(member.id + '_')) {
      const url = coverPrefix + name
      const [visible] = await this.database.db.select({ id: activities.id }).from(activities).where(and(
        visibleActivity(member?.id), sql`${activities.lifecycle} IN ('published', 'cancelled')`, eq(activities.moderation, 'normal'),
        sql`(${activities.coverUrl} = ${url}
          OR JSON_CONTAINS(${activities.imageUrls}, JSON_QUOTE(${url}), '$.urls')
          OR JSON_UNQUOTE(JSON_EXTRACT(${activities.imageUrls}, '$.coverSourceUrl')) = ${url})`,
      )).limit(1)
      if (!visible) fail('NOT_FOUND', '图片不存在', 404)
    }
    return this.readCover(name)
  }

  async ownCoverImage(name: string, header?: string) {
    const member = (await this.identity.require(header))!
    if (!name.startsWith(member.id + '_')) fail('NOT_FOUND', '图片不存在', 404)
    return this.readCoverForOwner(name)
  }

  private readCoverForOwner(name: string) {
    return this.readCover(name)
  }

  private async checkImages(values: { coverUrl: string | null; imageUrls: ActivityImageData | null }, memberId: string, previous?: Activity) {
    for (const [index, url] of activityImages(values).entries()) {
      // Existing single covers may be external or use the old aspect ratio.
      const unchangedCover = index === 0 && url === previous?.coverUrl
      if (unchangedCover && !url.startsWith(coverPrefix)) continue
      if (!url.startsWith(coverPrefix)) fail('INVALID_COVER', '请使用本人上传的活动图片')
      const name = url.slice(coverPrefix.length)
      if (!coverName.test(name) || !name.startsWith(memberId + '_')) fail('INVALID_COVER', '请使用本人上传的活动图片')
      const bytes = await this.readCoverForOwner(name)
      if (index === 0 && !unchangedCover) {
        let size
        try { size = await sharp(bytes, { failOn: 'warning', limitInputPixels: 4096 * 4096 }).metadata() }
        catch { fail('INVALID_COVER', '封面图片无法读取，请重新上传') }
        const rotated = size.orientation !== undefined && size.orientation >= 5
        const width = rotated ? size.height : size.width, height = rotated ? size.width : size.height
        if (!width || !height || width * 4 !== height * 5) fail('INVALID_COVER', '活动封面须裁剪为5:4')
      }
    }
    const source = activityCoverSource(values)
    if (source && !activityImages(values).includes(source)) {
      if (source === (previous ? activityCoverSource(previous) : null) && !source.startsWith(coverPrefix)) return
      if (!source.startsWith(coverPrefix)) fail('INVALID_COVER', '请使用本人上传的封面原图')
      const name = source.slice(coverPrefix.length)
      if (!coverName.test(name) || !name.startsWith(memberId + '_')) fail('INVALID_COVER', '请使用本人上传的封面原图')
      await this.readCoverForOwner(name)
    }
  }

  private async checkPublicImages(images: string[], memberId: string) {
    if (!this.safety) return
    for (const url of images) {
      const name = url.slice(coverPrefix.length)
      if (!url.startsWith(coverPrefix) || !coverName.test(name) || !name.startsWith(memberId + '_')) {
        fail('INVALID_COVER', '请重新上传需要审核的活动图片')
      }
      const bytes = await this.readCoverForOwner(name)
      await this.safety.checkImage(memberId, 3, bytes, name.endsWith('.png') ? 'image/png' : 'image/jpeg')
    }
  }

  private async owner(tx: Tx, id: string, memberId: string) {
    const [activity] = await tx.select().from(activities).where(and(eq(activities.id, id), visibleActivity(memberId))).for('update')
    requireOrganizer(activity, memberId)
    return activity
  }

  private async profile(tx: Tx, memberId: string) {
    const [member] = await tx.select().from(members).where(eq(members.id, memberId))
    if (!member || !complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
  }

  private async present(activity: Activity): Promise<ManagedActivityDto> {
    const db = this.database.db
    const questions = await db.select({ id: registrationQuestions.id, type: registrationQuestions.type, commonField: registrationQuestions.commonField, prompt: registrationQuestions.prompt, required: registrationQuestions.required, options: registrationQuestions.options, publicToParticipants: registrationQuestions.publicToParticipants })
      .from(registrationQuestions).where(eq(registrationQuestions.activityId, activity.id)).orderBy(asc(registrationQuestions.sortOrder))
    const [organizer] = await db.select({ memberId: members.id, avatarUrl: members.avatarUrl, displayName: members.displayName }).from(members).where(eq(members.id, activity.organizerMemberId))
    return {
      communityId: activity.communityId, visibility: activity.visibility,
      id: activity.id, title: activity.title, description: activity.description, coverUrl: activity.coverUrl,
      registrationScope: activity.registrationScope,
      audienceTypes: activity.audienceTypes ?? [], audienceOther: activity.audienceOther ?? null,
      hostOrganization: activity.hostOrganization ?? null, organizingOrganization: activity.organizingOrganization ?? null,
      sponsorOrganization: activity.sponsorOrganization ?? null,
      imageUrls: activityImages(activity),
      coverSourceUrl: activityCoverSource(activity),
      descriptionDelta: activity.descriptionDelta ?? null, registrationNotice: activity.registrationNotice ?? null,
      location: activity.location, locationLatitude: activity.locationLatitude ?? null, locationLongitude: activity.locationLongitude ?? null, consultationContact: activity.consultationContact,
      startsAt: activity.startsAt.toISOString(), endsAt: activity.endsAt.toISOString(),
      registrationDeadline: (activity.registrationDeadline ?? activity.startsAt).toISOString(),
      capacity: activity.capacity, activeRegistrationCount: activity.activeRegistrationCount,
      cancellationRegistrationCount: activity.cancellationRegistrationCount, feeType: activity.feeType,
      feeAmountCents: activity.feeAmountCents, cancellationReason: activity.cancellationReason,
      registrationState: registrationState(activity), lifecycle: activity.lifecycle, moderation: activity.moderation,
      hasRegistrationEver: activity.hasRegistrationEver, questions, organizer: organizer ?? null
    }
  }

  private async readOwnedActivity(id: string, memberId: string) {
    const [activity] = await this.database.db.select().from(activities).where(and(eq(activities.id, id), visibleActivity(memberId)))
    requireOrganizer(activity, memberId)
    return activity
  }

  async detail(id: string, header?: string) {
    const member = (await this.identity.require(header))!
    return this.present(await this.readOwnedActivity(id, member.id))
  }

  async list(header?: string, query: MyActivityQuery = new MyActivityQuery()) {
    const member = (await this.identity.require(header))!
    const where = and(eq(activities.organizerMemberId, member.id), visibleActivity(member.id))
    const status = activityStatusSql()
    const totals = await this.database.db.select({ status, value: count() }).from(activities).where(where).groupBy(status)
    const counts = activityCounts(totals)
    const rows = await this.database.db.select().from(activities)
      .where(and(where, query.status !== 'all' ? sql`${status} = ${query.status}` : undefined))
      .orderBy(desc(activities.createdAt), desc(activities.id)).limit(query.limit + 1).offset(query.offset)
    return { items: await Promise.all(rows.slice(0, query.limit).map(row => this.present(row))), hasMore: rows.length > query.limit, total: counts.all, counts }
  }

  async questionHistory(header?: string, query: PageQuery = new PageQuery()): Promise<ActivityQuestionHistoryDto> {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
    // Group the full configuration before paging. A fixed-size digest avoids MySQL's
    // max_sort_length truncation when grouping long prompts/options as text or JSON.
    const configuration = sql`sha2(cast(json_array(${registrationQuestions.prompt}, ${registrationQuestions.type}, ${registrationQuestions.options}) as char), 256)`
    const rows = await this.database.db.select({
      prompt: sql<string>`min(${registrationQuestions.prompt})`,
      type: sql<Question['type']>`min(${registrationQuestions.type})`,
      options: sql`min(cast(${registrationQuestions.options} as char))`.mapWith((value: string) => JSON.parse(value) as string[]),
    }).from(registrationQuestions)
      .innerJoin(activities, eq(registrationQuestions.activityId, activities.id))
      .where(and(eq(activities.organizerMemberId, member.id), visibleActivity(member.id)))
      .groupBy(configuration)
      .orderBy(desc(sql`max(${activities.updatedAt})`), desc(sql`max(${registrationQuestions.id})`))
      .limit(query.limit + 1).offset(query.offset)
    return { items: rows.slice(0, query.limit).map(row => ({ prompt: row.prompt, type: row.type, options: row.options ?? null })), hasMore: rows.length > query.limit }
  }

  private async questions(tx: Tx, id: string, input: ActivityWriteInput, previous: Question[] = []) {
    await tx.delete(registrationQuestions).where(eq(registrationQuestions.activityId, id))
    if (input.questions.length) await tx.insert(registrationQuestions).values(input.questions.map((q, index) => ({
      id: q.id ?? randomUUID(), activityId: id, type: q.type, prompt: q.prompt.trim(), required: q.required,
      publicToParticipants: q.publicToParticipants ?? previous.find(old => old.id === q.id)?.publicToParticipants ?? false,
      commonField: q.commonField ?? null,
      options: q.options?.length ? q.options : null, sortOrder: index
    })))
  }

  async create(input: ActivityCreateInput, header?: string) {
    const member = (await this.identity.require(header))!
    const requestId = input.requestId?.toLowerCase()
    // An organizer-scoped UUID lets the existing primary key enforce one draft per request.
    const original = input.repeatOfActivityId ? await this.readOwnedActivity(input.repeatOfActivityId, member.id) : undefined
    if (input.communityId && original && input.communityId !== original.communityId) {
      fail('COMMUNITY_MISMATCH', '不能跨社群复制活动', 409)
    }
    const communityId = original?.communityId ?? input.communityId ?? DEFAULT_COMMUNITY_ID
    const requestScope = !input.communityId && communityId === DEFAULT_COMMUNITY_ID ? '' : communityId + ':'
    const digest = requestId ? createHash('sha256').update(`activity-create:${member.id}:${requestScope}${requestId}`).digest('hex') : ''
    const id = digest
      ? `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`
      : randomUUID()
    const findCreated = async () => {
      const [activity] = await this.database.db.select().from(activities).where(and(eq(activities.id, id), visibleActivity(member.id)))
      return activity?.organizerMemberId === member.id ? activity : undefined
    }
    if (requestId) {
      const existing = await findCreated()
      if (existing) return this.present(existing)
    }
    const values = activityValues(input)
    await this.checkImages(values, member.id, original)
    if (values.startsAt <= new Date()) fail('INVALID_ACTIVITY_TIME', '开始时间须晚于当前时间')
    if (input.questions.some(q => q.id)) fail('INVALID_QUESTIONS', '新活动不能使用已有问题编号')
    try {
      await this.database.db.transaction(async tx => {
        await this.profile(tx, member.id)
        await requireGatheringMembership(tx, member.id, communityId)
        const visibility = communityId === DEFAULT_COMMUNITY_ID && !input.communityId
          ? original?.visibility ?? 'platform'
          : await publicationScope(tx, communityId, member.id, input.visibility ?? original?.visibility, input.policyVersion)
        await tx.insert(activities).values({ id, organizerMemberId: member.id, communityId, visibility, ...values })
        await this.questions(tx, id, input)
      })
    } catch (error) {
      const cause = error instanceof Error ? error.cause ?? error : error
      if (requestId && cause && typeof cause === 'object' && 'code' in cause && cause.code === 'ER_DUP_ENTRY') {
        const existing = await findCreated()
        if (existing) return this.present(existing)
      }
      throw error
    }
    return this.detail(id, header)
  }

  private notify(tx: Tx, activity: Activity, type: 'activity_cancelled' | 'consultation_contact_updated', body: string) {
    return this.delivery.activityChanged(tx, activity.id, type,
      type === 'activity_cancelled' ? '活动已取消' : '活动咨询联系方式已更新', body)
  }

  async edit(id: string, input: ActivityWriteInput, header?: string) {
    const member = (await this.identity.require(header))!
    let approved: string | undefined
    if (this.safety) {
      const snapshot = await this.readOwnedActivity(id, member.id)
      if (snapshot.lifecycle === 'published') {
        const questions = await this.database.db.select().from(registrationQuestions).where(eq(registrationQuestions.activityId, id))
          .orderBy(asc(registrationQuestions.sortOrder))
        const { values, nextQuestions } = validateActivityEdit(snapshot, questions, input)
        const fields = publicActivityText(values, nextQuestions)
        const images = publicActivityImages(values).filter(url => !publicActivityImages(snapshot).includes(url))
        const originalText = publicActivityText(snapshot, questions)
        if (JSON.stringify(fields) !== JSON.stringify(originalText)) await this.safety.checkText(member.id, 3, fields)
        await this.checkPublicImages(images, member.id)
        approved = JSON.stringify([originalText, fields, images])
      }
    }
    await this.database.db.transaction(async tx => {
      const activity = await this.owner(tx, id, member.id)
      if (activity.lifecycle === 'draft') await requireGatheringMembership(tx, member.id, activity.communityId)
      const questions = await tx.select().from(registrationQuestions).where(eq(registrationQuestions.activityId, id)).orderBy(asc(registrationQuestions.sortOrder))
      const { values, sameQuestions, nextQuestions } = validateActivityEdit(activity, questions, input)
      if (this.safety && activity.lifecycle === 'published') {
        const images = publicActivityImages(values).filter(url => !publicActivityImages(activity).includes(url))
        const actual = JSON.stringify([publicActivityText(activity, questions), publicActivityText(values, nextQuestions), images])
        if (actual !== approved) fail('ACTIVITY_CHANGED_RETRY', '活动内容已变化，请重新保存', 409)
      }
      await this.checkImages(values, member.id, activity)
      await tx.update(activities).set(values).where(eq(activities.id, id))
      if (!sameQuestions && activity.hasRegistrationEver) {
        // Preserve existing question IDs and answer references; only new questions are inserted.
        for (const [sortOrder, question] of nextQuestions.entries()) {
          if (question.id) await tx.update(registrationQuestions).set({ sortOrder,
            publicToParticipants: question.publicToParticipants ?? questions.find(old => old.id === question.id)!.publicToParticipants,
          }).where(and(eq(registrationQuestions.activityId, id), eq(registrationQuestions.id, question.id)))
          else await tx.insert(registrationQuestions).values({ id: randomUUID(), activityId: id, type: question.type,
            prompt: question.prompt.trim(), required: question.required, publicToParticipants: false, commonField: question.commonField,
            options: question.options?.length ? question.options : null, sortOrder })
        }
      }
      else if (!sameQuestions) await this.questions(tx, id, { ...input, questions: nextQuestions }, questions)
      else for (const question of input.questions) {
        if (question.publicToParticipants !== undefined && question.publicToParticipants !== questions.find(old => old.id === question.id)?.publicToParticipants) {
          await tx.update(registrationQuestions).set({ publicToParticipants: question.publicToParticipants })
            .where(and(eq(registrationQuestions.activityId, id), eq(registrationQuestions.id, question.id!)))
        }
      }
      if (activity.consultationContact !== values.consultationContact) {
        await tx.insert(activityOperations).values({ id: randomUUID(), activityId: id, actorType: 'member', actorMemberId: member.id, action: 'update_consultation_contact', changeSummary: { previous: activity.consultationContact, current: values.consultationContact } })
        await this.notify(tx, activity, 'consultation_contact_updated', `《${activity.title}》的咨询联系方式已更新，请进入活动查看。`)
      }
    })
    return this.detail(id, header)
  }

  async publish(id: string, header?: string) {
    const member = (await this.identity.require(header))!
    let approved: string | undefined
    if (this.safety) {
      const snapshot = await this.readOwnedActivity(id, member.id)
      if (snapshot.moderation === 'removed' || snapshot.lifecycle === 'cancelled') fail('ACTIVITY_UNAVAILABLE', '活动已取消或下架，不能发布', 409)
      if (snapshot.lifecycle !== 'published') {
        if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
        await this.database.db.transaction(tx => requireGatheringMembership(tx, member.id, snapshot.communityId))
        const questions = await this.database.db.select().from(registrationQuestions).where(eq(registrationQuestions.activityId, id))
          .orderBy(asc(registrationQuestions.sortOrder))
        const fields = publicActivityText(snapshot, questions)
        const images = publicActivityImages(snapshot)
        await this.safety.checkText(member.id, 3, fields)
        await this.checkPublicImages(images, member.id)
        approved = JSON.stringify([fields, images])
      }
    }
    await this.completePublication(id, member.id, this.safety ? (activity, questions) => {
      if (approved !== JSON.stringify([publicActivityText(activity, questions), publicActivityImages(activity)])) {
        fail('ACTIVITY_CHANGED_RETRY', '活动内容已变化，请重新发布', 409)
      }
    } : undefined)
    return this.detail(id, header)
  }

  async submitForReview(id: string, requestKey: string, header?: string) {
    if (!this.publication || !this.safety) fail('CONTENT_CHECK_UNAVAILABLE', '发布审核暂不可用，请稍后重试', 503)
    const member = (await this.identity.require(header))!
    const activity = await this.readOwnedActivity(id, member.id)
    if (activity.moderation === 'removed' || activity.lifecycle === 'cancelled') fail('ACTIVITY_UNAVAILABLE', '活动已取消或下架，不能发布', 409)
    const existing = await this.publication.getByTarget(member.id, 'activity', id)
    if (existing && existing.state !== 'failed') return existing
    const questions = await this.database.db.select().from(registrationQuestions).where(eq(registrationQuestions.activityId, id))
      .orderBy(asc(registrationQuestions.sortOrder))
    if (activity.lifecycle !== 'published') {
      if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
      await this.database.db.transaction(tx => requireGatheringMembership(tx, member.id, activity.communityId))
      this.validatePublication(activity, questions)
      await this.checkImages(activity, member.id, activity)
      await this.safety.checkText(member.id, 3, publicActivityText(activity, questions))
    }
    return this.publication.enqueue(member.id, 'activity', id, requestKey, activity.title,
      activityImages(activity), { snapshot: publicationSnapshot(activity, questions) })
  }

  private async finishPublicationReview(job: PublicationReviewJob) {
    const activity = await this.readOwnedActivity(job.targetId, job.memberId)
    if (activity.moderation === 'removed' || activity.lifecycle === 'cancelled') fail('ACTIVITY_UNAVAILABLE', '活动已取消或下架，不能发布', 409)
    if (activity.lifecycle === 'published') return
    const questions = await this.database.db.select().from(registrationQuestions).where(eq(registrationQuestions.activityId, activity.id))
      .orderBy(asc(registrationQuestions.sortOrder))
    const snapshot = (job.payload as { snapshot?: string } | null)?.snapshot
    const contentUnchanged = (current: Activity, currentQuestions: Question[]) => {
      if (!snapshot || snapshot !== publicationSnapshot(current, currentQuestions)) {
        fail('ACTIVITY_CHANGED_RETRY', '审核期间活动内容已变化，请重新发布', 409)
      }
    }
    contentUnchanged(activity, questions)
    const previousCover = activityImages(activity)[0] ?? null
    const coverUrl = job.references[0] ?? null
    const coverSourceUrl = coverUrl === previousCover ? activityCoverSource(activity) : coverUrl
    const photos = activityImageValues({ coverUrl, coverSourceUrl, imageUrls: job.references })
    await this.checkImages(photos, job.memberId, activity)
    await reviewImages(job.references, async (reference) => {
      const targets = reference === coverUrl && coverSourceUrl && coverSourceUrl !== reference
        ? [reference, coverSourceUrl] : [reference]
      const results = await Promise.allSettled(targets.map(url => this.checkPublicImages([url], job.memberId)))
      const errors = results.flatMap(item => item.status === 'rejected' ? [item.reason as unknown] : [])
      if (errors.length) throw errors.find(error => moderationCode(error) === 'CONTENT_REJECTED') ?? errors[0]
    })
    await this.completePublication(job.targetId, job.memberId, contentUnchanged, photos)
  }

  private validatePublication(activity: Activity, questions: Question[]) {
    activityValues({ ...activity, audienceTypes: activity.audienceTypes ?? [], imageUrls: activityImages(activity),
      coverSourceUrl: activityCoverSource(activity), startsAt: activity.startsAt.toISOString(), endsAt: activity.endsAt.toISOString(),
      registrationDeadline: activity.registrationDeadline?.toISOString() ?? null, questions })
    if (activity.startsAt <= new Date()) fail('INVALID_ACTIVITY_TIME', '开始时间已过，请先修改活动时间')
  }

  private async completePublication(id: string, memberId: string,
    assertReviewed?: (activity: Activity, questions: Question[]) => void,
    photos?: ReturnType<typeof activityImageValues>) {
    await this.database.db.transaction(async tx => {
      const activity = await this.owner(tx, id, memberId)
      if (activity.moderation === 'removed' || activity.lifecycle === 'cancelled') fail('ACTIVITY_UNAVAILABLE', '活动已取消或下架，不能发布', 409)
      if (activity.lifecycle === 'published') return
      await this.profile(tx, memberId)
      if(activity.communityId && activity.communityId!==DEFAULT_COMMUNITY_ID) await guardService(tx,activity.communityId,'publish')
      await requireGatheringMembership(tx, memberId, activity.communityId)
      const questions = await tx.select().from(registrationQuestions).where(eq(registrationQuestions.activityId, id)).orderBy(asc(registrationQuestions.sortOrder))
      this.validatePublication(activity, questions)
      assertReviewed?.(activity, questions)
      await tx.update(activities).set({ ...photos, lifecycle: 'published', publishedAt: new Date() }).where(eq(activities.id, id))
      await tx.insert(activityOperations).values({ id: randomUUID(), activityId: id, actorType: 'member', actorMemberId: memberId, action: 'publish' })
    })
  }

  async cancel(id: string, reason: string, header?: string) {
    if (!reason?.trim()) fail('INVALID_REASON', '请填写取消原因')
    const member = (await this.identity.require(header))!
    if (this.safety) {
      const activity = await this.readOwnedActivity(id, member.id)
      if (activity.lifecycle === 'cancelled') return this.detail(id, header)
      if (activity.lifecycle !== 'published' || new Date() >= activity.startsAt) fail('CANCELLATION_CLOSED', '仅能取消开始前已发布的活动', 409)
      await this.safety.checkText(member.id, 3, [reason.trim()])
    }
    await this.database.db.transaction(async tx => {
      const activity = await this.owner(tx, id, member.id)
      if (activity.lifecycle === 'cancelled') return
      if (activity.lifecycle !== 'published' || new Date() >= activity.startsAt) fail('CANCELLATION_CLOSED', '仅能取消开始前已发布的活动', 409)
      await tx.update(activities).set({ lifecycle: 'cancelled', cancelledAt: new Date(), cancellationReason: reason.trim(), cancellationRegistrationCount: activity.activeRegistrationCount }).where(eq(activities.id, id))
      await tx.insert(activityOperations).values({ id: randomUUID(), activityId: id, actorType: 'member', actorMemberId: member.id, action: 'cancel', reason: reason.trim() })
      await this.notify(tx, activity, 'activity_cancelled', `《${activity.title}》已取消。原因：${reason.trim()}`)
    })
    return this.detail(id, header)
  }

  async markAttendance(id: string, registrationId: string, header?: string): Promise<AttendanceDto> {
    const member = (await this.identity.require(header))!
    return this.database.db.transaction(async tx => {
      const activity = await this.owner(tx, id, member.id)
      await this.profile(tx, member.id)
      if (activity.lifecycle !== 'published' || activity.moderation === 'removed') fail('ACTIVITY_UNAVAILABLE', '活动未发布、已取消或下架，不能标记到场', 409)
      const where = and(eq(registrations.id, registrationId), eq(registrations.activityId, id))
      const [registration] = await tx.select().from(registrations).where(where).for('update')
      if (!registration) fail('NOT_FOUND', '报名记录不存在', 404)
      if (registration.status !== 'active') fail('REGISTRATION_INACTIVE', '报名已取消，不能标记到场', 409)
      if (hasAttendance(registration)) return { registrationId, attended: true, attendedAt: registration.attendedAt!.toISOString() }
      const attendedAt = new Date()
      await archiveAttendance(tx,registration,attendedAt)
      await tx.update(registrations).set({ attended: true, attendedAt, attendanceMarkedByMemberId: member.id }).where(where)
      return { registrationId, attended: true, attendedAt: attendedAt.toISOString() }
    })
  }

  async roster(id: string, header?: string, query: RosterQuery = new RosterQuery()) {
    const member = (await this.identity.require(header))!
    const [activity] = await this.database.db.select().from(activities).where(and(eq(activities.id, id), visibleActivity(member.id)))
    requireOrganizer(activity, member.id)
    const where = and(eq(registrations.activityId, id), query.registrationId ? eq(registrations.id, query.registrationId) : undefined)
    const [totals] = await this.database.db.select({ total: count(),
      activeCount: sql<number>`coalesce(sum(${registrations.status} = 'active'), 0)`,
      cancelledCount: sql<number>`coalesce(sum(${registrations.status} = 'cancelled'), 0)`,
      attendedCount: sql<number>`coalesce(sum(${effectiveAttendance}), 0)`
    }).from(registrations).where(where)
    const rows = await this.database.db.select({ registration: registrations, member: { memberId: members.id, avatarUrl: members.avatarUrl, displayName: members.displayName } })
      .from(registrations).innerJoin(members, eq(members.id, registrations.memberId))
      .where(and(where, query.status !== 'all' ? eq(registrations.status, query.status) : undefined))
      .orderBy(desc(registrations.currentRegisteredAt), desc(registrations.id)).limit(query.limit + 1).offset(query.offset)
    const page = rows.slice(0, query.limit)
    const answers = await answersForRegistrations(this.database.db, page.map(row => row.registration.id))
    return { total: Number(totals!.total), activeCount: Number(totals!.activeCount), cancelledCount: Number(totals!.cancelledCount),
      attendedCount: activity.lifecycle === 'cancelled' ? 0 : Number(totals!.attendedCount), hasMore: rows.length > query.limit,
      items: page.map(({ registration: row, member }) => ({
      id: row.id, activityId: row.activityId, status: row.status, contactPhone: row.contactPhone,
      feeQualification: row.feeQualification ?? 'ordinary',
      currentRegisteredAt: row.currentRegisteredAt.toISOString(), cancelledAt: row.cancelledAt?.toISOString() ?? null,
      member, attended: activity.lifecycle !== 'cancelled' && hasAttendance(row),
      attendedAt: activity.lifecycle !== 'cancelled' && hasAttendance(row) ? row.attendedAt?.toISOString() ?? null : null,
      answers: answers.get(row.id) ?? []
    })) }
  }

  notifications(header?: string, query: PageQuery = new PageQuery()) {
    return this.notificationQueries.list(header, query)
  }

  readNotification(id: string, header?: string) {
    return this.notificationQueries.read(id, header)
  }
}
