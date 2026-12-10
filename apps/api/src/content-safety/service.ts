import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { fail } from '../common/errors.js'
import { contentSafetyImages as images } from '../database/schema/content-safety.js'
import { wechatIdentities } from '../database/schema/members.js'
import { FlowDatabase } from '../database/service.js'
import { WechatAdapter } from '../flow/wechat.js'

type Scene = 1 | 2 | 3 | 4
type ImageType = 'image/png' | 'image/jpeg'
export type MediaVerdict = 'pass' | 'review' | 'risky' | 'failed'
const rejected = () => fail('CONTENT_REJECTED', '内容未通过审核，请修改后重试', 422)
const pending = () => fail('CONTENT_REVIEW_PENDING', '图片正在审核，请稍后重试', 409)
const unavailable = () => fail('CONTENT_CHECK_UNAVAILABLE', '内容审核暂不可用，请稍后重试', 503)
const minute = 60_000
const retryAfter = () => new Date(Date.now() + 35 * minute)
const retainVerdictUntil = () => new Date(Date.now() + 7 * 24 * 60 * minute)

function imageOrigin() {
  const value = process.env.WECHAT_CONTENT_MEDIA_ORIGIN
  try {
    const url = new URL(value ?? '')
    if (url.origin === value && url.protocol === 'https:' && url.hostname.includes('.')
      && !url.hostname.endsWith('.localhost') && !url.hostname.endsWith('.local')) return value
  } catch {
    // Configuration errors are reported through the same public error code.
  }
  return unavailable()
}

export function textBatches(fields: (string | null | undefined)[]) {
  const text = Array.from(fields.map(field => field?.trim()).filter(Boolean).join('\n'))
  const chunks: string[] = []
  for (let offset = 0; offset < text.length; offset += 2380) {
    const end = Math.min(offset + 2500, text.length)
    chunks.push(text.slice(offset, end).join(''))
    if (end === text.length) break
  }
  return chunks
}

/** Quarantined bytes are released to business code only after a verified image verdict. */
@Injectable()
export class ContentSafetyService implements OnModuleInit, OnModuleDestroy {
  private cleanupTimer?: ReturnType<typeof setInterval>

  constructor(private readonly database: FlowDatabase, private readonly wechat: WechatAdapter) {}

  onModuleInit() {
    if (!process.env.WECHAT_CONTENT_MEDIA_ORIGIN || !process.env.DATABASE_URL) return
    this.cleanupTimer = setInterval(() => { void this.expireImages().catch(() => undefined) }, 10 * minute)
    this.cleanupTimer.unref()
  }

  onModuleDestroy() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer)
  }

  private async expireImages() {
    const now = new Date()
    const db = this.database.db
    await db.update(images).set({ state: 'failed', bytes: null, expiresAt: retainVerdictUntil() })
      .where(and(inArray(images.state, ['pending', 'submitting']), lt(images.expiresAt, now)))
    await db.delete(images).where(and(inArray(images.state, ['pass', 'blocked', 'failed']), lt(images.expiresAt, now)))
  }

  private async openId(memberId: string) {
    const appId = process.env.WECHAT_MINIAPP_APP_ID
    if (!appId) return unavailable()
    const [identity] = await this.database.db.select({ openId: wechatIdentities.openId }).from(wechatIdentities)
      .where(and(eq(wechatIdentities.memberId, memberId), eq(wechatIdentities.appId, appId))).limit(1)
    if (!identity) return unavailable()
    return identity.openId
  }

  async checkText(memberId: string, scene: Scene, fields: (string | null | undefined)[]) {
    const batches = textBatches(fields)
    if (!batches.length) return
    const openId = await this.openId(memberId)
    for (const content of batches) {
      if (await this.wechat.checkContentText(openId, scene, content) !== 'pass') rejected()
    }
  }

  async checkImage(memberId: string, scene: Scene, bytes: Buffer, mime: ImageType) {
    const scope = String(scene)
    const origin = imageOrigin()
    if (!process.env.WECHAT_CONTENT_CALLBACK_TOKEN || !/^[A-Za-z0-9+/]{43}$/.test(process.env.WECHAT_CONTENT_CALLBACK_AES_KEY ?? '')) {
      return unavailable()
    }
    const db = this.database.db
    const digest = createHash('sha256').update(bytes).digest('hex')
    const now = new Date()
    const attempt = randomBytes(32).toString('hex')
    const claim = { id: randomUUID(), attempt, state: 'submitting' as const, expiresAt: new Date(now.valueOf() + minute) }
    const key = and(eq(images.memberId, memberId), eq(images.scope, scope), eq(images.digest, digest))
    const state = await db.transaction(async tx => {
      await tx.insert(images).values({ memberId, scope, digest, bytes, mime, ...claim })
        .onDuplicateKeyUpdate({ set: { id: sql`${images.id}` } })
      const [row] = await tx.select({
        id: images.id, attempt: images.attempt, state: images.state, expiresAt: images.expiresAt,
      }).from(images).where(key).limit(1).for('update')
      if (!row) return unavailable()
      if (row.attempt === attempt) return 'submit'
      if (row.state !== 'failed' && row.expiresAt > now) {
        return row.state === 'pass' || row.state === 'blocked' ? row.state : 'pending'
      }
      await tx.update(images).set({
        attempt, traceId: null, bytes, mime, state: 'submitting', expiresAt: claim.expiresAt,
      }).where(eq(images.id, row.id))
      return 'submit'
    })
    if (state === 'pass') return
    if (state === 'blocked') return rejected()
    if (state === 'pending') return pending()

    try {
      const traceId = await this.wechat.submitImageCheck(await this.openId(memberId), scene, origin + '/api/v1/wechat/content/media/' + attempt)
      const [result] = await db.update(images).set({ traceId, state: 'pending', expiresAt: retryAfter() })
        .where(and(eq(images.attempt, attempt), eq(images.state, 'submitting')))
      if (result.affectedRows !== 1) return unavailable()
    } catch (error) {
      await db.update(images).set({ state: 'failed', bytes: null, expiresAt: retainVerdictUntil() })
        .where(and(eq(images.attempt, attempt), eq(images.state, 'submitting')))
      throw error
    }
    return pending()
  }

  async media(attempt: string) {
    if (!/^[a-f0-9]{64}$/.test(attempt)) fail('NOT_FOUND', '图片不存在', 404)
    const [row] = await this.database.db.select({
      bytes: images.bytes, mime: images.mime, expiresAt: images.expiresAt,
    }).from(images).where(and(eq(images.attempt, attempt), inArray(images.state, ['pending', 'submitting']))).limit(1)
    if (!row?.bytes || row.expiresAt <= new Date()) fail('NOT_FOUND', '图片不存在', 404)
    return { bytes: row.bytes, mime: row.mime }
  }

  async recordResult(traceId: string, verdict: MediaVerdict) {
    const db = this.database.db
    await db.transaction(async tx => {
      const [row] = await tx.select({ id: images.id, state: images.state, expiresAt: images.expiresAt })
        .from(images).where(eq(images.traceId, traceId)).limit(1).for('update')
      // WeChat may deliver during the gap between accepting the submission and returning its trace ID.
      if (!row) return unavailable()
      if (row.state !== 'pending') return
      const state = row.expiresAt <= new Date() || verdict === 'failed' ? 'failed'
        : verdict === 'pass' ? 'pass' : 'blocked'
      await tx.update(images).set({ state, bytes: null, expiresAt: retainVerdictUntil() }).where(eq(images.id, row.id))
    })
  }
}
