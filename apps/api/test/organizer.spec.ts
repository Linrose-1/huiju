import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import type { SQL } from 'drizzle-orm'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { activityValues, OrganizerService, requireOrganizer, validateActivityEdit } from '../src/flow/organizer.js'
import { ActivityWriteInput } from '../src/flow/organizer-dto.js'
import { FlowDatabase } from '../src/flow/common.js'
import { IdentityService } from '../src/flow/identity.js'
import { activities, registrationQuestions } from '../src/database/schema/activities.js'
import { communityMembers } from '../src/database/schema/communities.js'
import { offices } from '../src/database/schema/community-office.js'
import { terms } from '../src/database/schema/subscriptions.js'
import { members } from '../src/database/schema/members.js'

type Activity = typeof activities.$inferSelect
type Question = typeof registrationQuestions.$inferSelect
const input: ActivityWriteInput = {
  title: '测试活动', description: '一起讨论', location: '会议室', consultationContact: '微信号 huiju',
  startsAt: '2030-01-02T08:00:00.000Z', endsAt: '2030-01-02T10:00:00.000Z', feeType: 'free', questions: []
}
const base = { ...activityValues(input), organizerMemberId: 'owner', lifecycle: 'published', moderation: 'normal', hasRegistrationEver: false, activeRegistrationCount: 0 } as Activity
const now = new Date('2030-01-01T00:00:00Z')

describe('organizer write boundaries', () => {
  it('allows one short-text question for each common field and preserves existing markers on legacy edits', async () => {
    const name = { id: randomUUID(), prompt: '称呼', type: 'short_text', required: false, options: null, commonField: 'name' } as const
    const legacyInput = { ...input, questions: [{ id: name.id, prompt: name.prompt, type: name.type, required: false }] }
    const stored = [name as Question]
    const locked = { ...base, hasRegistrationEver: true }
    expect(validateActivityEdit(locked, stored, legacyInput, now)).toMatchObject({ sameQuestions: true, nextQuestions: [{ commonField: 'name' }] })
    const clear = { ...legacyInput, questions: [{ ...name, commonField: null }] }
    expect(validateActivityEdit(base, stored, clear, now)).toMatchObject({ sameQuestions: false, nextQuestions: [{ commonField: null }] })
    expect(() => validateActivityEdit(locked, stored, clear, now)).toThrow('不能修改或删除')
    expect(() => validateActivityEdit(base, stored, { ...legacyInput, questions: [...legacyInput.questions, { ...name, id: undefined }] }, now)).toThrow('只能添加一次')
    expect(() => activityValues({ ...input, questions: [{ ...name, type: 'long_text' }] })).toThrow('必须是短文本')
    const invalid = plainToInstance(ActivityWriteInput, { ...input, questions: [{ ...name, commonField: 'unknown' }] })
    expect((await validate(invalid))[0]?.children?.[0]?.children?.[0]?.property).toBe('commonField')
  })

  it('inherits omitted common fields only if an existing question keeps its prompt and type', () => {
    const saved = { id: randomUUID(), prompt: '公司', type: 'short_text', required: false, options: null, commonField: 'company' } as Question
    const previous = [saved]
    const legacy = { id: saved.id, prompt: saved.prompt, type: saved.type, required: saved.required }
    const edit = (question: typeof legacy) => ({ ...input, questions: [question] })
    expect(validateActivityEdit(base, previous, edit({ ...legacy, prompt: ' 公司 ', required: true }), now).nextQuestions[0]?.commonField).toBe('company')
    for (const changed of [{ ...legacy, prompt: '部门' }, { ...legacy, type: 'long_text' as const }]) {
      expect(validateActivityEdit(base, previous, edit(changed), now).nextQuestions[0]?.commonField).toBeNull()
      expect(() => validateActivityEdit({ ...base, hasRegistrationEver: true }, previous, edit(changed), now)).toThrow('已有报名记录')
    }
  })

  it.each([false, true])('returns the committed draft and original questions when a create response is lost (repeat=%s)', async repeat => {
    const member = { id: 'owner', boundPhone: 'test', displayName: '甲', avatarUrl: '/avatar', avatarSetByUser: true, nameSetByUser: true }
    const original = { ...base, id: randomUUID(), communityId: randomUUID() }
    const drafts = new Map<string, Activity>()
    const savedQuestions: Question[] = []
    const dialect = new MySqlDialect()
    const store = {
      select: () => ({ from: (table: unknown) => ({ where: (filter: SQL) => {
        if (table === members) return [member]
        if (table === offices) return { for: () => [] }
        if (table === terms) return { limit: () => ({ for: () => [] }) }
        if (table === communityMembers) return { for: () => [{ isRegistered: true }] }
        const [id] = dialect.sqlToQuery(filter).params
        if (table === registrationQuestions) return { orderBy: () => savedQuestions.filter(q => q.activityId === id) }
        if (table === activities) return [id === original.id ? original : drafts.get(String(id))].filter(Boolean)
        throw new Error('Unexpected select')
      } }) }),
      insert: (table: unknown) => ({ values: (row: Activity | Question[]) => {
        if (table === activities && !Array.isArray(row)) {
          if (drafts.has(row.id)) throw Object.assign(new Error('Duplicate activity ID'), { code: 'ER_DUP_ENTRY' })
          drafts.set(row.id, { ...row, lifecycle: 'draft', moderation: 'normal' })
        } else if (table === registrationQuestions && Array.isArray(row)) savedQuestions.push(...row)
        else throw new Error('Unexpected insert')
      } }),
      delete: () => ({ where: (filter: SQL) => {
        const [id] = dialect.sqlToQuery(filter).params
        expect(savedQuestions.some(question => question.activityId === id)).toBe(false)
      } }),
      transaction: async (work: (value: unknown) => unknown) => work(store),
    }
    const identity = { require: async () => member } as unknown as IdentityService
    const service = new OrganizerService({ db: store } as unknown as FlowDatabase, identity)
    const body = { ...input, requestId: randomUUID(), ...(repeat ? { repeatOfActivityId: original.id } : {}),
      questions: [{ type: 'short_text' as const, prompt: '想聊什么？', required: true }] }
    await service.create(body)
    const [committed] = drafts.values()
    expect(committed).toBeDefined()
    const result = await service.create(body)
    expect(result).toMatchObject({ id: committed!.id, lifecycle: 'draft', questions: [{ id: savedQuestions[0]?.id, prompt: '想聊什么？' }] })
    expect(drafts.size).toBe(1)
    expect(savedQuestions).toHaveLength(1)
    expect(result.id).not.toBe(original.id)
    if (repeat) expect(committed!.communityId).toBe(original.communityId)

    const concurrent = { ...body, requestId: randomUUID() }
    const [first, second] = await Promise.all([service.create(concurrent), service.create(concurrent)])
    expect(second.id).toBe(first.id)
    expect(first.id).not.toBe(result.id)
    expect(drafts.size).toBe(2)
    expect(savedQuestions).toHaveLength(2)
  })

  it('defaults new activities to both groups and preserves a restricted scope on legacy edits', async () => {
    expect(activityValues(input).registrationScope).toBe('all')
    const existing = { ...base, registrationScope: 'registered' as const }
    expect(validateActivityEdit(existing, [], input, now).values.registrationScope).toBe('registered')
    expect(validateActivityEdit(existing, [], { ...input, registrationScope: 'unregistered' }, now).values.registrationScope).toBe('unregistered')
    for (const invalid of [null, 'other', ['registered']]) {
      expect((await validate(plainToInstance(ActivityWriteInput, { ...input, registrationScope: invalid }))).map(e => e.property)).toContain('registrationScope')
    }
  })
  it.each([null, { isAdmin: true, isRegistered: false }])('requires registration for creating, editing and publishing drafts (%j)', async relation => {
    const member = { id: 'owner', boundPhone: 'test', displayName: '甲', avatarUrl: '/avatar', avatarSetByUser: true, nameSetByUser: true }
    const tx = {
      select: () => ({ from: (table: unknown) => ({ where: () => {
        if (table === members) return [member]
        if (table === offices) return { for: () => [] }
        if (table === terms) return { limit: () => ({ for: () => [] }) }
        if (table === activities) return { for: () => [{ ...base, lifecycle: 'draft' }] }
        if (table === communityMembers) return { for: () => relation ? [relation] : [] }
        throw new Error('Unexpected query')
      } }) }),
    }
    const database = { db: { transaction: (work: (value: typeof tx) => unknown) => work(tx) } } as unknown as FlowDatabase
    const service = new OrganizerService(database, { require: async () => member } as unknown as IdentityService)
    const denied = { response: { code: 'COMMUNITY_MEMBERSHIP_REQUIRED' }, status: 403 }
    await expect(service.create(input)).rejects.toMatchObject(denied)
    await expect(service.edit('draft', input)).rejects.toMatchObject(denied)
    await expect(service.publish('draft')).rejects.toMatchObject(denied)
  })

  it('preserves audience on older edits, clears unused custom labels and permits multiple groups', () => {
    const values = activityValues({ ...input, audienceTypes: ['member', 'other'], audienceOther: '  园区创业者 ' })
    const activity = { ...base, ...values, hasRegistrationEver: true }
    const expected = { audienceTypes: ['member', 'other'], audienceOther: '园区创业者' }
    expect(values).toMatchObject(expected)
    expect(validateActivityEdit(activity, [], input, now).values).toMatchObject(expected)
    expect(validateActivityEdit(activity, [], { ...input, consultationContact: '新联系方式' }, activity.startsAt).values).toMatchObject(expected)
    expect(validateActivityEdit(activity, [], { ...input, audienceTypes: ['friend'] }, now).values).toMatchObject({ audienceTypes: ['friend'], audienceOther: null })
    expect(validateActivityEdit(activity, [], { ...input, audienceTypes: [] }, now).values).toMatchObject({ audienceTypes: null, audienceOther: null })
    expect(() => activityValues({ ...input, audienceTypes: ['other'], audienceOther: '  ' })).toThrow('请填写其他聚会人员')
  })

  it('validates audience codes and custom text at the API boundary', async () => {
    for (const fields of [{ audienceTypes: ['unknown'] }, { audienceTypes: ['member', 'member'] }, { audienceTypes: 'other' }, { audienceOther: '字'.repeat(61) }]) {
      expect((await validate(plainToInstance(ActivityWriteInput, { ...input, ...fields }))).length).toBeGreaterThan(0)
    }
    expect(await validate(plainToInstance(ActivityWriteInput, { ...input, audienceTypes: ['all', 'other'], audienceOther: '园区创业者' }))).toHaveLength(0)
  })
  it('supports optional poster credits before start, preserving fields omitted by older clients', () => {
    const fields = { hostOrganization: '主办社', organizingOrganization: '承办社', sponsorOrganization: '赞助社' }
    expect(activityValues(input)).toMatchObject({ hostOrganization: null, organizingOrganization: null, sponsorOrganization: null })
    expect(activityValues({ ...input, ...fields, hostOrganization: '  主办社  ' })).toMatchObject(fields)
    const registered = { ...base, ...fields, hasRegistrationEver: true }
    expect(validateActivityEdit(registered, [], input, now).values).toMatchObject(fields)
    expect(validateActivityEdit(registered, [], { ...input, hostOrganization: null, organizingOrganization: ' ', sponsorOrganization: '新赞助社' }, now).values)
      .toMatchObject({ hostOrganization: null, organizingOrganization: null, sponsorOrganization: '新赞助社' })
    expect(() => validateActivityEdit(registered, [], { ...input, hostOrganization: null }, base.startsAt)).toThrow('已开始')
  })

  it('limits organization fields to 60 Unicode characters and rejects other input types', async () => {
    for (const key of ['hostOrganization', 'organizingOrganization', 'sponsorOrganization']) {
      const errors = (value: unknown) => validate(plainToInstance(ActivityWriteInput, { ...input, [key]: value }))
      expect(await errors('🌷'.repeat(60))).toHaveLength(0)
      expect((await errors('🌷'.repeat(61))).map(error => error.property)).toContain(key)
      expect((await errors(123)).map(error => error.property)).toContain(key)
    }
  })

  it('accepts paired map coordinates including zero and rejects invalid pairs', async () => {
    expect(activityValues(input).locationLatitude).toBeNull()
    expect(activityValues({ ...input, locationLatitude: 0, locationLongitude: 0 })).toMatchObject({ locationLatitude: 0, locationLongitude: 0 })
    for (const coordinates of [
      { locationLatitude: 22 }, { locationLongitude: 114 },
      { locationLatitude: null, locationLongitude: 114 },
      { locationLatitude: 91, locationLongitude: 114 },
      { locationLatitude: 22, locationLongitude: -181 },
      { locationLatitude: Number.NaN, locationLongitude: 114 },
    ]) expect(() => activityValues({ ...input, ...coordinates })).toThrow('地图位置')
    expect((await validate(plainToInstance(ActivityWriteInput, { ...input, locationLatitude: '22', locationLongitude: 114 }))).length).toBeGreaterThan(0)
  })

  it('preserves coordinates for old clients with unchanged address and clears them for changed addresses', () => {
    const located = { ...base, locationLatitude: 22.5, locationLongitude: 114.1 }
    expect(validateActivityEdit(located, [], input, now).values).toMatchObject({ locationLatitude: 22.5, locationLongitude: 114.1 })
    expect(validateActivityEdit(located, [], { ...input, location: '另一个地点' }, now).values).toMatchObject({ locationLatitude: null, locationLongitude: null })
    expect(validateActivityEdit(located, [], { ...input, locationLatitude: null, locationLongitude: null }, now).values).toMatchObject({ locationLatitude: null, locationLongitude: null })
    expect(() => validateActivityEdit(located, [], { ...input, locationLatitude: 23 }, now)).toThrow('地图位置')
  })

  it('locks map coordinates after activity start and preserves them for contact-only old clients', () => {
    const located = { ...base, locationLatitude: 22.5, locationLongitude: 114.1 }
    expect(validateActivityEdit(located, [], { ...input, consultationContact: '新联系方式' }, base.startsAt).values.locationLatitude).toBe(22.5)
    expect(() => validateActivityEdit(located, [], { ...input, locationLatitude: 23, locationLongitude: 114.1 }, base.startsAt)).toThrow('已开始')
  })
  it('validates time, fees, cover and choices', () => {
    expect(activityValues(input).registrationDeadline).toBeNull()
    const invalid: ActivityWriteInput[] = [
      { ...input, endsAt: input.startsAt }, { ...input, registrationDeadline: input.endsAt },
      { ...input, feeType: 'paid' }, { ...input, feeAmountCents: 100 },
      { ...input, coverUrl: 'javascript:alert(1)' },
      { ...input, questions: [{ type: 'single', prompt: '选一个', required: true, options: [] }] },
      { ...input, questions: [{ type: 'multiple', prompt: '选几个', required: true, options: ['甲', '甲'] }] },
      { ...input, questions: [{ type: 'short_text', prompt: '介绍', required: false, options: ['甲'] }] }
    ]
    for (const value of invalid) expect(() => activityValues(value)).toThrow()
    expect(activityValues({ ...input, feeType: 'paid', feeAmountCents: 100 }).feeAmountCents).toBe(100)
  })

  it('DTO rejects omitted required values, oversized integers and malformed nested questions', async () => {
    expect(await validate(plainToInstance(ActivityWriteInput, input))).toHaveLength(0)
    for (const body of [{ ...input, title: '   ' }, { ...input, capacity: 1.5 }, { ...input, feeAmountCents: 4294967296 }, { ...input, questions: [{}] }, { ...input, startsAt: 'bad' }, { ...input, startsAt: '2030-01-02T08:00:00' }, { ...input, endsAt: '2030-01-02T10:00:00' }, { ...input, registrationDeadline: '2030-01-02' }]) {
      expect((await validate(plainToInstance(ActivityWriteInput, body))).length).toBeGreaterThan(0)
    }
  })

  it('requires owner and never grants another member private management access', () => {
    expect(() => requireOrganizer(base, 'owner')).not.toThrow()
    expect(() => requireOrganizer(base, 'other')).toThrow('仅活动发起人')
    expect(() => requireOrganizer(undefined, 'owner')).toThrow('活动不存在')
  })

  it('permanently locks existing question content, deletion and fees even when all registrations cancelled', () => {
    const q = { id: 'question', type: 'single', prompt: '选一个', required: true, options: ['甲', '乙'] } as Question
    const locked = { ...base, hasRegistrationEver: true, activeRegistrationCount: 0 }
    const body = { ...input, questions: [{ id: q.id, type: 'single' as const, prompt: q.prompt, required: true, options: q.options }] }
    expect(() => validateActivityEdit(locked, [q], body, now)).not.toThrow()
    for (const change of [{ ...body, questions: [] },
      ...[{ options: ['甲'] }, { prompt: '新标题' }, { required: false }, { type: 'multiple' as const }].map(change => ({ ...body, questions: [{ ...body.questions[0], ...change }] })),
      { ...body, feeType: 'paid' as const, feeAmountCents: 100 }]) {
      expect(() => validateActivityEdit(locked, [q], change, now)).toThrow('已有报名记录')
    }
  })

  it('allows inserting private required questions and reordering existing questions after registration', () => {
    const questions = ['first', 'second'].map(id => ({ id, type: 'short_text', prompt: id, required: false, options: null, publicToParticipants: false })) as Question[]
    const added = { type: 'long_text' as const, prompt: '新增必填', required: true }
    const locked = { ...base, hasRegistrationEver: true }
    const body = { ...input, questions: [questions[1], added, questions[0]] }
    expect(validateActivityEdit(locked, questions, body, now).sameQuestions).toBe(false)
    expect(() => validateActivityEdit(locked, questions, { ...body, questions: [questions[1], { ...added, publicToParticipants: true }, questions[0]] }, now)).toThrow('不能将私密填写项改为公开')
    expect(() => validateActivityEdit(locked, questions, body, base.startsAt)).toThrow('已开始')
  })

  it('rejects foreign question ids, overbooking capacity and past starts', () => {
    expect(() => validateActivityEdit(base, [], { ...input, questions: [{ id: 'foreign', type: 'short_text', required: false, prompt: '题目' }] }, now)).toThrow('不属于')
    expect(() => validateActivityEdit({ ...base, activeRegistrationCount: 2 }, [], { ...input, capacity: 1 }, now)).toThrow('人数上限')
    expect(() => validateActivityEdit(base, [], { ...input, startsAt: now.toISOString() }, now)).toThrow('开始时间')
  })

  it('allows only contact changes after start and rejects edits after end/cancellation/removal', () => {
    const started = new Date('2030-01-02T09:00:00Z')
    expect(() => validateActivityEdit(base, [], { ...input, consultationContact: '新联系方式', registrationDeadline: input.startsAt }, started)).not.toThrow()
    expect(() => validateActivityEdit(base, [], { ...input, title: '改标题' }, started)).toThrow('仅可修改')
    expect(() => validateActivityEdit(base, [], input, base.endsAt)).toThrow('已结束')
    expect(() => validateActivityEdit({ ...base, lifecycle: 'cancelled' }, [], input, now)).toThrow('已取消或下架')
    expect(() => validateActivityEdit({ ...base, moderation: 'removed' }, [], input, now)).toThrow('已取消或下架')
  })

  it('lets an expired draft move to valid future dates without weakening published activity locks', () => {
    const expired = { ...base, startsAt: new Date('2029-01-01'), endsAt: new Date('2029-01-02') }
    expect(() => validateActivityEdit({ ...expired, lifecycle: 'draft' }, [], input, now)).not.toThrow()
    expect(() => validateActivityEdit(expired, [], input, now)).toThrow('已结束')
    expect(() => validateActivityEdit({ ...expired, lifecycle: 'draft' }, [], { ...input, startsAt: '2029-01-01T00:00:00Z' }, now)).toThrow('开始时间须晚于')
  })

  it('all management routes require a valid identity before database access', async () => {
    const requireIdentity = vi.fn().mockRejectedValue(new Error('登录已过期'))
    const database = { get db() { throw new Error('must not touch database') } } as unknown as FlowDatabase
    const service = new OrganizerService(database, { require: requireIdentity } as unknown as IdentityService)
    for (const call of [() => service.create(input), () => service.edit('id', input), () => service.publish('id'), () => service.cancel('id', '原因'), () => service.detail('id'), () => service.list(), () => service.roster('id'), () => service.notifications(), () => service.readNotification('id')]) {
      await expect(call()).rejects.toThrow('登录已过期')
    }
    expect(requireIdentity).toHaveBeenCalledTimes(9)
  })
})
