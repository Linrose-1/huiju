import 'reflect-metadata'
import { HttpException } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { ActivityService } from '../src/flow/activity.js'
import { OrganizerService } from '../src/flow/organizer.js'
import { FeedbackService } from '../src/flow/feedback.js'
import { CircleService } from '../src/circle/service.js'
import type { ContentSafetyService } from '../src/content-safety/service.js'
import type { FlowDatabase } from '../src/flow/common.js'
import type { IdentityService } from '../src/flow/identity.js'

const member = {
  id: '11111111-1111-4111-8111-111111111111', boundPhone: '19900000001', avatarUrl: '/avatar.png',
  avatarSetByUser: true, displayName: '合成用户', nameSetByUser: true, kind: 'member',
}
const identity = { require: vi.fn().mockResolvedValue(member) } as unknown as IdentityService
const rejected = new HttpException({ code: 'CONTENT_REJECTED', message: '内容未通过审核' }, 422)
const pending = new HttpException({ code: 'CONTENT_REVIEW_PENDING', message: '图片正在审核' }, 409)
const activity = {
  id: 'activity-id', organizerMemberId: member.id, lifecycle: 'published', moderation: 'normal',
  title: '活动标题', description: '活动正文', location: '地点', consultationContact: '19900000001 私密联系',
  startsAt: new Date('2099-01-01T01:00:00Z'), endsAt: new Date('2099-01-01T02:00:00Z'),
  coverUrl: null, registrationDeadline: null, capacity: null, feeType: 'free', feeAmountCents: null,
  activeRegistrationCount: 0, registrationScope: 'all',
}

function safetyStub() {
  const checkText = vi.fn().mockResolvedValue(undefined)
  const checkImage = vi.fn().mockResolvedValue(undefined)
  return { checkText, checkImage, service: { checkText, checkImage } as unknown as ContentSafetyService }
}

function databaseStub(...reads: unknown[][]) {
  const query: Record<string, unknown> = {}
  for (const name of ['from', 'where', 'limit', 'orderBy', 'for']) query[name] = vi.fn().mockReturnValue(query)
  query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(reads.shift() ?? []).then(resolve)
  const db = {
    select: vi.fn().mockReturnValue(query),
    insert: vi.fn(), update: vi.fn(), delete: vi.fn(),
    transaction: vi.fn(async (run: (tx: unknown) => unknown) => run(db)),
  }
  return { db, database: { db } as unknown as FlowDatabase }
}

describe('content approval is enforced by public writes', () => {
  it('checks the activity text snapshot and rejects a concurrent edit before publishing', async () => {
    const draft = { ...activity, lifecycle: 'draft' }
    const { db, database } = databaseStub([draft], [{ isRegistered: true }], [], [{ ...draft, title: '并发提交的未审核文本' }],
      [member], [{ isRegistered: true }], [])
    const { checkText, service: safety } = safetyStub()
    const organizer = new OrganizerService(database, identity, undefined, undefined, safety)
    await expect(organizer.publish(draft.id, 'token')).rejects.toMatchObject({ response: { code: 'ACTIVITY_CHANGED_RETRY' } })
    expect(checkText).toHaveBeenCalledWith(member.id, 3, expect.arrayContaining(['活动标题', '活动正文', '地点']))
    expect(checkText.mock.calls[0][2]).not.toContain(activity.consultationContact)
    expect(db.update).not.toHaveBeenCalled()
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('screens circle posts and replies before writing them', async () => {
    const { db, database } = databaseStub([], [{ id: 'post', moderation: 'normal' }])
    const { checkText, service: safety } = safetyStub()
    checkText.mockRejectedValue(rejected)
    const circle = new CircleService(database, identity, safety)
    await expect(circle.save({ requestId: 'request', category: 'store', title: '标题', body: '正文', storeName: '店名', imageIds: [] }))
      .rejects.toBe(rejected)
    await expect(circle.comment('post', { body: ' 回帖 ' })).rejects.toBe(rejected)
    expect(checkText).toHaveBeenNthCalledWith(1, member.id, 3, ['标题', '正文', null, null, null, '店名'])
    expect(checkText).toHaveBeenNthCalledWith(2, member.id, 2, ['回帖'])
    expect(db.transaction).not.toHaveBeenCalled()
  })

  it('screens activity comments, reviews and edits before records change', async () => {
    const old = { memberId: member.id, deletedAt: null }
    const { db, database } = databaseStub([activity], [{ ...activity, endsAt: new Date(0) }], [{ status: 'active', attended: true, currentRegisteredAt:new Date(0), attendedAt:new Date(1) }], [], [old])
    const { checkText, service: safety } = safetyStub()
    checkText.mockRejectedValue(rejected)
    const feedback = new FeedbackService(database, identity, safety)
    await expect(feedback.createComment('activity', { content: ' 评论 ' })).rejects.toBe(rejected)
    await expect(feedback.createReview('activity', { content: '点评', score: 5 })).rejects.toBe(rejected)
    await expect(feedback.change('comment', 'comment', { content: '修改后的文字' })).rejects.toBe(rejected)
    expect(checkText.mock.calls).toEqual([[member.id, 2, ['评论']], [member.id, 2, ['点评']], [member.id, 2, ['修改后的文字']]])
    expect(db.transaction).not.toHaveBeenCalled()
  })

  it('checks only participant-visible free-text answers and detects a visibility race', async () => {
    const questions = [
      { id: 'visible', type: 'short_text', prompt: '单位', publicToParticipants: true },
      { id: 'private', type: 'short_text', prompt: '备注', publicToParticipants: false },
      { id: 'contact', type: 'short_text', prompt: '联系电话', publicToParticipants: true },
      { id: 'choice', type: 'single', prompt: '选择', options: ['发布时已审核的选项'], publicToParticipants: true },
    ]
    const changed = questions.map(question => question.id === 'private' ? { ...question, publicToParticipants: true } : question)
    const { db, database } = databaseStub([activity], [], questions, [activity], [member], [], changed)
    const { checkText, service: safety } = safetyStub()
    const registration = new ActivityService(database, identity, undefined, undefined, safety)
    const answers = [
      { questionId: 'visible', value: '公开作答' }, { questionId: 'private', value: '私密作答' },
      { questionId: 'contact', value: '19900000001' }, { questionId: 'choice', value: '发布时已审核的选项' },
    ]
    await expect(registration.write('activity', 'token', 'register', { answers, contactPhone: '19900000001' }))
      .rejects.toMatchObject({ response: { code: 'REGISTRATION_CHANGED_RETRY' } })
    expect(checkText.mock.calls).toEqual([[member.id, 3, ['公开作答']]])
    expect(db.insert).not.toHaveBeenCalled()
    expect(db.update).not.toHaveBeenCalled()
  })

  it('blocks a pending activity cover or circle image before either writable storage path', async () => {
    const { db, database } = databaseStub()
    const { checkImage, service: safety } = safetyStub()
    checkImage.mockRejectedValue(pending)
    const image = await sharp({ create: { width: 10, height: 8, channels: 3, background: 'white' } }).png().toBuffer()
    const draft = { mimeType: 'image/png', base64: image.toString('base64') }
    await expect(new OrganizerService(database, identity, undefined, undefined, safety).uploadCover(draft)).rejects.toBe(pending)
    await expect(new CircleService(database, identity, safety).upload(draft)).rejects.toBe(pending)
    expect(checkImage.mock.calls).toEqual([[member.id, 3, image, 'image/png'], [member.id, 3, image, 'image/png']])
    expect(db.transaction).not.toHaveBeenCalled()
  })
})
