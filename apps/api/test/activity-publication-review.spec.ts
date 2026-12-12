import 'reflect-metadata'
import { HttpException } from '@nestjs/common'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
import { OrganizerService } from '../src/flow/organizer.js'
import type { FlowDatabase } from '../src/flow/common.js'
import type { IdentityService } from '../src/flow/identity.js'
import type { ContentSafetyService } from '../src/content-safety/service.js'
import { type PublicationReviewJob, PublicationReviewService } from '../src/content-safety/publication-review.js'

const memberId = '11111111-1111-4111-8111-111111111111'
const member = { id: memberId, boundPhone: '19900000000', avatarUrl: '/avatar.png', displayName: '合成会员',
  avatarSetByUser: true, nameSetByUser: true }
const activityId = '44444444-4444-4444-8444-444444444444'
const reference = (id: string) => `/api/v1/media/covers/${memberId}_${id}_review.png`
const cover = reference('22222222-2222-4222-8222-222222222222')
const original = reference('33333333-3333-4333-8333-333333333333')
const extra = reference('55555555-5555-4555-8555-555555555555')
const replacement = reference('66666666-6666-4666-8666-666666666666')
const rejected = new HttpException({ code: 'CONTENT_REJECTED', message: '内容未通过审核' }, 422)
const pending = new HttpException({ code: 'CONTENT_REVIEW_PENDING', message: '图片正在审核' }, 409)

function harness(...reads: unknown[][]) {
  const query: Record<string, unknown> = {}
  for (const step of ['from', 'where', 'limit', 'orderBy', 'for']) query[step] = vi.fn().mockReturnValue(query)
  query.then = (next: (value: unknown) => unknown) => Promise.resolve(reads.shift() ?? []).then(next)
  const client = { select: vi.fn().mockReturnValue(query), transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(client)) }
  const database = { db: client } as unknown as FlowDatabase
  const require = vi.fn().mockResolvedValue(member)
  const checkText = vi.fn().mockResolvedValue(undefined)
  const checkImage = vi.fn().mockResolvedValue(undefined)
  const enqueue = vi.fn().mockResolvedValue({ id: 'review-id', state: 'pending' })
  const getByTarget = vi.fn().mockResolvedValue(undefined)
  const register = vi.fn<(kind: string, handler: (job: PublicationReviewJob) => Promise<void>) => void>()
  const service = new OrganizerService(database, { require } as unknown as IdentityService, undefined, undefined,
    { checkText, checkImage } as unknown as ContentSafetyService, { enqueue, getByTarget, register } as unknown as PublicationReviewService)
  return { service, require, checkText, checkImage, enqueue, getByTarget, register, reads }
}

describe('activity image publication review', () => {
  it('replaces a failed snapshot on edit even with the default activity key and deduplicates retries', async () => {
    const saved = { id: 'review-id', kind: 'activity', memberId, targetId: activityId, requestKey: activityId,
      title: '原活动', references: [cover], payload: { snapshot: 'old' }, state: 'failed', message: '审核超时', rejectedIndices: [] }
    const set = vi.fn((values: object) => { Object.assign(saved, values); return { where: () => undefined } })
    const tx = {
      insert: () => tx, values: () => tx, onDuplicateKeyUpdate: () => undefined,
      select: () => tx, from: () => tx, where: () => tx, limit: () => tx, for: () => [saved],
      update: () => ({ set }),
    }
    const service = new PublicationReviewService({ db: { transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } } as unknown as FlowDatabase)
    const submit = (snapshot: string) => service.enqueue(memberId, 'activity', activityId, activityId, '新活动', [extra], { snapshot })
    expect((await submit('old')).state).toBe('failed')
    const edited = await submit('new')
    expect(edited).toMatchObject({ id: 'review-id', state: 'pending', title: '新活动', references: [extra], message: null })
    expect(saved.payload.snapshot).toBe('new')
    expect(await submit('new')).toEqual(edited)
    expect(set).toHaveBeenCalledTimes(1)
  })

  it('keeps staged bytes private until a public activity references them', async () => {
    const h = harness([], [{ id: activityId }])
    const temp = await mkdtemp(join(tmpdir(), 'huiju-activity-publication-review-'))
    vi.stubEnv('LOCAL_COVER_DIRECTORY', temp)
    try {
      const bytes = await sharp({ create: { width: 40, height: 32, channels: 3, background: '#172ef0' } }).png().toBuffer()
      const { coverUrl } = await h.service.uploadCover({ mimeType: 'image/png', base64: bytes.toString('base64') }, 'owner', true)
      expect(h.checkImage).not.toHaveBeenCalled()
      const name = coverUrl.split('/').at(-1)!
      expect(name).toMatch(/_review\.png$/)
      await expect(h.service.coverImage(name)).rejects.toMatchObject({ response: { code: 'NOT_FOUND' } })
      await expect(h.service.ownCoverImage(name, 'owner')).resolves.toEqual(bytes)
      h.require.mockResolvedValueOnce({ ...member, id: activityId })
      await expect(h.service.ownCoverImage(name, 'other')).rejects.toMatchObject({ response: { code: 'NOT_FOUND' } })
      await expect(h.service.coverImage(name)).resolves.toEqual(bytes)
    } finally {
      vi.unstubAllEnvs()
      await rm(temp, { recursive: true, force: true })
    }
  })

  it('submits one job and tracks both cover assets under the first visible image', async () => {
    const draft = { id: activityId, organizerMemberId: memberId, title: '扩展数字化会聚', description: '一起交流',
      coverUrl: cover, imageUrls: { urls: [cover, extra], coverSourceUrl: original }, lifecycle: 'draft',
      moderation: 'normal', location: '一楼', consultationContact: '微信咨询', startsAt: new Date('2099-01-01T11:00:00Z'),
      endsAt: new Date('2099-01-01T12:00:00Z'), feeType: 'free', feeAmountCents: null }
    const h = harness([draft], [], [{ isRegistered: true }])
    const internal = h.service as unknown as {
      checkImages: (...args: unknown[]) => Promise<void>
      checkPublicImages: (urls: string[], actorId: string) => Promise<void>
      completePublication: (...args: unknown[]) => Promise<void>
    }
    vi.spyOn(internal, 'checkImages').mockResolvedValue(undefined)
    const review = vi.spyOn(internal, 'checkPublicImages').mockImplementation(async ([url]) => {
      if (url === original) throw rejected
      if (url === extra) throw pending
    })
    const complete = vi.spyOn(internal, 'completePublication').mockResolvedValue(undefined)
    h.service.onModuleInit()
    const processReview = h.register.mock.calls[0]![1]
    await expect(h.service.submitForReview(activityId, 'submit-key', 'owner')).resolves.toMatchObject({ state: 'pending' })
    expect(h.checkText).toHaveBeenCalledWith(memberId, 3, expect.arrayContaining(['扩展数字化会聚']))
    const [actor, kind, targetId, requestKey, title, references, payload] = h.enqueue.mock.calls[0]!
    expect(references).toEqual([cover, extra])
    const job = { id: 'review-id', memberId: actor, kind, targetId, requestKey, title, references, payload } as PublicationReviewJob
    h.getByTarget.mockResolvedValueOnce({ id: 'review-id', state: 'pending' })
    h.reads.push([draft])
    await expect(h.service.submitForReview(activityId, 'submit-key', 'owner')).resolves.toMatchObject({ id: 'review-id', state: 'pending' })
    expect(h.checkText).toHaveBeenCalledTimes(1)
    expect(h.enqueue).toHaveBeenCalledTimes(1)
    h.reads.push([draft], [])
    await expect(processReview(job)).rejects.toMatchObject({ indices: [0] })
    expect(review.mock.calls.map(([urls]) => urls[0])).toEqual([cover, original, extra])
    expect(complete).not.toHaveBeenCalled()

    h.reads.push([{ ...draft, title: '审核期间变动' }], [])
    await expect(processReview(job)).rejects.toMatchObject({ response: { code: 'ACTIVITY_CHANGED_RETRY' } })
    expect(complete).not.toHaveBeenCalled()

    review.mockResolvedValue(undefined)
    h.reads.push([draft], [])
    await processReview({ ...job, references: [replacement, extra] })
    expect(complete).toHaveBeenCalledWith(activityId, memberId, expect.any(Function),
      { coverUrl: replacement, imageUrls: { urls: [replacement, extra], coverSourceUrl: replacement } })
  })
})
