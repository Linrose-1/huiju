import { lockEnrollment } from '../communities/subscription-state.js'
import { registrationChanged } from '../communities/title-state.js'
import { Injectable } from '@nestjs/common'
import { rosterRelation } from './community-scope.js'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, exists } from 'drizzle-orm'
import { communities, communityAdminGrants, communityMembers, communityMembershipApplications as applications, communityMembershipFees } from '../database/schema/communities.js'
import { members } from '../database/schema/members.js'
import { fail, FlowDatabase } from './common.js'
import { complete, IdentityService, validAvatar } from './identity.js'
import type { MembershipApplicationInput, MembershipReviewQuery, PaidMembershipResultDto, PaidMembershipSubmittedDto } from './paid-membership-dto.js'

type Transaction = Parameters<Parameters<FlowDatabase['db']['transaction']>[0]>[0]
const relation = (communityId: string, memberId: string) =>
  and(eq(communityMembers.communityId, communityId), eq(communityMembers.memberId, memberId), rosterRelation)
const ownApplication = (communityId: string, memberId: string) =>
  and(eq(applications.communityId, communityId), eq(applications.memberId, memberId), eq(applications.current, true))
const targetApplication = (communityId: string, applicationId: string) =>
  and(eq(applications.communityId, communityId), eq(applications.id, applicationId), eq(applications.current, true))
const statusFields = { id: applications.id, status: applications.status, mode: applications.mode, amountCents: applications.amountCents }

// Called with the community member locked, in the same transaction as revocation.
export async function archiveMembershipApplication(tx: Transaction, communityId: string, memberId: string) {
  await tx.update(applications).set({ current: null }).where(ownApplication(communityId, memberId))
}

async function applicationProof(mode: 'free' | 'paid', { mimeType, base64 }: MembershipApplicationInput):
Promise<Pick<typeof applications.$inferInsert, 'proof' | 'proofMimeType'>> {
  if (mode === 'free') {
    if (mimeType !== undefined || base64 !== undefined) fail('FREE_MEMBERSHIP_NO_PROOF', '免费入会申请无需上传缴费凭证')
    return { proof: null, proofMimeType: null }
  }
  if ((mimeType !== 'image/png' && mimeType !== 'image/jpeg') || !base64) {
    fail('MEMBERSHIP_PROOF_REQUIRED', '请上传一张缴费凭证')
  }
  return { proof: await validAvatar({ mimeType, base64 }), proofMimeType: mimeType }
}

@Injectable()
export class PaidMembershipService {
  constructor(private readonly database: FlowDatabase, private readonly identity: IdentityService) {}

  async status(communityId: string, header?: string): Promise<PaidMembershipResultDto> {
    const caller = (await this.identity.require(header))!
    const row = await this.statusForMember(communityId, caller.id)
    if (row) return { application: row }
    const [membership] = await this.database.db.select({ communityId: communityMembers.communityId })
      .from(communityMembers).where(relation(communityId, caller.id)).limit(1)
    if (!membership) fail('APPLICATION_ORGANIZATION_UNAVAILABLE', '当前无法申请该组织', 404)
    return { application: null }
  }

  async submit(communityId: string, input: MembershipApplicationInput, header?: string): Promise<PaidMembershipSubmittedDto> {
    const caller = (await this.identity.require(header))!
    const existing = await this.statusForMember(communityId, caller.id)
    if (existing) return { application: existing }
    if (!complete(caller)) fail('PROFILE_INCOMPLETE', '请先完善手机号、头像和用户名称', 403)
    return this.database.db.transaction(async tx => {
      const [membership] = await tx.select({ isRegistered: communityMembers.isRegistered })
        .from(communityMembers).where(relation(communityId, caller.id)).for('update')
      if (!membership) fail('APPLICATION_ORGANIZATION_UNAVAILABLE', '当前无法申请该组织', 404)
      const [community] = await tx.select({ id: communities.id, name: communities.name })
        .from(communities).where(eq(communities.id, communityId)).limit(1)
      if (!community) fail('APPLICATION_ORGANIZATION_UNAVAILABLE', '当前无法申请该组织', 404)
      const [saved] = await tx.select(statusFields).from(applications).where(ownApplication(communityId, caller.id)).for('update')
      const organization = { communityId: community.id, communityName: community.name }
      if (saved) return { application: { ...organization, ...saved } }
      if (membership.isRegistered) fail('APPLICATION_ORGANIZATION_UNAVAILABLE', '当前无法申请该组织', 404)
      const [fee] = await tx.select({ mode: communityMembershipFees.mode, amountCents: communityMembershipFees.amountCents })
        .from(communityMembershipFees).where(eq(communityMembershipFees.communityId, communityId)).for('share')
      if (!fee || (fee.mode === 'paid' && !fee.amountCents)) {
        fail('MEMBERSHIP_FEE_NOT_CONFIGURED', '该组织当前未配置入会费用', 409)
      }
      const { mode } = fee
      const proof = await applicationProof(mode, input)
      const id = randomUUID()
      const amountCents = mode === 'free' ? 0 : fee.amountCents!
      await tx.insert(applications).values({ id, communityId: community.id, memberId: caller.id, amountCents, mode, ...proof })
      return { application: { ...organization, id, status: 'pending_review', mode, amountCents } }
    })
  }

  private async statusForMember(communityId: string, memberId: string) {
    const [row] = await this.database.db.select({ ...statusFields, communityId: communities.id, communityName: communities.name })
      .from(applications).innerJoin(communities, eq(applications.communityId, communities.id))
      .where(ownApplication(communityId, memberId)).limit(1)
    return row
  }

  async reviewOrganizations(tx: Transaction, page: MembershipReviewQuery, reviewerId?: string) {
    const reviewScope = reviewerId === undefined ? undefined : exists(tx.select({ id: communityAdminGrants.communityId })
      .from(communityAdminGrants).where(and(eq(communityAdminGrants.adminAccountId, reviewerId),
        eq(communityAdminGrants.communityId, communities.id), eq(communityAdminGrants.canReviewMembershipApplications, true))).for('share'))
    const rows = await tx.select({ id: communities.id, name: communities.name }).from(communities)
      .where(and(reviewScope, exists(tx.select({ id: applications.id }).from(applications)
        .where(and(eq(applications.communityId, communities.id), eq(applications.current, true), eq(applications.status, 'pending_review'), eq(applications.mode, page.mode))))))
      .orderBy(asc(communities.id)).limit(page.limit + 1).offset(page.offset)
    return { items: rows.slice(0, page.limit), hasMore: rows.length > page.limit }
  }

  async pending(tx: Transaction, communityId: string, page: MembershipReviewQuery) {
    const rows = await tx.select({ id: applications.id, displayName: members.displayName, amountCents: applications.amountCents, createdAt: applications.createdAt })
      .from(applications).innerJoin(members, eq(members.id, applications.memberId))
      .where(and(eq(applications.communityId, communityId), eq(applications.current, true), eq(applications.status, 'pending_review'), eq(applications.mode, page.mode)))
      .orderBy(asc(applications.createdAt), asc(applications.id)).limit(page.limit + 1).offset(page.offset)
    return { items: rows.slice(0, page.limit).map(row => ({ ...row, createdAt: row.createdAt.toISOString() })), hasMore: rows.length > page.limit }
  }

  async proof(tx: Transaction, communityId: string, applicationId: string) {
    const [image] = await tx.select({ bytes: applications.proof, type: applications.proofMimeType }).from(applications)
      .where(and(targetApplication(communityId, applicationId), eq(applications.status, 'pending_review'), eq(applications.mode, 'paid'))).limit(1)
    if (!image?.bytes || !image.type) fail('MEMBERSHIP_APPLICATION_NOT_FOUND', '找不到待核对的缴费凭证', 404)
    return { bytes: image.bytes, type: image.type }
  }

  async approve(tx: Transaction, communityId: string, applicationId: string, actorId: string | { memberId:string }) {
    await lockEnrollment(tx,communityId)
    const target = targetApplication(communityId, applicationId)
    const [application] = await tx.select({ memberId: applications.memberId }).from(applications).where(target).limit(1)
    if (!application) fail('MEMBERSHIP_APPLICATION_NOT_FOUND', '找不到该组织的入会申请', 404)
    const membership = relation(communityId, application.memberId)
    const [member] = await tx.select({ isRegistered: communityMembers.isRegistered })
      .from(communityMembers).where(membership).for('update')
    const [current] = await tx.select({ status: applications.status }).from(applications).where(target).for('update')
    if (!current) fail('MEMBERSHIP_APPLICATION_NOT_FOUND', '找不到该组织的入会申请', 404)
    if (current.status === 'approved') return { ok: true as const }
    if (!member) fail('COMMUNITY_MEMBER_NOT_FOUND', '找不到该申请人的组织关联', 409)
    if (!member.isRegistered) {
      await tx.update(communityMembers).set({ isRegistered: true }).where(membership)
      await registrationChanged(tx,communityId,application.memberId,true,typeof actorId==='string'?{adminId:actorId}:actorId)
    }
    await tx.update(applications).set({ status: 'approved', ...(typeof actorId==='string'?{approvedBy:actorId}:{approvedByMember:actorId.memberId}), approvedAt: new Date() }).where(target)
    return { ok: true as const }
  }
}
