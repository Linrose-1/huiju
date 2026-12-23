import { initTitles } from './title-state.js'
import { Injectable } from '@nestjs/common'
import { openingQueues, openingStatuses } from './opening-status.js'
import { and, desc, eq, ne, or, sql } from 'drizzle-orm'
import type { OpeningDto, PlatformOpeningQuery } from './opening-dto.js'
import { randomBytes, randomUUID } from 'node:crypto'
import { communities } from '../database/schema/communities.js'
import { chairs, offices, openingSettings, openings } from '../database/schema/community-office.js'
import { members } from '../database/schema/members.js'
import { fail, FlowDatabase } from '../flow/common.js'
import { complete, IdentityService } from '../flow/identity.js'
import { personal, record, type Tx } from './common.js'
import type { OpeningInput, OpeningDecision, OpeningGateDto, OpeningQuery, OpeningListDto, PilotInput } from './opening-dto.js'

const conflict = () => fail('OPENING_CHANGED', '申请或设置已变化，请刷新后重试', 409)
async function gate(tx: Tx, lock = false) {
  const q = tx.select({ enabled: openingSettings.enabled, version: openingSettings.version })
    .from(openingSettings).where(eq(openingSettings.id, 1))
  const [row] = lock ? await q.for('update') : await q.limit(1)
  if (!row) fail('OPENING_UNAVAILABLE', '请先完成社群开户初始化', 503)
  return row
}
@Injectable()
export class OpeningService {
  constructor(private readonly database: FlowDatabase, private readonly identity: IdentityService) {}

  async settings(tx: Tx, adminId: string, input: OpeningGateDto) {
    const current = await gate(tx, true)
    if (current.enabled === input.enabled) return current
    if (input.version !== current.version) return conflict()
    const next = { enabled: input.enabled, version: current.version + 1 }
    await tx.update(openingSettings).set(next).where(eq(openingSettings.id, 1))
    await record(tx, { adminId }, 'opening.gate', { before: current, after: next })
    return next
  }

  async list(tx: Tx, page: PlatformOpeningQuery, applicantId?: string, finance=false, masked=false): Promise<OpeningListDto> {
    const q = page.q?.trim()
    // Search the exact representation the caller can see. Short names must still hide at least one character.
    const name = masked ? sql<string>`case when char_length(${openings.name})>=5
      then concat(left(${openings.name},2),'＊＊＊',right(${openings.name},1))
      when char_length(${openings.name})>=3 then concat(left(${openings.name},1),'＊＊＊',right(${openings.name},1))
      else concat(left(${openings.name},1),'＊＊＊') end` : openings.name
    const {payment,refund,recovery} = openingQueues(tx)
    const pending = page.billing==='payment' ? payment : page.billing==='refund' ? or(refund,recovery) : or(payment,refund,recovery)
    const rows = await tx.select({ row: openings, name, applicant: members.displayName, memberNumber: members.memberNumber,
      ...(finance ? {payment,refund,recovery} : {}) })
      .from(openings).leftJoin(offices, and(eq(openings.communityId,offices.communityId),eq(openings.state,'active')))
      .innerJoin(members, eq(members.id, applicantId ? openings.applicantId : sql`coalesce(${offices.ownerId},${openings.applicantId})`))
      .where(and(applicantId ? eq(openings.applicantId, applicantId) : undefined, page.state ? eq(openings.state, page.state) : undefined,
        q ? sql`locate(${q},${name}) > 0` : undefined,
        page.channel ? eq(openings.channel,page.channel) : undefined, finance && page.billing ? pending : undefined))
      .orderBy(desc(openings.updatedAt), desc(openings.id)).limit(page.limit + 1).offset(page.offset)
    const visible = rows.slice(0,page.limit)
    const status = await openingStatuses(tx,finance ? visible.flatMap(({row})=>row.communityId ? [row.communityId] : []) : [])
    return { ...await gate(tx), hasMore: rows.length > page.limit, items: visible
      .map(({ row, name, applicant, memberNumber, payment, refund, recovery }): OpeningDto => {
        const billingAction = page.billing==='payment' && payment ? 'payment'
          : recovery ? 'recovery' : refund ? 'refund' : payment ? 'payment' : undefined
        const subscriptionStatus = billingAction==='recovery' ? '恢复待审核' : billingAction==='refund' ? '退款处理中'
          : billingAction==='payment' ? '待核款' : row.state==='awaiting_payment' ? '待付款'
          : row.state==='active' ? status.get(row.communityId ?? '') ?? (row.channel==='pilot' ? '免费试点' : '未订阅') : undefined
        return { id: row.id, version: row.version, name,
        applicant: applicant ?? '会员', memberNumber, contact: row.contact, state: row.state, channel: row.channel,
        ...(finance ? {subscriptionStatus,billingAction} : {}),
        reason: row.reason, communityId: row.state==='active'?row.communityId:null, updatedAt: row.updatedAt.toISOString() }
      }) }
  }
  async mine(page: OpeningQuery, header?: string) {
    const member = await personal(this.identity, header)
    return this.database.db.transaction(tx => this.list(tx, page, member.id))
  }
  async submit(input: OpeningInput, header?: string) {
    const member = await personal(this.identity, header)
    return this.database.db.transaction(tx => this.save(tx, member.id, input))
  }
  async pilot(tx: Tx, adminId: string, input: PilotInput) {
    const [owner] = await tx.select().from(members).where(and(eq(members.memberNumber, input.memberNumber),
      eq(members.kind, 'member'))).for('share')
    if (!owner || !complete(owner)) fail('OPENING_OWNER_INVALID', '请选择已完善资料的会员', 400)
    return this.save(tx, owner.id, input, { adminId, prefix: input.prefix })
  }
  private async save(tx: Tx, applicantId: string, input: OpeningInput, pilot?: { adminId: string; prefix: string }) {
    // Lock the gate before checking duplicate requests and the effective submission policy.
    const config = await gate(tx, true)
    const id = input.id.toLowerCase(), name = input.name.trim(), contact = input.contact.trim()
    const channel = pilot ? 'pilot' : 'self'
    const [old] = await tx.select().from(openings).where(eq(openings.id, id)).for('update')
    if (old) {
      if (old.applicantId !== applicantId || old.channel !== channel) return conflict()
      if (old.version === input.version + 1 && old.name === name && old.contact === contact) return { ok: true }
      if (old.state !== 'rejected' || pilot || old.version !== input.version) return conflict()
    } else if (input.version !== 0) return conflict()
    if (!pilot && !config.enabled) fail('OPENING_CLOSED', '自主开户暂未开放，已提交的申请可继续查看', 403)
    const [duplicate] = await tx.select({ id: openings.id }).from(openings)
      .where(and(eq(openings.applicantId, applicantId), eq(openings.name, name), ne(openings.id, id),
        ne(openings.state, 'rejected'))).limit(1).for('update')
    if (duplicate) fail('OPENING_DUPLICATE', '该负责人已有同名社群或申请，请先核对记录', 409)
    const communityId = pilot ? 'c' + randomBytes(12).toString('hex') : null
    if (communityId && pilot) {
      await tx.insert(communities).values({ id: communityId, name, numberPrefix: pilot.prefix })
      await tx.insert(offices).values({ communityId, ownerId: applicantId, accountId: randomUUID() })
      await initTitles(tx,communityId)
      await tx.insert(chairs).values({ communityId, memberId: applicantId })
    }
    const data = { name, contact, reason: null, version: input.version + 1, updatedAt: new Date() }
    if (old) await tx.update(openings).set({ ...data, state: 'pending' }).where(eq(openings.id, id))
    else await tx.insert(openings).values({ ...data, id, channel, applicantId, communityId, state: pilot ? 'active' : 'pending' })
    await record(tx, pilot ? { adminId: pilot.adminId } : { memberId: applicantId },
      pilot ? 'opening.pilot' : 'opening.submit', { id, applicantId, name, version: data.version, prefix: pilot?.prefix }, communityId ?? undefined)
    return { ok: true }
  }

  async activate(tx:Tx, row:typeof openings.$inferSelect, prefix:string, adminId?:string) {
    if (row.state!=='awaiting_payment' || row.communityId || row.channel!=='self') return conflict()
    const [owner]=await tx.select().from(members).where(eq(members.id,row.applicantId)).for('share')
    if(!owner || !complete(owner)) return fail('OPENING_OWNER_INVALID','负责人需先完善个人资料',409)
    const communityId='c'+randomBytes(12).toString('hex')
    await tx.insert(communities).values({id:communityId,name:row.name,numberPrefix:prefix})
    await tx.insert(offices).values({communityId,ownerId:row.applicantId,accountId:randomUUID()})
    await initTitles(tx,communityId)
    if(!adminId) {
      // Reserve the billing scope without granting access until the payment is verified.
      await tx.update(openings).set({communityId,updatedAt:new Date()}).where(eq(openings.id,row.id))
      await record(tx,{memberId:row.applicantId},'opening.reserve',{opening:row.id,prefix},communityId)
      return communityId
    }
    await tx.insert(chairs).values({communityId,memberId:row.applicantId})
    await tx.update(openings).set({communityId,state:'active',version:row.version+1,updatedAt:new Date()}).where(eq(openings.id,row.id))
    await record(tx,{adminId},'opening.activate',{opening:row.id,prefix},communityId)
    return communityId
  }
  async decide(tx: Tx, adminId: string, id: string, input: OpeningDecision) {
    const [row] = await tx.select().from(openings).where(eq(openings.id, id)).for('update')
    const state = input.approve ? 'awaiting_payment' : 'rejected'
    const reason = input.approve ? null : input.reason?.trim()
    if (!input.approve && !reason) fail('OPENING_REASON_REQUIRED', '请填写驳回原因')
    if (!row || row.channel !== 'self') return conflict()
    if (row.version === input.version + 1 && row.state === state && row.reason === reason) return { ok: true }
    if (row.state !== 'pending' || row.version !== input.version) return conflict()
    await tx.update(openings).set({ state, reason, version: row.version + 1, updatedAt: new Date() }).where(eq(openings.id, id))
    await record(tx, { adminId }, 'opening.review', { id, state, reason, version: row.version })
    return { ok: true }
  }
}
