import { Injectable } from '@nestjs/common'
import { and, desc, eq, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import { randomBytes } from 'node:crypto'
import { AdminService } from '../admin/service.js'
import { checkOrigin, checkPassword, digest, hashPassword, readToken, verifyPassword } from '../admin/security.js'
import { adminSessions, members, adminAccounts } from '../database/schema/members.js'
import { adminCredentials } from '../database/schema/admin.js'
import { communities, communityMembers } from '../database/schema/communities.js'
import { permissionKeys } from './rights.js'
import { officeRestrictions } from './opening-status.js'
import { chairs, delegates, offices } from '../database/schema/community-office.js'
import { loginTickets, officeBindings, officePasswords, officeSessions } from '../database/schema/community-login.js'
import { fail, FlowDatabase } from '../flow/common.js'
import { complete, IdentityService } from '../flow/identity.js'
import { WechatAdapter } from '../flow/wechat.js'
import type { PageQuery } from '../flow/pagination.js'
import { context, personal, record, type AdminRequest, type Tx } from './common.js'
import type { OfficeLoginInput, OfficePoll, OfficePollDto, OfficeListDto, OfficeConfirm } from './account-dto.js'

const expired = () => fail('OFFICE_TICKET_EXPIRED', '二维码已失效，请在电脑重新获取', 409)
const invalid = () => fail('OFFICE_LOGIN_FAILED', '账号、密码或绑定状态不正确', 401)
const mask = (value: string) => value.slice(0, 1) + '***' + (value.length > 2 ? value.slice(-1) : '')
export const deskToken = (header?: string) => header?.match(/^Bearer desk\.([a-f0-9]{64})$/)?.[1]
async function issue(tx: Tx, memberId: string, adminId?: string) {
  const [person] = await tx.select().from(members).where(and(eq(members.id, memberId), eq(members.kind, 'member'))).for('share')
  if (!person || !complete(person)) return invalid()
  const token = randomBytes(32).toString('hex')
  await tx.insert(officeSessions).values({ hash: digest(token), memberId, adminId, expiresAt: new Date(Date.now() + 8 * 3600000) })
  return { token: 'desk.' + token, displayName: person.displayName! }
}
import { guardService } from './subscription-state.js'
export async function requireChair(tx: Tx, communityId: string, memberId: string, ownerOnly = false,billing=false) {
  if(!billing) await guardService(tx,communityId,'read')
  const [office] = await tx.select({ ownerId: offices.ownerId, communityId: offices.communityId })
    .from(offices).innerJoin(chairs, eq(chairs.communityId, offices.communityId))
    .where(and(eq(offices.communityId, communityId), eq(chairs.memberId, memberId))).for('share')
  if (!office || office.communityId !== communityId || (ownerOnly && office.ownerId !== memberId)) {
    fail('OFFICE_FORBIDDEN', '当前没有该社群的操作权限', 403)
  }
  return office
}

@Injectable()
export class OfficeAccount {
  private readonly attempts = new Map<string, { until: number; count: number }>()
  constructor(private readonly database: FlowDatabase, private readonly identity: IdentityService,
    private readonly admin: AdminService, private readonly wechat: WechatAdapter) {}

  private limit(source: string, max: number) {
    const now = Date.now()
    for (const [key, item] of this.attempts) if (item.until <= now) this.attempts.delete(key)
    const item = this.attempts.get(source) ?? { until: now + 60000, count: 0 }
    if (++item.count > max || this.attempts.size > 5000) fail('OFFICE_LIMIT', '请求过于频繁，请稍后重试', 429)
    this.attempts.set(source, item)
  }

  async actor(header?: string) {
    const token = deskToken(header)
    if (!token) return (await personal(this.identity, header)).id
    const [row] = await this.database.db.select({ person: members }).from(officeSessions)
      .innerJoin(members, eq(members.id, officeSessions.memberId))
      .leftJoin(adminAccounts, eq(adminAccounts.id, officeSessions.adminId))
      .where(and(eq(officeSessions.hash, digest(token)), gt(officeSessions.expiresAt, new Date()),
        or(isNull(officeSessions.adminId), eq(adminAccounts.status, 'active')))).limit(1)
    if (!row || !complete(row.person)) fail('OFFICE_SESSION_EXPIRED', '社群管理登录已失效，请重新登录', 401)
    return row.person.id
  }

  async list(query: PageQuery, header?: string): Promise<OfficeListDto> {
    const memberId = await this.actor(header)
    const rows = await this.database.db.select({ communityId: communities.id, name: communities.name,
      chairAt:chairs.appointedAt,role:delegates.role,permissions:delegates.permissions,revision:delegates.revision,
      operatingMode: communities.operatingMode, ownerId: offices.ownerId, confirmed: communityMembers.joinConfirmedAt, registered: communityMembers.isRegistered })
      .from(offices).innerJoin(communities,eq(communities.id,offices.communityId))
      .leftJoin(chairs,and(eq(chairs.memberId,memberId),eq(chairs.communityId,offices.communityId)))
      .leftJoin(delegates,and(eq(delegates.memberId,memberId),eq(delegates.communityId,offices.communityId)))
      .leftJoin(communityMembers, and(eq(communityMembers.memberId, memberId), eq(communityMembers.communityId, offices.communityId)))
      .where(or(isNotNull(chairs.memberId),isNotNull(delegates.memberId)))
      .orderBy(desc(sql`${chairs.memberId} IS NOT NULL OR JSON_LENGTH(${delegates.permissions}) > 0`),
        desc(chairs.appointedAt),desc(delegates.appointedAt),offices.communityId)
      .limit(query.limit + 1).offset(query.offset)
    const visible = rows.slice(0, query.limit)
    const restrictions = await officeRestrictions(this.database.db, visible.map(row => row.communityId))
    return { ...(deskToken(header) ? {actorId:memberId} : {}), items: visible.map(({ ownerId, confirmed, registered, chairAt, role, revision, permissions, ...item }) =>
      ({ ...item, restriction: restrictions.get(item.communityId), role:role ?? 'chair', revision:revision ?? chairAt!.toISOString(), permissions:permissions ?? permissionKeys, owner: ownerId === memberId, joined: Boolean(registered || confirmed), registered: !!registered })), hasMore: rows.length > query.limit }
  }

  async password(value: string, header?: string) {
    const member = await personal(this.identity, header)
    checkPassword(value)
    const hash = await hashPassword(value)
    await this.database.db.transaction(async tx => {
      await tx.insert(officePasswords).values({ memberId: member.id, hash })
        .onDuplicateKeyUpdate({ set: { hash, failures: 0, lockedUntil: null } })
      await tx.delete(officeSessions).where(eq(officeSessions.memberId, member.id))
      await record(tx, { memberId: member.id }, 'account.password', {})
    })
    return { ok: true }
  }
  async login(input: OfficeLoginInput, origin: string | undefined, source: string) {
    checkOrigin(origin)
    this.limit('password:' + source, 15)
    if (input.method === 'linked') {
      return this.admin.linkedLogin(input.username.toLowerCase(), input.password, origin, source, async (tx, adminId) => {
        const [link] = await tx.select().from(officeBindings).where(eq(officeBindings.adminId, adminId))
        if (!link) return invalid()
        return issue(tx, link.memberId, adminId)
      })
    }
    const result = await this.checkPersonal(input.password, eq(members.memberNumber, input.username), issue)
    return result ?? invalid()
  }

  async verifyOwner(memberId: string, value?: string) {
    this.limit('handover:' + memberId, 8)
    if (!value || !await this.checkPersonal(value, eq(members.id, memberId), async () => true)) {
      fail('HANDOVER_IDENTITY', '请核对个人电脑密码，未设置请先在小程序设置', 403)
    }
  }
  private async checkPersonal<T>(value: string, condition: ReturnType<typeof eq>, success: (tx: Tx, id: string) => Promise<T>) {
    return this.database.db.transaction(async tx => {
      const [row] = await tx.select({ pwd: officePasswords }).from(officePasswords)
        .innerJoin(members, eq(members.id, officePasswords.memberId)).where(condition).for('update')
      const pwd = row?.pwd, now = new Date()
      if (!pwd || (pwd.lockedUntil && pwd.lockedUntil > now)) {
        await verifyPassword(value, 'scrypt-v1$' + '0'.repeat(32) + '$' + '0'.repeat(128))
        return null
      }
      const valid = await verifyPassword(value, pwd.hash)
      const failures = valid ? 0 : (pwd.lockedUntil ? 0 : pwd.failures) + 1
      await tx.update(officePasswords).set({ failures, lockedUntil: failures >= 5 ? new Date(Date.now() + 900000) : null })
        .where(eq(officePasswords.memberId, pwd.memberId))
      return valid ? success(tx, pwd.memberId) : null
    })
  }
  async logout(header?: string) {
    const token = deskToken(header)
    if (token) await this.database.db.delete(officeSessions).where(eq(officeSessions.hash, digest(token)))
    return { ok: true }
  }

  async code(source: string, origin?: string, req?: AdminRequest) {
    checkOrigin(origin)
    this.limit('qr:' + source, 8)
    const sessionId = req ? await this.admin.withSession(context(req), async (tx, actor) => {
      const [session] = await tx.select().from(adminSessions).where(eq(adminSessions.tokenHash, digest(readToken(req.headers.cookie))))
      if (!session || session.createdAt.getTime() < Date.now() - 300000) fail('BIND_LOGIN_REQUIRED', '请重新使用原账号密码登录后再绑定', 403)
      const [linked] = await tx.select().from(officeBindings).where(eq(officeBindings.adminId, actor.id))
      if (linked) fail('OFFICE_BOUND', '该账号已绑定，请勿重复绑定', 409)
      return session.id
    }, { allowBasic: true, write: true }) : null
    const scene = 's' + randomBytes(12).toString('hex'), secret = randomBytes(32).toString('hex')
    const code = await this.wechat.communityCode(scene)
    // Issue, preview, confirm and consume against the same UTC clock, including the exact expiry millisecond.
    await this.database.db.delete(loginTickets).where(lt(loginTickets.expiresAt, sql`UTC_TIMESTAMP(3)`)).limit(100)
    const sceneHash = digest(scene)
    await this.database.db.insert(loginTickets).values({ sceneHash, pollingHash: digest(secret), sessionId,
      expiresAt: sql`DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 120 SECOND)` })
    const [{ expiresAt }] = await this.database.db.select({ expiresAt: loginTickets.expiresAt }).from(loginTickets)
      .where(eq(loginTickets.sceneHash, sceneHash))
    return { image: 'data:' + code.mimeType + ';base64,' + code.base64, secret, expiresAt: expiresAt.toISOString() }
  }

  async preview(scene: string, header?: string) {
    const member = await personal(this.identity, header)
    const [row] = await this.database.db.select({ ticket: loginTickets, account: adminCredentials.username,
      revoked: adminSessions.revokedAt, deadline: adminSessions.expiresAt }).from(loginTickets)
      .leftJoin(adminSessions, eq(adminSessions.id, loginTickets.sessionId))
      .leftJoin(adminCredentials, eq(adminCredentials.adminAccountId, adminSessions.adminAccountId))
      .where(and(eq(loginTickets.sceneHash, digest(scene)), gt(loginTickets.expiresAt, sql`UTC_TIMESTAMP(3)`)))
    if (!row || row.ticket.consumedAt || row.ticket.memberId
      || (row.ticket.sessionId && (row.revoked || !row.deadline || row.deadline <= new Date()))) return expired()
    return { binding: !!row.ticket.sessionId, account: row.account ? mask(row.account) : '',
      member: mask(member.displayName!) + ' · 尾号 ' + member.memberNumber.slice(-4), expiresAt: row.ticket.expiresAt.toISOString() }
  }
  async confirm(input: OfficeConfirm, header?: string) {
    const member = await personal(this.identity, header)
    const result = await this.database.db.update(loginTickets).set(input.accept ? { memberId: member.id } : { consumedAt: new Date() })
      .where(and(eq(loginTickets.sceneHash, digest(input.scene)), gt(loginTickets.expiresAt, sql`UTC_TIMESTAMP(3)`),
        isNull(loginTickets.memberId), isNull(loginTickets.consumedAt)))
    if (!result[0].affectedRows) return expired()
    return { ok: true }
  }

  async poll(input: OfficePoll, origin?: string, req?: AdminRequest): Promise<OfficePollDto> {
    checkOrigin(origin)
    const run = async (tx: Tx, adminId?: string): Promise<OfficePollDto> => {
      const where = and(eq(loginTickets.pollingHash, digest(input.secret)), gt(loginTickets.expiresAt, sql`UTC_TIMESTAMP(3)`))
      const [ticket] = await tx.select().from(loginTickets).where(where).for('update')
      if (!ticket || ticket.consumedAt || !!ticket.sessionId !== !!req) return expired()
      if (req) {
        const [session] = await tx.select().from(adminSessions).where(eq(adminSessions.tokenHash, digest(readToken(req.headers.cookie))))
        if (session?.id !== ticket.sessionId) return expired()
      }
      const memberId = ticket.memberId
      if (!memberId) return { status: 'waiting' }
      if (adminId) {
        const [member] = await tx.select().from(members).where(eq(members.id, memberId)).for('update')
        if (!member || !complete(member)) return expired()
        if (input.accept === undefined) return { status: 'confirm', displayName: mask(member.displayName!) + ' · 尾号 ' + member.memberNumber.slice(-4) }
        if (input.accept) {
          const [other] = await tx.select().from(officeBindings).where(or(eq(officeBindings.memberId, memberId), eq(officeBindings.adminId, adminId))).for('update')
          if (other) fail('OFFICE_BOUND', '账号已有其他绑定，请联系平台核对', 409)
          await tx.insert(officeBindings).values({ adminId, memberId, boundAt: new Date() })
          await record(tx, { adminId }, 'account.bind', { memberId })
        }
      }
      const consumed = await tx.update(loginTickets).set({ consumedAt: sql`UTC_TIMESTAMP(3)` }).where(where)
      if (!consumed[0].affectedRows) return expired()
      return adminId ? { status: 'done' } : { status: 'done', ...await issue(tx, memberId) }
    }
    return req ? this.admin.withSession(context(req), (tx, actor) => run(tx, actor.id), { allowBasic: true, write: true })
      : this.database.db.transaction(tx => run(tx))
  }
}
