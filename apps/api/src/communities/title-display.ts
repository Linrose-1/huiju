import { available } from './subscription-state.js'
import { and,eq,inArray,isNotNull,or,sql,type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { communities,communityMembers as cm } from '../database/schema/communities.js'
import { chairs,delegates } from '../database/schema/community-office.js'
import { joinSources } from '../database/schema/community-admission.js'
import { assignments as a,favorites as fav,titleRules as rules,titles } from '../database/schema/titles.js'
import type { Tx } from './common.js'
import type { PageQuery } from '../flow/pagination.js'

export type IdentityLine = {
  memberId:string; group:string; label:string; fullName?:string; names:string[]; common:boolean; preferred:boolean; circle:boolean
}
const viewerMembership=alias(cm,'viewer_membership')
const vc=viewerMembership
const shared=or(eq(vc.isRegistered,true),isNotNull(vc.joinConfirmedAt))

// Never accept an arbitrary list of subjects from clients. Only enrich rows the underlying endpoint authorized.
export async function identityLines(tx:Tx,viewer:string|undefined,subjects:string[],groups?:string[],page?:PageQuery,preferMine=false) {
  if (groups && !groups.length) return {items:[] as IdentityLine[],hasMore:false}
  const scope = groups ? and(available(cm.communityId),inArray(cm.communityId,groups))! : available(cm.communityId)
  return scopedLines(tx,viewer,subjects,scope,page,preferMine)
}

// Only WorkService after authority() checks this group's read permission and archival state.
// A retained roster stays readable to its admins, subject to the same title visibility rules.
export function officeIdentityLines(tx:Tx,viewer:string,subjects:string[],group:string) {
  return scopedLines(tx,viewer,subjects,eq(cm.communityId,group))
}

async function scopedLines(tx:Tx,viewer:string|undefined,subjects:string[],scope:SQL,page?:PageQuery,preferMine=false) {
  const ids=[...new Set(subjects)]
  if (!ids.length) return {items:[] as IdentityLine[],hasMore:false}
  const self=viewer && ids.length===1 && viewer===ids[0]
  const allowed=or(eq(rules.scope,'public'),viewer?or(
    eq(cm.memberId,viewer),eq(rules.scope,'platform'),
    and(eq(rules.scope,'registered'),eq(vc.isRegistered,true)),
    and(eq(rules.scope,'private'),or(isNotNull(chairs.memberId),sql`JSON_LENGTH(${delegates.permissions})>0`)),
  ):undefined)
  const query=tx.select({memberId:cm.memberId,group:cm.communityId,ids:a.ids,short:rules.shortName,full:communities.name,
    circle:rules.circle,preferred:fav.communityId,registered:vc.isRegistered,confirmed:vc.joinConfirmedAt})
    .from(cm).innerJoin(rules,eq(rules.communityId,cm.communityId)).innerJoin(communities,eq(communities.id,cm.communityId))
    .leftJoin(a,and(eq(a.communityId,cm.communityId),eq(a.memberId,cm.memberId)))
    .leftJoin(fav,and(eq(fav.communityId,cm.communityId),eq(fav.memberId,cm.memberId)))
    .leftJoin(joinSources,and(eq(joinSources.communityId,cm.communityId),eq(joinSources.memberId,cm.memberId)))
    .leftJoin(vc,and(eq(vc.communityId,cm.communityId),eq(vc.memberId,viewer??'')))
    .leftJoin(chairs,and(eq(chairs.communityId,cm.communityId),eq(chairs.memberId,viewer??'')))
    .leftJoin(delegates,and(eq(delegates.communityId,cm.communityId),eq(delegates.memberId,viewer??'')))
    .where(and(scope,inArray(cm.memberId,ids),eq(cm.isRegistered,true),
      page && self ? undefined : sql`JSON_LENGTH(${a.ids})>0`,allowed))
    .orderBy(cm.memberId,...(preferMine && self ? [sql`${fav.communityId} IS NULL`] : []),
      sql`COALESCE(${joinSources.firstJoinedAt},${cm.joinConfirmedAt},${cm.joinedAt})`,cm.communityId)
  const result=page?await query.limit(page.limit+1).offset(page.offset):await query
  const rows=page?result.slice(0,page.limit):result
  const keys=[...new Set(rows.flatMap(row=>row.ids??[]))]
  const defs=keys.length?await tx.select({id:titles.id,name:titles.name,group:titles.communityId}).from(titles)
    .where(and(inArray(titles.id,keys),eq(titles.active,true))):[]
  const names=new Map(defs.map(d=>[d.group+'/'+d.id,d.name]))
  return {hasMore:!!page && result.length>page.limit,items:rows.map(row=>({
    memberId:row.memberId,group:row.group,label:row.short||row.full,...(preferMine && self ? {fullName:row.full} : {}),common:!!(row.registered||row.confirmed),
    preferred:!!row.preferred,circle:row.circle,
    names:(row.ids??[]).map(key=>names.get(row.group+'/'+key)).filter((name):name is string=>!!name),
  }))}
}

export function chooseIdentity(rows:IdentityLine[],hasCommon:boolean,circle:boolean) {
  const eligible=rows.filter(r=>r.names.length && (!circle || r.circle))
  const common=eligible.filter(r=>r.common)
  const chosen=common.find(r=>r.preferred) ?? common[0] ?? (!hasCommon?eligible.find(r=>r.preferred):undefined)
  return chosen ? chosen.label+'·'+chosen.names[0] : undefined
}
export async function socialTitles(tx:Tx,viewer:string|undefined,subjects:string[],circle:boolean) {
  const {items}=await identityLines(tx,viewer,subjects)
  const result=new Map<string,string>()
  if (!items.length) return result
  // A hidden common community must not cause a fallback to an unrelated favorite.
  const common=viewer?await tx.selectDistinct({id:cm.memberId}).from(cm)
    .innerJoin(vc,and(eq(vc.communityId,cm.communityId),eq(vc.memberId,viewer)))
    .innerJoin(rules,eq(rules.communityId,cm.communityId))
    .where(and(available(cm.communityId),inArray(cm.memberId,subjects),or(eq(cm.isRegistered,true),isNotNull(cm.joinConfirmedAt)),shared)):[]
  const sharedIds=new Set(common.map(r=>r.id))
  for (const subject of new Set(subjects)) {
    const value=chooseIdentity(items.filter(r=>r.memberId===subject),sharedIds.has(subject),circle)
    if (value) result.set(subject,value)
  }
  return result
}

export async function groupLabels(tx:Tx,viewer:string|undefined,subjects:string[],groups:string[]) {
  const {items}=await identityLines(tx,viewer,subjects,groups)
  return new Map(items.map(row=>[row.group+'/'+row.memberId,row.names.map(name=>row.label+'·'+name)]))
}
