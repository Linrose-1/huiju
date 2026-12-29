import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { and, asc, count, countDistinct, desc, eq, exists, gt, inArray, isNull, lt, lte, max, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ContentSafetyService } from '../content-safety/service.js'
import { PublicationReviewService, reviewImages, type PublicationReviewJob } from '../content-safety/publication-review.js'
import { communityMembers } from '../database/schema/communities.js'
import { currentCommunityMember, visiblePost, publicationScope, type Audience } from '../flow/community-scope.js'
import { FlowDatabase, fail } from '../flow/common.js'
import { complete, IdentityService, validAvatar } from '../flow/identity.js'
import { members, adminAccounts } from '../database/schema/members.js'
import { circlePosts, circleImages, circlePostImages, circleIntents, circleOperations, circlePostReadEvents as reads } from '../database/schema/circle.js'
import { circleComments, circleInboxItems } from '../database/schema/circle-interactions.js'
import { memberFollows, memberFriendRequests } from '../database/schema/social.js'
import { AvatarInput } from '../flow/dto.js'
import { CircleCommentDto, CircleCommentInput, CircleCommentListDto, CircleCommentQuery, CircleInboxDto, CircleInboxItemDto, CircleIntentInput, CircleIntentListDto, CircleIntentQuery, CirclePostDto, CirclePublicQuery, CircleReadSummaryDto, CircleRecordViewInput, CircleReadersListDto, CircleQuery, CircleWriteInput, subtypes } from './dto.js'
import { PageQuery } from '../flow/pagination.js'
export type CircleTx = Parameters<Parameters<FlowDatabase['db']['transaction']>[0]>[0]
type Post = typeof circlePosts.$inferSelect
type Comment = typeof circleComments.$inferSelect
type PostValues = ReturnType<typeof postValues> & { communityId?: string; visibility?: Audience; policyVersion?: number }
function postRequest(input: CircleWriteInput) {
  const id = input.requestId.toLowerCase()
  return input.communityId ? newPostId('community:' + input.communityId, id) : id
}
function newPostId(memberId: string, requestId: string) {
  // A retry can recover the final URL, even after the post write succeeded and the review receipt did not.
  const bytes = createHash('sha256').update(`circle:${memberId}:${requestId.toLowerCase()}`).digest()
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = bytes.subarray(0, 16).toString('hex')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
export function postState(post: Pick<Post, 'moderation' | 'lifecycle'>) { return post.moderation === 'removed' ? 'removed' : post.lifecycle }
export function requireAuthor(post: Post | undefined, memberId: string): asserts post is Post {
  if (!post) fail('NOT_FOUND', '帖子不存在', 404)
  if (post.authorId !== memberId) fail('FORBIDDEN', '仅发布者可以管理此帖子', 403)
}
export function postValues(input: CircleWriteInput) {
  if (!input.title?.trim() || !input.body?.trim()) fail('INVALID_POST', '请填写标题和正文')
  if (input.category === 'park' && !subtypes.includes(input.subtype!)) fail('INVALID_POST', '请选择园区资源类型')
  if (input.category === 'store' && !input.storeName?.trim()) fail('INVALID_POST', '请填写门店名称')
  if (input.validUntil) {
    const date = new Date(input.validUntil + 'T00:00:00Z')
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.validUntil) fail('INVALID_POST', '请填写有效日期')
  }
  const optional = (value?: string | null) => value?.trim() || null
  return { category: input.category, subtype: input.category === 'park' ? input.subtype! : null,
    title: input.title.trim(), body: input.body.trim(), location: optional(input.location),
    area: input.category === 'park' ? optional(input.area) : null, price: input.category === 'park' ? optional(input.price) : null,
    validUntil: input.category === 'park' ? optional(input.validUntil) : null, storeName: input.category === 'store' ? optional(input.storeName) : null }
}
@Injectable()
export class CircleService implements OnModuleInit {
  constructor(private readonly database: FlowDatabase, private readonly identity: IdentityService,
    @Inject(ContentSafetyService) private readonly safety?: ContentSafetyService,
    @Inject(PublicationReviewService) private readonly publications?: PublicationReviewService) {}

  onModuleInit() {
    this.publications?.register('circle', job => this.publishReviewedPost(job))
  }
  private directory() { return resolve(process.env.LOCAL_CIRCLE_DIRECTORY || '.local-uploads/circle') }
  private async requireJoined(db: CircleTx | FlowDatabase['db'], memberId: string, communityId: string, lock = false) {
    const query = db.select({ id: communityMembers.communityId }).from(communityMembers)
      .where(and(eq(communityMembers.communityId, communityId), eq(communityMembers.memberId, memberId), currentCommunityMember))
    const [row] = lock ? await query.for('share') : await query.limit(1)
    if (!row || row.id !== communityId) fail('COMMUNITY_JOIN_REQUIRED', '请先加入该社群', 403)
  }
  private async profile(tx: CircleTx, memberId: string) {
    const [member] = await tx.select().from(members).where(eq(members.id, memberId)).for('update')
    if (!member || !complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
  }
  private async summaries(tx: CircleTx, posts: Post[]) {
    const result = new Map<string, CircleReadSummaryDto>()
    const ids = posts.filter(post => post.moderation === 'normal').map(post => post.id)
    if (!ids.length) return result
    const ranked = tx.select({
      postId: reads.postId, memberId: reads.memberId,
      total: sql<number>`count(*) over (partition by ${reads.postId})`.mapWith(Number).as('reader_total'),
      position: sql<number>`row_number() over (partition by ${reads.postId} order by max(${reads.recordedAt}) desc, ${reads.memberId} desc)`.as('reader_position'),
    }).from(reads).where(inArray(reads.postId, ids)).groupBy(reads.postId, reads.memberId).as('ranked')
    const rows = await tx.select({ postId: ranked.postId, memberId: ranked.memberId, total: ranked.total,
      displayName: members.displayName, avatarUrl: members.avatarUrl }).from(ranked)
      .innerJoin(members, eq(members.id, ranked.memberId)).where(lte(ranked.position, 2)).orderBy(ranked.postId, ranked.position)
    for (const { postId, memberId, total, displayName, avatarUrl } of rows) {
      const summary = result.get(postId) ?? { total, recentReaders: [] }
      summary.recentReaders.push({ memberId, displayName: displayName ?? '', avatarUrl })
      result.set(postId, summary)
    }
    return result
  }
  private async present(db: CircleTx | FlowDatabase['db'], row: Post, ownerId?: string, readSummary: CircleReadSummaryDto = { total: 0, recentReaders: [] }): Promise<CirclePostDto> {
    const isOwner = ownerId === row.authorId, state = postState(row)
    if (state === 'removed' && !isOwner) return { readSummary, id: row.id, category: row.category, subtype: null, title: '内容已下架', body: '',
      location: null, area: null, price: null, validUntil: null, storeName: null, state, isOwner: false, author: null, images: [], removalReason: null, createdAt: row.createdAt.toISOString() }
    const [author] = await db.select({ id: members.id, displayName: members.displayName, avatarUrl: members.avatarUrl }).from(members).where(eq(members.id, row.authorId))
    const images = await db.select({ id: circleImages.id }).from(circlePostImages).innerJoin(circleImages, eq(circleImages.id, circlePostImages.imageId))
      .where(eq(circlePostImages.postId, row.id)).orderBy(asc(circlePostImages.position))
    return { readSummary, id: row.id, category: row.category, subtype: row.subtype, title: row.title, body: row.body, location: row.location, area: row.area,
      price: row.price, validUntil: row.validUntil, storeName: row.storeName, state, isOwner, author: author ?? null,
      images: images.map(image => ({ id: image.id, url: '/api/v1/circle/images/' + image.id })), removalReason: isOwner ? row.removalReason : null, createdAt: row.createdAt.toISOString() }
  }
  async list(query = new CirclePublicQuery(), header?: string, mine = false) {
    const following = !mine && query.following === 'true'
    const member = mine || following ? (await this.identity.require(header))! : query.communityId ? await this.identity.require(header, true) : undefined
    if (following && !complete(member!)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
    return this.database.db.transaction(async tx => {
      const where = and(visiblePost(query.communityId || mine ? member?.id : undefined),
        query.communityId ? eq(circlePosts.communityId, query.communityId) : undefined,
        mine ? eq(circlePosts.authorId, member!.id) : eq(circlePosts.moderation, 'normal'),
        query.category === 'all' ? undefined : eq(circlePosts.category, query.category as CircleWriteInput['category']),
        following ? exists(tx.select({ id: memberFollows.targetMemberId }).from(memberFollows).where(and(
          eq(memberFollows.followerMemberId, member!.id), eq(memberFollows.targetMemberId, circlePosts.authorId)))) : undefined)
      const rows = await tx.select().from(circlePosts).where(where).orderBy(desc(circlePosts.createdAt), desc(circlePosts.id)).limit(query.limit + 1).offset(query.offset)
      const page = rows.slice(0, query.limit), summaries = await this.summaries(tx, page)
      return { items: await Promise.all(page.map(row => this.present(tx, row, member?.id, summaries.get(row.id)))), hasMore: rows.length > query.limit }
    })
  }
  async detail(id: string, header?: string, manage = false) {
    const member = await this.identity.require(header, !manage)
    return this.database.db.transaction(async tx => {
      const [row] = await tx.select().from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id)))
      if (!row) fail('NOT_FOUND', '帖子不存在', 404)
      if (manage) requireAuthor(row, member!.id)
      const summaries = await this.summaries(tx, [row])
      return this.present(tx, row, member?.id, summaries.get(row.id))
    })
  }
  private commentDto(row: Comment, author: Pick<typeof members.$inferSelect, 'id' | 'displayName' | 'avatarUrl'>, replyToDisplayName?: string | null): CircleCommentDto {
    return { id: row.id, body: row.body, parentId: row.parentId, createdAt: row.createdAt.toISOString(),
      ...(replyToDisplayName ? { replyToDisplayName } : {}),
      author: { memberId: author.id, displayName: author.displayName, avatarUrl: author.avatarUrl } }
  }
  async comments(id: string, query: CircleCommentQuery, header?: string): Promise<CircleCommentListDto> {
    const member = header ? await this.identity.require(header, true) : undefined
    return this.database.db.transaction(async tx => {
      const [post] = await tx.select({ moderation: circlePosts.moderation }).from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id)))
      if (!post || post.moderation === 'removed') fail('NOT_FOUND', '帖子不存在或已下架', 404)
      const where = eq(circleComments.postId, id)
      let offset = query.offset
      if (query.commentId) {
        const [target] = await tx.select().from(circleComments).where(and(where, eq(circleComments.id, query.commentId)))
        if (!target) fail('NOT_FOUND', '评论不存在', 404)
        const [{ before }] = await tx.select({ before: count() }).from(circleComments).where(and(where, or(
          lt(circleComments.createdAt, target.createdAt), and(eq(circleComments.createdAt, target.createdAt), lt(circleComments.id, target.id)))))
        offset = Math.floor(before / query.limit) * query.limit
      }
      const parentComment = alias(circleComments, 'parent_comment')
      const parentAuthor = alias(members, 'parent_author')
      const rows = await tx.select({ comment: circleComments, author: { id: members.id, displayName: members.displayName, avatarUrl: members.avatarUrl },
        replyToDisplayName: parentAuthor.displayName })
        .from(circleComments).innerJoin(members, eq(members.id, circleComments.authorMemberId))
        .leftJoin(parentComment, and(eq(parentComment.id, circleComments.parentId), eq(parentComment.postId, circleComments.postId)))
        .leftJoin(parentAuthor, eq(parentAuthor.id, parentComment.authorMemberId)).where(where)
        .orderBy(asc(circleComments.createdAt), asc(circleComments.id)).limit(query.limit + 1).offset(offset)
      const items = rows.slice(0, query.limit).map(({ comment, author, replyToDisplayName }) => this.commentDto(comment, author, replyToDisplayName))
      return { items, hasMore: rows.length > query.limit, nextOffset: offset + items.length }
    })
  }
  async comment(id: string, input: CircleCommentInput, header?: string): Promise<CircleCommentDto> {
    const member = (await this.identity.require(header))!
    const requestId = input.requestId?.toLowerCase() ?? randomUUID()
    const body = input.body.trim(), parentId = input.parentId?.toLowerCase() ?? null
    if (this.safety) {
      if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
      const [post] = await this.database.db.select().from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id)))
      if (!post || post.moderation === 'removed') fail('NOT_FOUND', '帖子不存在或已下架', 404)
      const [existing] = input.requestId ? await this.database.db.select().from(circleComments).where(and(
        eq(circleComments.postId, post.id), eq(circleComments.authorMemberId, member.id), eq(circleComments.requestId, requestId))) : []
      if (!existing) await this.safety.checkText(member.id, 2, [body])
    }
    return this.database.db.transaction(async tx => {
      await this.profile(tx, member.id)
      const [post] = await tx.select().from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id))).for('update')
      if (!post || post.moderation === 'removed') fail('NOT_FOUND', '帖子不存在或已下架', 404)
      const [existing] = await tx.select().from(circleComments).where(and(
        eq(circleComments.postId, post.id), eq(circleComments.authorMemberId, member.id), eq(circleComments.requestId, requestId)))
      if (existing && (existing.body !== body || existing.parentId !== parentId)) fail('COMMENT_REQUEST_CONFLICT', '本次评论已提交，请重新打开帖子', 409)
      let recipient = post.authorId
      let replyToDisplayName: string | null = null
      if (parentId) {
        const [parent] = await tx.select({ authorMemberId: circleComments.authorMemberId, displayName: members.displayName }).from(circleComments)
          .innerJoin(members, eq(members.id, circleComments.authorMemberId))
          .where(and(eq(circleComments.id, parentId), eq(circleComments.postId, post.id)))
        if (!parent) fail('NOT_FOUND', '回复目标不存在', 404)
        recipient = parent.authorMemberId
        replyToDisplayName = parent.displayName
      }
      if (existing) return this.commentDto(existing, member, replyToDisplayName)
      const row = { id: randomUUID(), postId: post.id, authorMemberId: member.id, parentId, requestId, body, createdAt: new Date() }
      await tx.insert(circleComments).values(row)
      if (recipient !== member.id) await tx.insert(circleInboxItems).values({
        id: randomUUID(), recipientMemberId: recipient, postId: post.id, commentId: row.id, kind: parentId ? 'reply' : 'comment',
      })
      return this.commentDto(row, member, replyToDisplayName)
    })
  }
  async inbox(query: PageQuery, header?: string): Promise<CircleInboxDto> {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
    return this.database.db.transaction(async tx => {
      const postNotices = tx.select({
        id: circleInboxItems.id,
        kind: sql<CircleInboxItemDto['kind']>`${circleInboxItems.kind}`.as('kind'),
        postId: sql<string | null>`${circleInboxItems.postId}`.as('post_id'),
        commentId: circleInboxItems.commentId,
        intentId: circleInboxItems.intentId,
        summary: sql<string | null>`${circlePosts.title}`.as('summary'),
        createdAt: circleInboxItems.createdAt,
      }).from(circleInboxItems)
        .innerJoin(circlePosts, eq(circlePosts.id, circleInboxItems.postId))
        .where(and(visiblePost(member.id), eq(circleInboxItems.recipientMemberId, member.id), isNull(circleInboxItems.readAt),
          or(eq(circlePosts.moderation, 'normal'), and(eq(circleInboxItems.kind, 'intent'), eq(circlePosts.authorId, member.id)))))
      const friendNotices = tx.select({
        id: memberFriendRequests.id,
        kind: sql<CircleInboxItemDto['kind']>`'friend_request'`.as('kind'),
        postId: sql<string | null>`null`.as('post_id'),
        commentId: sql<string | null>`null`.as('comment_id'),
        intentId: sql<string | null>`null`.as('intent_id'),
        summary: sql<string | null>`coalesce(${members.displayName}, '商友')`.as('summary'),
        createdAt: memberFriendRequests.createdAt,
      }).from(memberFriendRequests).innerJoin(members, eq(members.id, memberFriendRequests.requesterMemberId))
        .where(and(eq(memberFriendRequests.recipientMemberId, member.id), eq(memberFriendRequests.status, 'pending'), isNull(memberFriendRequests.readAt)))
      const unread = postNotices.unionAll(friendNotices).as('unread')
      const [{ total }] = await tx.select({ total: count() }).from(unread)
      const rows = await tx.select().from(unread)
        .orderBy(desc(unread.createdAt), desc(unread.id), desc(unread.kind))
        .limit(query.limit).offset(query.offset)
      const items = rows.map(({ id, kind, postId, commentId, intentId, summary }) => ({
        id, kind, summary: summary ?? '商友',
        ...(postId ? { postId } : {}), ...(commentId ? { commentId } : {}), ...(intentId ? { intentId } : {}),
      }))
      return { items, total, hasMore: query.offset + items.length < total }
    })
  }
  async readInbox(id: string, header?: string) {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
    const where = and(eq(circleInboxItems.id, id), eq(circleInboxItems.recipientMemberId, member.id))
    const [item] = await this.database.db.select({ id: circleInboxItems.id }).from(circleInboxItems)
      .innerJoin(circlePosts, eq(circlePosts.id, circleInboxItems.postId)).where(and(where, visiblePost(member.id)))
    if (!item) fail('NOT_FOUND', '消息不存在', 404)
    await this.database.db.update(circleInboxItems).set({ readAt: new Date() }).where(and(where, isNull(circleInboxItems.readAt)))
    return { ok: true }
  }
  async recordView(id: string, input: CircleRecordViewInput, header?: string) {
    const member = await this.identity.require(header, true)
    await this.database.db.transaction(async tx => {
      const [post] = await tx.select({ id: circlePosts.id, authorId: circlePosts.authorId, moderation: circlePosts.moderation })
        .from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id))).for('share')
      if (!post) fail('NOT_FOUND', '帖子不存在', 404)
      if (post.moderation === 'removed' || !member || !complete(member) || member.id === post.authorId) return
      const eventId = input.eventId.toLowerCase()
      await tx.insert(reads).values({ id: eventId, postId: post.id, memberId: member.id })
        .onDuplicateKeyUpdate({ set: { id: sql`${reads.id}` } })
      const [event] = await tx.select({ postId: reads.postId, memberId: reads.memberId }).from(reads).where(eq(reads.id, eventId)).for('update')
      if (event.postId !== post.id || event.memberId !== member.id) fail('READING_EVENT_CONFLICT', '浏览记录标识已使用，请重新打开帖子', 409)
    })
    return { ok: true }
  }
  async readers(id: string, query: PageQuery, header?: string): Promise<CircleReadersListDto> {
    const member = await this.identity.require(header, true)
    return this.database.db.transaction(async tx => {
      const [post] = await tx.select({ authorId: circlePosts.authorId, moderation: circlePosts.moderation }).from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id)))
      if (!post) fail('NOT_FOUND', '帖子不存在', 404)
      if (post.moderation === 'removed') return { items: [], total: 0, hasMore: false }
      const [{ total }] = await tx.select({ total: countDistinct(reads.memberId) }).from(reads).where(eq(reads.postId, id))
      const rows = await tx.select({ memberId: members.id, displayName: members.displayName, avatarUrl: members.avatarUrl,
        readCount: count(), lastRead: max(reads.recordedAt) }).from(reads).innerJoin(members, eq(reads.memberId, members.id))
        .where(eq(reads.postId, id)).groupBy(members.id, members.displayName, members.avatarUrl)
        .orderBy(desc(max(reads.recordedAt)), desc(members.id)).limit(query.limit).offset(query.offset)
      const items = rows.map(({ memberId, displayName, avatarUrl, readCount, lastRead }) => ({
        memberId, displayName: displayName ?? '', avatarUrl,
        ...(member?.id === post.authorId ? { readCount, lastReadAt: lastRead!.toISOString() } : {}),
      }))
      return { items, total, hasMore: query.offset + items.length < total }
    })
  }
  private async ownedImages(db: CircleTx | FlowDatabase['db'], imageIds: string[], memberId: string) {
    if (!imageIds.length) return []
    const images = await db.select().from(circleImages).where(inArray(circleImages.id, imageIds))
    if (images.length !== imageIds.length || images.some(image => image.ownerId !== memberId)) fail('INVALID_IMAGE', '请选择本人上传的图片')
    return images
  }

  private async attach(tx: CircleTx, postId: string, imageIds: string[], memberId: string) {
    await this.ownedImages(tx, imageIds, memberId)
    await tx.delete(circlePostImages).where(eq(circlePostImages.postId, postId))
    if (imageIds.length) await tx.insert(circlePostImages).values(imageIds.map((imageId, position) => ({ id: randomUUID(), postId, imageId, position })))
  }

  private async checkNewPostImages(imageIds: string[], memberId: string, previousId?: string): Promise<string[]> {
    if (!this.safety || !imageIds.length) return []
    const saved = previousId ? await this.database.db.select({ id: circlePostImages.imageId }).from(circlePostImages)
      .where(eq(circlePostImages.postId, previousId)) : []
    const retained = saved.map(row => row.id).filter(id => imageIds.includes(id))
    const pending = imageIds.filter(id => !saved.some(old => old.id === id))
    if (!pending.length) return retained
    const images = await this.ownedImages(this.database.db, pending, memberId)
    for (const image of images) await this.checkImageBytes(memberId, image.filename)
    return retained
  }

  private async checkImageBytes(memberId: string, filename: string) {
    if (!this.safety) fail('CONTENT_CHECK_UNAVAILABLE', '内容审核暂不可用，请稍后重试', 503)
    if (!/^[a-f0-9-]{36}\.(png|jpg)$/.test(filename)) fail('INVALID_IMAGE', '请重新上传需要审核的图片')
    const bytes = await readFile(resolve(this.directory(), filename)).catch(() => fail('INVALID_IMAGE', '请重新上传需要审核的图片'))
    await this.safety.checkImage(memberId, 3, bytes, filename.endsWith('.png') ? 'image/png' : 'image/jpeg')
  }

  private async findByRequest(memberId: string, requestId: string) {
    const [existing] = await this.database.db.select().from(circlePosts)
      .where(and(eq(circlePosts.authorId, memberId), eq(circlePosts.requestId, requestId)))
    return existing
  }

  private checkPostText(memberId: string, values: PostValues) {
    return this.safety?.checkText(memberId, 3, [values.title, values.body, values.location, values.area, values.price, values.storeName])
  }

  async submitForReview(input: CircleWriteInput, header?: string) {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
    if (!this.publications || !this.safety) fail('CONTENT_CHECK_UNAVAILABLE', '内容审核暂不可用，请稍后重试', 503)
    if (input.communityId) await this.requireJoined(this.database.db, member.id, input.communityId)
    const values = { ...postValues(input), communityId: input.communityId, visibility:input.visibility, policyVersion:input.policyVersion }
    if (input.visibility) await this.database.db.transaction(tx => publicationScope(tx,input.communityId,member.id,input.visibility,input.policyVersion))
    const requestId = postRequest(input)
    const imageIds = input.imageIds.map(id => id.toLowerCase())
    const existing = await this.findByRequest(member.id, requestId)
    const targetId = existing?.id ?? newPostId(member.id, requestId)
    const submitted = await this.publications.getByTarget(member.id, 'circle', targetId)
    if (submitted) return submitted
    if (!existing) {
      await this.ownedImages(this.database.db, imageIds, member.id)
      await this.checkPostText(member.id, values)
    }
    return this.publications.enqueue(member.id, 'circle', targetId, requestId, values.title, imageIds, values)
  }

  private async publishReviewedPost(job: PublicationReviewJob) {
    if (await this.findByRequest(job.memberId, job.requestKey)) return
    const references = job.references.map(id => id.toLowerCase())
    const owned = await this.ownedImages(this.database.db, references, job.memberId)
    const fileById = new Map(owned.map(image => [image.id, image.filename]))
    await reviewImages(references, ref => this.checkImageBytes(job.memberId, fileById.get(ref)!))
    await this.writePost(job.memberId, job.requestKey, job.payload as PostValues, references, { targetId: job.targetId })
  }

  async save(input: CircleWriteInput, header?: string, id?: string) {
    const member = (await this.identity.require(header))!, values = postValues(input)
    const requestId = postRequest(input)
    let retained: string[] = []
    if (this.safety) {
      if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先绑定手机号并设置头像、名称', 403)
      if (input.communityId) await this.requireJoined(this.database.db, member.id, input.communityId)
      if (id) {
        const [post] = await this.database.db.select().from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id)))
        requireAuthor(post, member.id)
        if (post.lifecycle === 'ended' && post.moderation !== 'removed') fail('POST_ENDED', '帖子已结束，不能修改', 409)
      } else {
        const existing = await this.findByRequest(member.id, requestId)
        if (existing) return this.detail(existing.id, header, true)
      }
      await this.checkPostText(member.id, values)
      retained = await this.checkNewPostImages(input.imageIds, member.id, id)
    }
    const postId = await this.writePost(member.id, requestId, { ...values, communityId: input.communityId, visibility: input.visibility, policyVersion: input.policyVersion }, input.imageIds, { id, retained })
    return this.detail(postId, header, true)
  }

  private async writePost(memberId: string, requestId: string, { communityId, visibility, policyVersion, ...values }: PostValues, imageIds: string[],
    options: { id?: string; retained?: string[]; targetId?: string }) {
    return this.database.db.transaction(async tx => {
      await this.profile(tx, memberId)
      if (communityId) await this.requireJoined(tx, memberId, communityId, true)
      let { id } = options
      const retained = options.retained ?? []
      if (id) {
        const [post] = await tx.select().from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(memberId))).for('update')
        requireAuthor(post, memberId)
        if (communityId && post.communityId !== communityId) fail('COMMUNITY_MISMATCH', '不能跨社群编辑帖子', 409)
        if (post.lifecycle === 'ended' && post.moderation !== 'removed') fail('POST_ENDED', '帖子已结束，不能修改', 409)
        if (retained.length) {
          const attached = await tx.select({ id: circlePostImages.imageId }).from(circlePostImages)
            .where(eq(circlePostImages.postId, id)).for('update')
          if (retained.some(imageId => !attached.some(row => row.id === imageId))) {
            fail('POST_CHANGED_RETRY', '帖子图片已变化，请重新保存', 409)
          }
        }
        await tx.update(circlePosts).set({ ...values, updatedAt: new Date() }).where(eq(circlePosts.id, id))
      } else {
        const [existing] = await tx.select().from(circlePosts).where(and(eq(circlePosts.authorId, memberId), eq(circlePosts.requestId, requestId)))
        if (existing) {
          if ((existing.communityId ?? null) !== (communityId ?? null)) fail('COMMUNITY_MISMATCH', '请重新提交帖子', 409)
          return existing.id
        }
        id = options.targetId ?? newPostId(memberId, requestId)
        await tx.insert(circlePosts).values({ id, authorId: memberId, requestId, communityId, visibility: await publicationScope(tx,communityId,memberId,visibility,policyVersion), ...values })
      }
      await this.attach(tx, id, imageIds, memberId)
      return id
    })
  }
  async end(id: string, header?: string) {
    const member = (await this.identity.require(header))!
    await this.database.db.transaction(async tx => {
      const [post] = await tx.select().from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id))).for('update')
      requireAuthor(post, member.id)
      if (post.moderation === 'removed') fail('POST_REMOVED', '下架帖子不能主动结束', 409)
      if (post.lifecycle === 'open') await tx.update(circlePosts).set({ lifecycle: 'ended', updatedAt: new Date() }).where(eq(circlePosts.id, id))
    })
    return { ok: true }
  }
  async intent(id: string, input: CircleIntentInput, header?: string) {
    const member = (await this.identity.require(header))!
    return this.database.db.transaction(async tx => {
      await this.profile(tx, member.id)
      const [post] = await tx.select().from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id))).for('update')
      if (!post) fail('NOT_FOUND', '帖子不存在', 404)
      const [existing] = await tx.select({ id: circleIntents.id }).from(circleIntents).where(and(eq(circleIntents.postId, id), eq(circleIntents.memberId, member.id), eq(circleIntents.requestId, input.requestId)))
      if (existing) return { ok: true }
      if (postState(post) !== 'open') fail('POST_UNAVAILABLE', '帖子已结束或下架，不再接收新意向', 409)
      const intentId = randomUUID()
      await tx.insert(circleIntents).values({ id: intentId, postId: id, memberId: member.id, requestId: input.requestId, phone: input.phone.trim() })
      if (post.authorId !== member.id) await tx.insert(circleInboxItems).values({
        id: randomUUID(), recipientMemberId: post.authorId, postId: id, intentId, kind: 'intent',
      })
      return { ok: true }
    })
  }
  async intents(id: string, query: CircleIntentQuery, header?: string): Promise<CircleIntentListDto> {
    const member = (await this.identity.require(header))!
    return this.database.db.transaction(async tx => {
      const [post] = await tx.select().from(circlePosts).where(and(eq(circlePosts.id, id), visiblePost(member?.id)))
      requireAuthor(post, member.id)
      const where = eq(circleIntents.postId, id)
      let offset = query.offset
      if (query.intentId) {
        const [target] = await tx.select({ id: circleIntents.id, createdAt: circleIntents.createdAt }).from(circleIntents)
          .where(and(where, eq(circleIntents.id, query.intentId)))
        if (!target) fail('NOT_FOUND', '合作意向不存在', 404)
        const [{ before }] = await tx.select({ before: count() }).from(circleIntents).where(and(where, or(
          gt(circleIntents.createdAt, target.createdAt), and(eq(circleIntents.createdAt, target.createdAt), gt(circleIntents.id, target.id)))))
        offset = Math.floor(before / query.limit) * query.limit
      }
      const rows = await tx.select({ intent: circleIntents, member: { id: members.id, displayName: members.displayName, avatarUrl: members.avatarUrl } }).from(circleIntents)
        .innerJoin(members, eq(members.id, circleIntents.memberId)).where(where).orderBy(desc(circleIntents.createdAt), desc(circleIntents.id)).limit(query.limit + 1).offset(offset)
      const items = rows.slice(0, query.limit).map(({ intent, member }) => ({ id: intent.id, member, phone: intent.phone, createdAt: intent.createdAt.toISOString() }))
      return { hasMore: rows.length > query.limit, items, nextOffset: offset + items.length }
    })
  }
  async upload(input: AvatarInput, header?: string, defer = false) {
    const member = (await this.identity.require(header))!
    if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先完善资料', 403)
    const bytes = await validAvatar(input), id = randomUUID(), filename = id + (input.mimeType === 'image/png' ? '.png' : '.jpg')
    if (!defer) await this.safety?.checkImage(member.id, 3, bytes, input.mimeType === 'image/png' ? 'image/png' : 'image/jpeg')
    await mkdir(this.directory(), { recursive: true })
    const path = resolve(this.directory(), filename)
    await writeFile(path, bytes, { flag: 'wx' })
    try {
      await this.database.db.transaction(async tx => { await this.profile(tx, member.id); await tx.insert(circleImages).values({ id, ownerId: member.id, filename }) })
    } catch (error) { await unlink(path).catch(() => undefined); throw error }
    return { id, url: '/api/v1/circle/images/' + id }
  }
  async image(id: string, header?: string) {
    const [image] = await this.database.db.select().from(circleImages).where(eq(circleImages.id, id))
    if (!image) fail('NOT_FOUND', '图片不存在', 404)
    const viewer = header ? await this.identity.require(header, true) : undefined
    const [publicUse] = await this.database.db.select({ id: circlePosts.id }).from(circlePostImages).innerJoin(circlePosts, eq(circlePosts.id, circlePostImages.postId))
      .where(and(eq(circlePostImages.imageId, id), visiblePost(viewer?.id), eq(circlePosts.moderation, 'normal'))).limit(1)
    if (!publicUse && viewer?.id !== image.ownerId) fail('NOT_FOUND', '图片不存在', 404)
    if (!/^[a-f0-9-]{36}\.(png|jpg)$/.test(image.filename)) fail('NOT_FOUND', '图片不存在', 404)
    try { return { bytes: await readFile(resolve(this.directory(), image.filename)), type: image.filename.endsWith('.png') ? 'image/png' : 'image/jpeg' } }
    catch { fail('NOT_FOUND', '图片不存在', 404) }
  }
  async adminList(tx: CircleTx, query: CircleQuery) {
    const rows = await tx.select().from(circlePosts).where(and(
      query.communityId ? eq(circlePosts.communityId, query.communityId) : undefined,
      query.category === 'all' ? undefined : eq(circlePosts.category, query.category as CircleWriteInput['category'])))
      .orderBy(desc(circlePosts.createdAt), desc(circlePosts.id)).limit(query.limit + 1).offset(query.offset)
    const page = rows.slice(0, query.limit), summaries = await this.summaries(tx, page)
    return { hasMore: rows.length > query.limit, items: await Promise.all(page.map(row => this.present(tx, row, row.authorId, summaries.get(row.id)))) }
  }
  async moderate(tx: CircleTx, id: string, action: 'remove' | 'restore', reason: string, adminId: string | { memberId:string }) {
    if (!reason?.trim() || reason.trim().length > 1000) fail('INVALID_REASON', '请填写 1–1000 字操作原因')
    const [post] = await tx.select().from(circlePosts).where(eq(circlePosts.id, id)).for('update')
    if (!post) fail('NOT_FOUND', '帖子不存在', 404)
    const moderation = action === 'remove' ? 'removed' : 'normal'
    if (post.moderation !== moderation) {
      await tx.update(circlePosts).set({ moderation, removalReason: action === 'remove' ? reason.trim() : null, updatedAt: new Date() }).where(eq(circlePosts.id, id))
      await tx.insert(circleOperations).values({ id: randomUUID(), postId: id, ...(typeof adminId==='string'?{adminId}:{officeMemberId:adminId.memberId}), action, reason: reason.trim() })
    }
    return { ok: true }
  }
  async history(tx: CircleTx, id: string, query: PageQuery) {
    const [post] = await tx.select({ id: circlePosts.id }).from(circlePosts).where(eq(circlePosts.id, id))
    if (!post) fail('NOT_FOUND', '帖子不存在', 404)
    const rows = await tx.select({ operation: circleOperations,
      actorName: sql<string | null>`coalesce(${adminAccounts.displayName}, ${members.displayName})` })
      .from(circleOperations).leftJoin(adminAccounts, eq(adminAccounts.id, circleOperations.adminId))
      .leftJoin(members, eq(members.id, circleOperations.officeMemberId))
      .where(eq(circleOperations.postId, id)).orderBy(desc(circleOperations.createdAt), desc(circleOperations.id)).limit(query.limit + 1).offset(query.offset)
    return { hasMore: rows.length > query.limit, items: rows.slice(0, query.limit).map(({ operation, actorName }) => ({ id: operation.id, action: operation.action, reason: operation.reason, actorName, createdAt: operation.createdAt.toISOString() })) }
  }
}
