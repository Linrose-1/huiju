import { HttpException, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, lte, sql } from 'drizzle-orm'
import { fail } from '../common/errors.js'
import { publicationReviews as reviews } from '../database/schema/content-safety.js'
import { FlowDatabase } from '../database/service.js'
import type { PublicationReviewDto } from './publication-review-dto.js'

type Review = typeof reviews.$inferSelect
type Kind = Review['kind']
type Handler = (job: PublicationReviewJob) => Promise<void>
export type PublicationReviewJob = Pick<Review, 'id' | 'memberId' | 'kind' | 'targetId' | 'requestKey' | 'title' | 'references' | 'payload'>

class ImagesAwaitingReview extends Error {}
class ImagesRequireReplacement extends Error {
  constructor(readonly indices: number[]) { super('Images require replacement') }
}

const logger = new Logger('PublicationReview')
const pollMs = 5_000
const pendingLimit = 40 * 60_000
const leaseMs = 4 * 60_000
const later = (delay: number) => new Date(Date.now() + delay)
const notFound = () => fail('NOT_FOUND', '发布审核记录不存在', 404)

function businessError(error: unknown) {
  if (!(error instanceof HttpException)) return undefined
  const response = error.getResponse()
  if (typeof response !== 'object') return undefined
  return response as { code?: string; message?: string }
}

export async function reviewImages(references: string[], check: (reference: string, index: number) => Promise<void>) {
  const rejected: number[] = []
  let waiting = false
  let unavailable: unknown
  for (const [index, reference] of references.entries()) {
    try {
      await check(reference, index)
    } catch (error) {
      const code = businessError(error)?.code
      if (code === 'CONTENT_REJECTED') rejected.push(index)
      else if (code === 'CONTENT_REVIEW_PENDING') waiting = true
      else if (code === 'CONTENT_CHECK_UNAVAILABLE') unavailable ??= error
      else throw error
    }
  }
  if (rejected.length) throw new ImagesRequireReplacement(rejected)
  if (unavailable) throw unavailable
  if (waiting) throw new ImagesAwaitingReview()
}

function present(row: Review): PublicationReviewDto {
  return {
    id: row.id, kind: row.kind, targetId: row.targetId, title: row.title, state: row.state,
    rejectedIndices: row.rejectedIndices, references: row.references,
    referenceCount: row.references.length, message: row.message,
  }
}

@Injectable()
export class PublicationReviewService implements OnModuleInit, OnModuleDestroy {
  private readonly handlers = new Map<Kind, Handler>()
  private timer?: ReturnType<typeof setInterval>
  private running?: Promise<void>

  constructor(private readonly database: FlowDatabase) {}

  register(kind: Kind, handler: Handler) {
    if (this.handlers.has(kind)) throw new Error('Duplicate publication review handler')
    this.handlers.set(kind, handler)
  }

  onModuleInit() {
    if (!process.env.DATABASE_URL) return
    this.timer = setInterval(() => {
      void this.runDue().catch(() => logger.warn('Could not process pending publications'))
    }, pollMs)
    this.timer.unref()
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer)
    await this.running?.catch(() => undefined)
  }

  async enqueue(memberId: string, kind: Kind, targetId: string, requestKey: string, title: string, references: string[], payload: unknown) {
    const db = this.database.db
    const now = new Date()
    const key = and(eq(reviews.memberId, memberId), eq(reviews.kind, kind), eq(reviews.targetId, targetId))
    return db.transaction(async tx => {
      const next = {
        requestKey, title, references, payload, state: 'pending' as const, rejectedIndices: [],
        message: null, lease: null, scheduledAt: now, deadline: later(pendingLimit), createdAt: now,
      }
      await tx.insert(reviews).values({ id: randomUUID(), memberId, kind, targetId, ...next })
        .onDuplicateKeyUpdate({ set: { id: sql`${reviews.id}` } })
      const [row] = await tx.select().from(reviews).where(key).limit(1).for('update')
      if (!row) fail('PUBLICATION_REQUEST_CONFLICT', '该发布请求已经用于其他内容，请重新提交', 409)
      // Older clients use the activity ID as the key even after editing a failed draft.
      const edited = kind === 'activity' && requestKey === targetId
        && (row.payload as { snapshot?: string } | null)?.snapshot !== (payload as { snapshot?: string } | null)?.snapshot
      if (row.state === 'failed' && (row.requestKey !== requestKey || edited)) {
        await tx.update(reviews).set(next).where(eq(reviews.id, row.id))
        return present({ ...row, ...next })
      }
      return present(row)
    })
  }

  async list(memberId: string, offset: number, limit: number) {
    const rows = await this.database.db.select().from(reviews).where(eq(reviews.memberId, memberId))
      .orderBy(desc(reviews.createdAt), desc(reviews.id)).offset(offset).limit(limit + 1)
    return { items: rows.slice(0, limit).map(present), hasMore: rows.length > limit }
  }

  async read(memberId: string, id: string) {
    const [row] = await this.database.db.select().from(reviews)
      .where(and(eq(reviews.memberId, memberId), eq(reviews.id, id))).limit(1)
    if (!row) return notFound()
    return present(row)
  }

  async getByTarget(memberId: string, kind: Kind, targetId: string) {
    const [row] = await this.database.db.select().from(reviews)
      .where(and(eq(reviews.memberId, memberId), eq(reviews.kind, kind), eq(reviews.targetId, targetId))).limit(1)
    return row ? present(row) : undefined
  }

  async replace(memberId: string, id: string, index: number, reference: string) {
    return this.database.db.transaction(async tx => {
      const [row] = await tx.select().from(reviews).where(and(eq(reviews.memberId, memberId), eq(reviews.id, id))).limit(1).for('update')
      if (!row) return notFound()
      if (!row.rejectedIndices.includes(index) && row.references[index] === reference) return present(row)
      if (row.state !== 'needs_replacement' || !row.rejectedIndices.includes(index)) {
        fail('PUBLICATION_REVIEW_CHANGED', '审核状态已变化，请刷新后重试', 409)
      }
      const valid = row.kind === 'circle' ? /^[a-f\d-]{36}$/i : /^\/api\/v1\/media\/covers\/[a-f\d_-]+(?:_review)?\.(?:jpg|png)$/i
      if (!valid.test(reference) || row.references.includes(reference)) fail('INVALID_IMAGE', '请选择不同的图片', 400)
      const references = row.references.map((value, position) => position === index ? reference : value)
      const rejectedIndices = row.rejectedIndices.filter(position => position !== index)
      const next = {
        references, state: rejectedIndices.length ? 'needs_replacement' as const : 'pending' as const,
        rejectedIndices, message: rejectedIndices.length ? row.message : null, lease: null,
        scheduledAt: new Date(), deadline: later(pendingLimit),
      }
      await tx.update(reviews).set(next).where(eq(reviews.id, id))
      return present({ ...row, ...next })
    })
  }

  async retry(memberId: string, id: string) {
    await this.database.db.update(reviews).set({
      state: 'pending', rejectedIndices: [], message: null, lease: null, scheduledAt: new Date(), deadline: later(pendingLimit),
    }).where(and(eq(reviews.memberId, memberId), eq(reviews.id, id), eq(reviews.state, 'failed')))
    return this.read(memberId, id)
  }

  runDue() {
    return this.running ??= this.processDue().finally(() => { this.running = undefined })
  }

  private async processDue() {
    const db = this.database.db
    const rows = await db.select().from(reviews)
      .where(and(eq(reviews.state, 'pending'), lte(reviews.scheduledAt, new Date())))
      .orderBy(asc(reviews.scheduledAt), asc(reviews.id)).limit(4)
    await Promise.allSettled(rows.map(row => this.processOne(row))).then(results => {
      if (results.some(result => result.status === 'rejected')) logger.warn('Could not persist a publication review attempt')
    })
  }

  private async processOne(row: Review) {
    const db = this.database.db
    const handler = this.handlers.get(row.kind)
    if (!handler) return
    const lease = randomUUID()
    const [claim] = await db.update(reviews).set({ lease, scheduledAt: later(leaseMs) })
      .where(and(eq(reviews.id, row.id), eq(reviews.state, 'pending'), lte(reviews.scheduledAt, new Date())))
    if (claim.affectedRows !== 1) return
    let result: Partial<Review> = { state: 'published', message: null, rejectedIndices: [] }
    try {
      await handler(row)
    } catch (error) {
      const failure = businessError(error)
      if (error instanceof ImagesRequireReplacement) {
        result = { state: 'needs_replacement', rejectedIndices: error.indices, message: '请替换未通过审核的图片' }
      } else if (error instanceof ImagesAwaitingReview || failure?.code === 'CONTENT_CHECK_UNAVAILABLE') {
        result = new Date() < row.deadline
          ? { state: 'pending', scheduledAt: later(failure ? 30_000 : pollMs) }
          : { state: 'failed', message: '审核超时，请重新提交' }
      } else if (failure?.message) {
        result = { state: 'failed', message: failure.message.slice(0, 200) }
      } else {
        logger.warn('Publication attempt failed before completion')
        result = new Date() < row.deadline
          ? { state: 'pending', scheduledAt: later(30_000) }
          : { state: 'failed', message: '暂时无法完成发布，请重新提交' }
      }
    }
    await db.update(reviews).set({ ...result, lease: null }).where(and(eq(reviews.id, row.id), eq(reviews.lease, lease)))
  }
}
