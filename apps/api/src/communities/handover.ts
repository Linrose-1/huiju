import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { delegated } from './rights.js'
import { chairs, delegates, offices } from '../database/schema/community-office.js'
import { communities, communityMembers } from '../database/schema/communities.js'
import { handovers as h } from '../database/schema/office-handover.js'
import { members } from '../database/schema/members.js'
import { fail, FlowDatabase } from '../flow/common.js'
import { complete } from '../flow/identity.js'
import type { PageQuery } from '../flow/pagination.js'
import { OfficeAccount, requireChair } from './account.js'
import { officeRestrictions } from './opening-status.js'
import { record, type Tx } from './common.js'
import type { AssistedDecision, AssistedInput, ChairInput, ChairsDto, HandoverReply, HandoversDto } from './handover-dto.js'

type Case = typeof h.$inferSelect
const conflict = () => fail('HANDOVER_CHANGED', '交接已过期或状态已变化，请刷新', 409)
const active = (id: string) => and(eq(h.communityId, id), inArray(h.state, ['invited','review']))
const byChair = (id: string, person: string) => and(eq(chairs.communityId, id), eq(chairs.memberId, person))
import { guardService } from './subscription-state.js'
export async function lockOffice(tx: Tx, id: string, billing=false) {
  const [row] = await tx.select().from(offices).where(eq(offices.communityId, id)).for('update')
  if (!row || row.communityId !== id) fail('OFFICE_FORBIDDEN','无法管理该社群',403)
  if(!billing) await guardService(tx,id,'write')
  return row
}
async function existingChair(tx: Tx, id: string, person: string) {
  const [row] = await tx.select({ person: members }).from(chairs).innerJoin(members, eq(members.id, chairs.memberId))
    .where(byChair(id, person)).for('share')
  if (!row || !complete(row.person)) fail('CHAIR_REQUIRED','接收人须为本社群已有的会长管理员',403)
}
async function target(tx: Tx, number: string, owner: string) {
  const [person] = await tx.select().from(members).where(and(eq(members.memberNumber, number), eq(members.kind, 'member'))).for('share')
  if (!person || person.id === owner) fail('CHAIR_TARGET','请核对本社群其他成员的用户编号',400)
  return person
}
async function invite(tx: Tx, communityId: string, previousId: string, nextId: string, adminId?: string, evidence?: string) {
  await existingChair(tx, communityId, nextId)
  const open = await tx.select().from(h).where(and(active(communityId), adminId ? isNotNull(h.evidence) : isNull(h.evidence))).for('update')
  const now = new Date()
  for (const row of open) {
    if (row.state === 'review' || row.expiresAt > now) fail('HANDOVER_PENDING','已有待处理的同类交接申请',409)
    await tx.update(h).set({ state: 'expired', updatedAt: now }).where(eq(h.id, row.id))
  }
  const id = randomUUID()
  await tx.insert(h).values({ id, communityId, previousId, nextId, evidence, state: 'invited', createdAt: now,
    expiresAt: new Date(now.getTime() + 86400000), updatedAt: now })
  await record(tx, adminId ? { adminId } : { memberId: previousId }, 'handover.invite', { id, previousId, nextId }, communityId)
}
async function finish(tx: Tx, row: Case, approved: boolean, decision?: string) {
  const updatedAt = new Date()
  if (approved) {
    await existingChair(tx, row.communityId, row.nextId)
    await tx.update(offices).set({ ownerId: row.nextId }).where(eq(offices.communityId, row.communityId))
    await tx.update(h).set({ state: 'invalid', updatedAt }).where(active(row.communityId))
  }
  await tx.update(h).set({ state: approved ? 'accepted' : 'rejected', decision, updatedAt }).where(eq(h.id, row.id))
}

@Injectable()
export class HandoverService {
  constructor(private readonly db: FlowDatabase, private readonly account: OfficeAccount) {}

  async chairs(id: string, query: PageQuery, header?: string): Promise<ChairsDto> {
    const memberId = await this.account.actor(header)
    return this.db.db.transaction(async tx => {
      const office = await requireChair(tx, id, memberId)
      const [stats]=await tx.select({total:count()}).from(chairs).where(eq(chairs.communityId,id))
      const [pending]=office.ownerId===memberId
        ?await tx.select({number:members.memberNumber}).from(h).innerJoin(members,eq(members.id,h.nextId))
          .where(and(eq(h.communityId,id),eq(h.previousId,memberId),eq(h.state,'invited'),
            isNull(h.evidence),gt(h.expiresAt,new Date()))).limit(1)
        :[]
      const rows = await tx.select({ name: members.displayName, number: members.memberNumber, person: members.id })
        .from(chairs).innerJoin(members, eq(members.id, chairs.memberId)).where(eq(chairs.communityId, id))
        .orderBy(chairs.appointedAt, chairs.memberId).limit(query.limit + 1).offset(query.offset)
      return { total:stats!.total, pendingNumber:pending?.number, hasMore: rows.length > query.limit, items: rows.slice(0, query.limit).map(row =>
        ({ name: row.name || '会员', number: row.number, owner: row.person === office.ownerId, self: row.person === memberId })) }
    })
  }
  async change(id: string, input: ChairInput, header?: string) {
    const memberId = await this.account.actor(header)
    if (input.action === 'transfer') await this.account.verifyOwner(memberId, input.password)
    return this.db.db.transaction(async tx => {
      await lockOffice(tx, id)
      await requireChair(tx, id, memberId, true)
      const person = await target(tx, input.number, memberId)
      if (input.action === 'transfer') await invite(tx, id, memberId, person.id)
      else {
        const [current] = await tx.select().from(chairs).where(byChair(id, person.id)).for('update')
        if (input.action === 'appoint') {
          const [joined] = await tx.select().from(communityMembers).where(and(eq(communityMembers.communityId, id),
            eq(communityMembers.memberId, person.id))).for('share')
          if (!joined || !(joined.joinConfirmedAt || joined.isRegistered) || !complete(person)) {
            fail('CHAIR_NOT_JOINED','请核对已加入本社群的会员用户编号',400)
          }
          const [grant] = await tx.select().from(delegates).where(delegated(id,person.id)).for('share')
          if (grant) fail('DELEGATE_EXISTS','请先解除运营或助理任命',409)
          if (current) fail('CHAIR_EXISTS','该会员已是会长管理员',409)
          await tx.insert(chairs).values({ communityId: id, memberId: person.id })
        } else {
          if (!current) return conflict()
          await tx.update(h).set({ state: 'invalid', updatedAt: new Date() }).where(and(active(id), eq(h.nextId, person.id)))
          await tx.delete(chairs).where(byChair(id, person.id))
        }
        await record(tx, { memberId }, 'chair.' + input.action, { number:person.memberNumber, name:person.displayName, targetId: person.id,
          before:current ? '会长管理员' : '未任命', after:current ? '未任命' : '会长管理员' }, id)
      }
      return { ok: true }
    })
  }
  async inbox(query: PageQuery, header?: string) {
    const memberId = await this.account.actor(header)
    return this.db.db.transaction(tx => this.history(tx, query, memberId))
  }
  async history(tx: Tx, query: PageQuery, viewer?: string): Promise<HandoversDto> {
    const previous = alias(members,'previous'), next = alias(members,'successor')
    const rows = await tx.select({ row: h, community: communities.name, from: previous.displayName, to: next.displayName,
      number: next.memberNumber }).from(h).innerJoin(communities, eq(communities.id, h.communityId))
      .innerJoin(previous, eq(previous.id, h.previousId)).innerJoin(next, eq(next.id, h.nextId))
      .where(viewer ? or(eq(h.previousId, viewer), eq(h.nextId, viewer)) : isNotNull(h.evidence))
      .orderBy(desc(h.createdAt), desc(h.id)).limit(query.limit + 1).offset(query.offset)
    const visible = rows.slice(0, query.limit)
    const restrictions = await officeRestrictions(tx, visible.flatMap(({row}) =>
      row.state === 'invited' || row.state === 'review' ? [row.communityId] : []))
    return { hasMore: rows.length > query.limit, items: visible.map(({ row, community, from, to, number }) => ({
      servicePaused: restrictions.get(row.communityId) ? true : undefined,
      community, communityId: row.communityId, id: row.id, previous: from || '会员', next: (to || '会员') + ' · ' + number,
      state: row.state === 'invited' && row.expiresAt.getTime() <= Date.now() ? 'expired' : row.state,
      createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString(), manual: !!row.evidence,
      recipient: row.nextId === viewer, decision: row.decision ?? undefined, evidence: viewer ? undefined : row.evidence ?? undefined,
    })) }
  }
  async reply(id: string, input: HandoverReply, header?: string) {
    const memberId = await this.account.actor(header)
    return this.db.db.transaction(async tx => {
      const office = await lockOffice(tx, id)
      await requireChair(tx, id, memberId)
      const [row] = await tx.select().from(h).where(and(eq(h.id, input.id), eq(h.communityId, id))).for('update')
      if (!row || row.previousId !== office.ownerId || row.state !== 'invited' || row.expiresAt.getTime() <= Date.now()) return conflict()
      const withdrawing = input.action === 'withdraw'
      if (withdrawing ? (row.evidence || row.previousId !== memberId) : row.nextId !== memberId) {
        fail('HANDOVER_DENIED','只有交接指定当事人可操作',403)
      }
      if (input.action === 'accept' && !row.evidence) await finish(tx, row, true)
      else await tx.update(h).set({ state: withdrawing ? 'withdrawn' : input.action === 'decline' ? 'rejected' : 'review',
        updatedAt: new Date() }).where(eq(h.id, input.id))
      await record(tx, { memberId }, 'handover.' + input.action, { id: input.id }, id)
      return { ok: true }
    })
  }
  async assisted(tx: Tx, adminId: string, input: AssistedInput) {
    const office = await lockOffice(tx, input.communityId)
    const person = await target(tx, input.number, office.ownerId)
    await invite(tx, input.communityId, office.ownerId, person.id, adminId, input.evidence.trim())
    return { ok: true }
  }
  async decide(tx: Tx, adminId: string, input: AssistedDecision) {
    const office = await lockOffice(tx, input.communityId)
    const [row] = await tx.select().from(h).where(and(eq(h.id,input.id),eq(h.communityId,input.communityId))).for('update')
    if (!row?.evidence || row.previousId !== office.ownerId || row.state !== 'review') return conflict()
    if (input.approve && !input.verified) fail('HANDOVER_PROOF','须核对组织归属、授权材料和原登记信息，无争议后方可通过',400)
    await finish(tx, row, input.approve, input.reason.trim())
    await record(tx, { adminId }, 'handover.review', { id: row.id, contact: input.contact, verified: input.verified, approve: input.approve }, input.communityId)
    return { ok: true }
  }
}
