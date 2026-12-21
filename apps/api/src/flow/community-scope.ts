import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { activities } from '../database/schema/activities.js'
import { circlePosts } from '../database/schema/circle.js'
import { communityMembers, DEFAULT_COMMUNITY_ID } from '../database/schema/communities.js'

// Number allocation alone is neither a confirmed join nor a paid seat.
export const currentCommunityMember = or(
  eq(communityMembers.isRegistered, true), isNotNull(communityMembers.joinConfirmedAt),
)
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
  return or(published, internal)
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
