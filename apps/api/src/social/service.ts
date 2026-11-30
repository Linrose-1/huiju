import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { members } from '../database/schema/members.js'
import { memberFollows, memberFriendRequests } from '../database/schema/social.js'
import { fail, FlowDatabase } from '../flow/common.js'
import { complete, IdentityService } from '../flow/identity.js'
import { FriendRequestQuery, type FriendshipState, type SocialStateDto } from './dto.js'

function pair(a: string, b: string) {
  const [pairLow, pairHigh] = [a, b].sort() as [string, string]
  return { pairLow, pairHigh }
}

function pairCondition(a: string, b: string) {
  const { pairLow, pairHigh } = pair(a, b)
  return and(eq(memberFriendRequests.pairLow, pairLow), eq(memberFriendRequests.pairHigh, pairHigh))
}

export async function areFriends(db: FlowDatabase['db'], a: string, b: string): Promise<boolean> {
  const [row] = await db.select({ id: memberFriendRequests.id }).from(memberFriendRequests)
    .where(and(pairCondition(a, b), eq(memberFriendRequests.status, 'accepted'))).limit(1)
  return !!row
}

export function friendshipState(request: Pick<typeof memberFriendRequests.$inferSelect, 'status' | 'requesterMemberId'> | undefined, viewer: string): FriendshipState {
  if (request?.status === 'accepted') return 'friends'
  if (request?.status === 'pending') return request.requesterMemberId === viewer ? 'outgoing' : 'incoming'
  return 'none'
}

@Injectable()
export class SocialService {
  constructor(private readonly database: FlowDatabase, private readonly identity: IdentityService) {}

  private async viewer(header?: string) {
    const viewer = (await this.identity.require(header))!
    if (!complete(viewer)) fail('PROFILE_INCOMPLETE', '请先完善手机号、头像和用户名称', 403)
    return viewer
  }

  private async target(id: string) {
    const [target] = await this.database.db.select().from(members)
      .where(and(eq(members.id, id), eq(members.kind, 'member'))).limit(1)
    if (!target) fail('NOT_FOUND', '商友不存在', 404)
    return target
  }

  private async stateFor(viewer: string, target: string): Promise<SocialStateDto> {
    if (viewer === target) return { following: false, friendship: 'none' }
    const db = this.database.db
    const [[follow], [request]] = await Promise.all([
      db.select({ id: memberFollows.targetMemberId }).from(memberFollows)
        .where(and(eq(memberFollows.followerMemberId, viewer), eq(memberFollows.targetMemberId, target))).limit(1),
      db.select({ status: memberFriendRequests.status, requesterMemberId: memberFriendRequests.requesterMemberId })
        .from(memberFriendRequests).where(pairCondition(viewer, target)).limit(1),
    ])
    return { following: !!follow, friendship: friendshipState(request, viewer) }
  }

  async state(id: string, header?: string) {
    const viewer = await this.viewer(header)
    const target = await this.target(id)
    return this.stateFor(viewer.id, target.id)
  }

  private async otherMember(id: string, header?: string) {
    const viewer = await this.viewer(header)
    const target = await this.target(id)
    if (target.id === viewer.id) fail('SOCIAL_SELF', '不能对自己执行这项操作', 400)
    if (!complete(target)) fail('SOCIAL_TARGET_INCOMPLETE', '对方尚未完善会员资料', 409)
    return { viewer: viewer.id, target: target.id }
  }

  async follow(id: string, following: boolean, header?: string) {
    const { viewer, target } = await this.otherMember(id, header)
    const db = this.database.db
    if (following) {
      await db.insert(memberFollows).values({ followerMemberId: viewer, targetMemberId: target })
        .onDuplicateKeyUpdate({ set: { targetMemberId: target } })
    } else {
      await db.delete(memberFollows)
        .where(and(eq(memberFollows.followerMemberId, viewer), eq(memberFollows.targetMemberId, target)))
    }
    return this.stateFor(viewer, target)
  }

  async request(id: string, header?: string) {
    const { viewer, target } = await this.otherMember(id, header)
    await this.database.db.transaction(async tx => {
      const requestId = randomUUID()
      // The unique canonical pair serializes opposite requests submitted at the same time.
      await tx.insert(memberFriendRequests).values({
        id: requestId, ...pair(viewer, target), requesterMemberId: viewer, recipientMemberId: target,
      }).onDuplicateKeyUpdate({ set: { id: sql`${memberFriendRequests.id}` } })
      await tx.update(memberFriendRequests)
        .set({ id: requestId, requesterMemberId: viewer, recipientMemberId: target, status: 'pending', readAt: null, createdAt: new Date() })
        .where(and(pairCondition(viewer, target), eq(memberFriendRequests.status, 'declined')))
    })
    return this.stateFor(viewer, target)
  }

  async inbox(query: FriendRequestQuery, header?: string) {
    const viewer = await this.viewer(header)
    const rows = await this.database.db.select({
      id: memberFriendRequests.id, memberId: members.id, displayName: members.displayName,
      avatarUrl: members.avatarUrl, readAt: memberFriendRequests.readAt,
    }).from(memberFriendRequests).innerJoin(members, eq(memberFriendRequests.requesterMemberId, members.id))
      .where(and(
        eq(memberFriendRequests.recipientMemberId, viewer.id), eq(memberFriendRequests.status, 'pending'),
        query.requestId ? eq(memberFriendRequests.id, query.requestId) : undefined,
      ))
      .orderBy(desc(memberFriendRequests.createdAt), desc(memberFriendRequests.id))
      .limit(query.limit + 1).offset(query.requestId ? 0 : query.offset)
    return {
      items: rows.slice(0, query.limit).map(({ readAt, displayName, ...row }) => ({
        ...row, displayName: displayName ?? '商友', isRead: readAt !== null,
      })),
      hasMore: rows.length > query.limit,
    }
  }

  async read(id: string, header?: string) {
    const viewer = await this.viewer(header)
    const condition = and(eq(memberFriendRequests.id, id), eq(memberFriendRequests.recipientMemberId, viewer.id))
    const [row] = await this.database.db.select({ id: memberFriendRequests.id }).from(memberFriendRequests).where(condition).limit(1)
    if (!row) fail('NOT_FOUND', '好友申请不存在', 404)
    await this.database.db.update(memberFriendRequests).set({ readAt: new Date() })
      .where(and(condition, isNull(memberFriendRequests.readAt)))
    return { ok: true }
  }

  async respond(id: string, accept: boolean, header?: string) {
    const viewer = await this.viewer(header)
    const status = accept ? 'accepted' : 'declined'
    await this.database.db.transaction(async tx => {
      const condition = and(eq(memberFriendRequests.id, id), eq(memberFriendRequests.recipientMemberId, viewer.id))
      const [request] = await tx.select().from(memberFriendRequests).where(condition).limit(1).for('update')
      if (!request) fail('NOT_FOUND', '好友申请不存在', 404)
      if (request.status === status) return
      if (request.status !== 'pending') fail('FRIEND_REQUEST_RESOLVED', '这条好友申请已处理', 409)
      await tx.update(memberFriendRequests).set({ status, readAt: request.readAt ?? new Date() }).where(condition)
    })
    return { ok: true }
  }
}
