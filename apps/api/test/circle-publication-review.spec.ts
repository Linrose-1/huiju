import 'reflect-metadata'
import { HttpException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CircleService } from '../src/circle/service.js'
import type { CircleWriteInput } from '../src/circle/dto.js'
import type { PublicationReviewJob, PublicationReviewService } from '../src/content-safety/publication-review.js'
import type { ContentSafetyService } from '../src/content-safety/service.js'
import type { FlowDatabase } from '../src/flow/common.js'
import type { IdentityService } from '../src/flow/identity.js'
import { circleImages, circlePostImages, circlePosts } from '../src/database/schema/circle.js'

const member = { id: randomUUID(), boundPhone: '19900000001', avatarUrl: '/avatar.png',
  avatarSetByUser: true, displayName: '合成用户', nameSetByUser: true, kind: 'member' }
const temporaryDirectories: string[] = []
const storedImage = () => {
  const id = randomUUID()
  return { id, ownerId: member.id, filename: id + '.png' }
}
const input = (imageIds: string[]): CircleWriteInput => ({
  requestId: randomUUID(), category: 'service', title: '合成帖子', body: '图文内容', imageIds,
})

function fixture() {
  const reads: unknown[][] = []
  const query: Record<string, unknown> = {}
  for (const method of ['from', 'where', 'limit', 'for', 'innerJoin']) query[method] = vi.fn().mockReturnValue(query)
  query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(reads.shift() ?? []).then(resolve)
  const insert = vi.fn((table: unknown) => ({ values: (values: unknown) => { writes.push({ table, values }) } }))
  const writes: { table: unknown; values: unknown }[] = []
  const db = { select: vi.fn().mockReturnValue(query), insert, delete: vi.fn().mockReturnValue({ where: vi.fn() }),
    transaction: vi.fn(async (run: (tx: unknown) => unknown) => run(db)) }
  const identity = { require: vi.fn(async (header?: string) => header ? member : undefined) }
  const safety = { checkText: vi.fn().mockResolvedValue(undefined), checkImage: vi.fn().mockResolvedValue(undefined) }
  let run: (job: PublicationReviewJob) => Promise<void>
  const publications = {
    enqueue: vi.fn().mockResolvedValue({ status: 'pending' }),
    getByTarget: vi.fn().mockResolvedValue(undefined),
    register: vi.fn((_kind: string, handler: typeof run) => { run = handler }),
  }
  const circle = new CircleService({ db } as unknown as FlowDatabase, identity as unknown as IdentityService,
    safety as unknown as ContentSafetyService, publications as unknown as PublicationReviewService)
  circle.onModuleInit()
  return { circle, publications, safety, reads, writes, run: (job: PublicationReviewJob) => run(job) }
}

async function isolatedDirectory() {
  const directory = await mkdtemp(join(tmpdir(), 'huiju-circle-review-'))
  temporaryDirectories.push(directory)
  vi.stubEnv('LOCAL_CIRCLE_DIRECTORY', directory)
  return directory
}

afterEach(async () => {
  vi.unstubAllEnvs()
  for (const directory of temporaryDirectories.splice(0)) await rm(directory, { recursive: true, force: true })
})

describe('circle publication review', () => {
  it('enqueues only owned image references and retains a stable public ID across the same request', async () => {
    const { circle, publications, safety, reads, writes } = fixture()
    const image = storedImage()
    const post = input([image.id])
    reads.push([], [{ ...image, ownerId: randomUUID() }])
    await expect(circle.submitForReview(post, 'token')).rejects.toMatchObject({ response: { code: 'INVALID_IMAGE' } })
    expect(publications.enqueue).not.toHaveBeenCalled()
    expect(safety.checkText).not.toHaveBeenCalled()
    reads.push([], [image], [], [image])
    await circle.submitForReview(post, 'token')
    await circle.submitForReview({ ...post, requestId: post.requestId.toUpperCase(), imageIds: [image.id.toUpperCase()] }, 'token')
    const [first, second] = publications.enqueue.mock.calls
    expect(first).toEqual([member.id, 'circle', expect.stringMatching(/^[a-f0-9-]{36}$/), post.requestId, post.title,
      post.imageIds, expect.objectContaining({ body: post.body })])
    expect(second).toEqual(first)
    const submitted = { id: randomUUID(), state: 'pending', targetId: first![2] }
    publications.getByTarget.mockResolvedValueOnce(submitted)
    reads.push([])
    await expect(circle.submitForReview(post, 'token')).resolves.toBe(submitted)
    expect(publications.getByTarget).toHaveBeenLastCalledWith(member.id, 'circle', submitted.targetId)
    expect(publications.enqueue).toHaveBeenCalledTimes(2)
    expect(safety.checkText).toHaveBeenCalledTimes(2)
    expect(writes).toEqual([])
    expect(safety.checkImage).not.toHaveBeenCalled()
  })

  it('continues reviewing ordered pictures, writes only after every pass and recovers a completed retry', async () => {
    const directory = await isolatedDirectory()
    const [early, late, replacement] = [storedImage(), storedImage(), storedImage()]
    await Promise.all([early, late, replacement].map((image, index) => writeFile(join(directory, image.filename), String(index))))
    const { circle, publications, safety, reads, writes, run } = fixture()
    const draft = input([early.id, late.id])
    reads.push([], [late, early])
    await circle.submitForReview(draft, 'token')
    const [memberId, kind, targetId, requestKey, title, references, payload] = publications.enqueue.mock.calls[0]!
    const job = { id: randomUUID(), memberId, kind, targetId, requestKey, title, references, payload } as PublicationReviewJob
    const pending = new HttpException({ code: 'CONTENT_REVIEW_PENDING' }, 409)
    const rejected = new HttpException({ code: 'CONTENT_REJECTED' }, 422)
    safety.checkImage.mockImplementation(async (_member, _scene, bytes: Buffer) => {
      if (bytes.toString() === '0') throw pending
      if (bytes.toString() === '1') throw rejected
    })
    reads.push([], [late, early])
    await expect(run(job)).rejects.toMatchObject({ indices: [1] })
    expect(safety.checkImage.mock.calls.map(call => call[2].toString())).toEqual(['0', '1'])
    expect(writes).toEqual([])
    safety.checkImage.mockResolvedValue(undefined)
    reads.push([], [replacement, early], [member], [], [early, replacement])
    await run({ ...job, references: [early.id, replacement.id] })
    expect(writes).toEqual([
      { table: circlePosts, values: expect.objectContaining({ id: targetId, requestId: draft.requestId, authorId: member.id }) },
      { table: circlePostImages, values: [
        expect.objectContaining({ position: 0, imageId: early.id, postId: targetId }),
        expect.objectContaining({ position: 1, imageId: replacement.id, postId: targetId }),
      ] },
    ])
    reads.push([{ id: targetId }])
    await run({ ...job, references: [early.id, replacement.id] })
    expect(writes).toHaveLength(2)
    expect(safety.checkImage).toHaveBeenCalledTimes(4)
  })

  it('stages a picture privately without starting a media review during upload', async () => {
    await isolatedDirectory()
    const { circle, safety, reads, writes } = fixture()
    const bytes = await sharp({ create: { width: 10, height: 8, channels: 3, background: 'white' } }).png().toBuffer()
    reads.push([member])
    const uploaded = await circle.upload({ base64: bytes.toString('base64'), mimeType: 'image/png' }, 'token', true)
    expect(safety.checkImage).not.toHaveBeenCalled()
    expect(writes).toEqual([{ table: circleImages, values: expect.objectContaining({ id: uploaded.id, ownerId: member.id }) }])
    const image = writes[0]!.values
    reads.push([image], [], [image], [])
    await expect(circle.image(uploaded.id)).rejects.toMatchObject({ response: { code: 'NOT_FOUND' } })
    await expect(circle.image(uploaded.id, 'token')).resolves.toMatchObject({ bytes, type: 'image/png' })
  })
})
