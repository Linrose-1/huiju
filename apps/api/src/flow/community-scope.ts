import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { fail } from './common.js'
import type { FlowDatabase } from './common.js'
import { offices } from '../database/schema/community-office.js'
import { communities, type contentVisibility } from '../database/schema/communities.js'
import { activities } from '../database/schema/activities.js'
import { circlePosts } from '../database/schema/circle.js'
import { communityMembers, DEFAULT_COMMUNITY_ID } from '../database/schema/communities.js'

import { available,guardService } from '../communities/subscription-state.js'
type Tx = Parameters<Parameters<FlowDatabase['db']['transaction']>[0]>[0]
export type Audience = typeof contentVisibility[number]
export async function publicationScope(tx: Tx, id: string | undefined, memberId: string, scope?: Audience, version?: number): Promise<Audience> {
  if (!id) {
    if (scope && scope !== 'platform') fail('COMMUNITY_REQUIRED','请选择发布社群',400)
    return 'platform'
  }
  if(id!==DEFAULT_COMMUNITY_ID) {
    await tx.select({id:offices.communityId}).from(offices).where(eq(offices.communityId,id)).for('share')
    await guardService(tx,id,'publish')
  }
  if (scope === 'platform') {
    const [office] = await tx.select().from(offices).where(eq(offices.communityId,id)).for('share')
    const [group] = await tx.select().from(communities).where(eq(communities.id,id)).for('share')
    if (!office || group?.operatingMode !== 'open' || office.policyVersion !== version) {
      fail('COMMUNITY_PUBLIC_UNAVAILABLE','社群未开放或配置已变化，请重新选择可见范围',409)
    }
  }
  if (scope === 'registered') {
    const [row] = await tx.select().from(communityMembers).where(and(eq(communityMembers.communityId,id),eq(communityMembers.memberId,memberId))).for('share')
    if (!row?.isRegistered) fail('COMMUNITY_REGISTERED_REQUIRED','仅在册会员可以向在册会员发布',403)
  }
  return scope ?? 'members'
}

// Number allocation alone is neither a confirmed join nor a paid seat.
export const confirmedCommunityMember = or(
  eq(communityMembers.isRegistered, true), isNotNull(communityMembers.joinConfirmedAt),
)
export const currentCommunityMember = and(available(sql`${communityMembers}.${sql.identifier("community_id")}`), confirmedCommunityMember)
// Preserve the existing default organization's application and roster workflows only.
export const rosterRelation = or(eq(communityMembers.communityId, DEFAULT_COMMUNITY_ID), currentCommunityMember)

// Keep correlated columns qualified even when Drizzle renders a single-table SELECT.
function visibleContent(table: typeof activities | typeof circlePosts, memberId?: string) {
  const community = sql`${table}.${sql.identifier('community_id')}`
  const published = sql`(${table.visibility} = 'platform' and exists (select 1 from communities c where c.id = ${community} and c.operating_mode = 'open'))`
  const internal = memberId ? sql`exists (
    select 1 from community_members cm where cm.community_id = ${community}
    and cm.member_id = ${memberId} and (cm.is_registered = true or
      (cm.join_confirmed_at is not null and ${table}.${sql.identifier('visibility')} in ('members','platform'))))` : undefined
  return and(available(community),or(published, internal))
}

export function visibleActivity(memberId?: string) {
  return visibleContent(activities, memberId)
}

export function visiblePost(memberId?: string) {
  // Null/null identifies pre-migration platform posts. Never infer a community from the author.
  const platform = and(isNull(circlePosts.communityId),
    or(isNull(circlePosts.visibility), sql`${circlePosts.visibility} = 'platform'`))
  return or(platform, and(isNotNull(circlePosts.visibility), visibleContent(circlePosts, memberId)))
}
