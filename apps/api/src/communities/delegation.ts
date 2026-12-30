import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { communityMembers } from '../database/schema/communities.js'
import { chairs, delegates as d, communityEvents as e } from '../database/schema/community-office.js'
import { members } from '../database/schema/members.js'
import { fail, FlowDatabase } from '../flow/common.js'
import { complete } from '../flow/identity.js'
import { currentCommunityMember } from '../flow/community-scope.js'
import type { PageQuery } from '../flow/pagination.js'
import { OfficeAccount, requireChair } from './account.js'
import { lockOffice } from './handover.js'
import { officeRestrictions } from './opening-status.js'
import { authority, catalog, delegated } from './rights.js'
import { record, type Tx } from './common.js'
import type { DelegateChange, DelegatePage, GrantHistory, DelegateCandidatesPage, DelegateCandidatesQuery, DelegateListQuery } from './delegation-dto.js'

const actions:Record<string,string> = {
  'chair.appoint':'任命会长','chair.remove':'解除会长','grant.appoint':'任命','grant.edit':'调整授权',
  'grant.clear':'清空权限','grant.remove':'解除任命',
}
function permissionCount(value:unknown) {
  if (value && typeof value==='object' && 'permissions' in value && Array.isArray(value.permissions)) return value.permissions.length
}
function summary(value:unknown) {
  if (typeof value==='string') return value
  if (!value || typeof value!=='object' || !('permissions' in value) || !Array.isArray(value.permissions)) return '未任命'
  const role = 'role' in value && value.role==='operator' ? '运营' : '助理'
  return role+' · '+(value.permissions.map(key=>catalog.find(r=>r.key===key)?.label ?? key).join('、') || '无权限')
}
async function personFor(tx:Tx,id:string,number:string,existing:boolean) {
  const [row] = await tx.select({person:members,registered:communityMembers.isRegistered,joined:communityMembers.joinConfirmedAt,
    chair:chairs.memberId}).from(members)
    .leftJoin(communityMembers,and(eq(communityMembers.communityId,id),eq(communityMembers.memberId,members.id)))
    .leftJoin(chairs,and(eq(chairs.communityId,id),eq(chairs.memberId,members.id)))
    .where(eq(members.memberNumber,number)).for('share')
  if (!row || row.chair || (!existing && (!(row.registered || row.joined) || row.person.kind!=='member' || !complete(row.person)))) {
    return fail('DELEGATE_TARGET','请输入本社群中非会长成员的用户编号',400)
  }
  return row.person
}
@Injectable()
export class DelegationService {
  constructor(private readonly db:FlowDatabase,private readonly accounts:OfficeAccount) {}
  async access(id:string,header?:string) {
    const actor = await this.accounts.actor(header)
    return this.db.db.transaction(async tx => {
      const grant = await authority(tx,id,actor)
      const restrictions = await officeRestrictions(tx, [id])
      return { ...grant, restriction: restrictions.get(id) }
    })
  }
  private async manage<T>(id:string,header:string|undefined,write:boolean,fn:(tx:Tx,actor:string)=>Promise<T>) {
    const actor = await this.accounts.actor(header)
    return this.db.db.transaction(async tx=>{
      if (write) await lockOffice(tx,id)
      await requireChair(tx,id,actor)
      return fn(tx,actor)
    })
  }
  candidate(id:string,number:string,header?:string) {
    return this.manage(id,header,false,async tx=>{
      const person = await personFor(tx,id,number,false)
      const [existing] = await tx.select().from(d).where(delegated(id,person.id))
      if (existing) fail('DELEGATE_EXISTS','请从现有管理员列表调整权限',409)
      return {number:person.memberNumber,name:person.displayName!,role:'assistant' as const,permissions:[],revision:''}
    })
  }
  candidates(id:string,page:DelegateCandidatesQuery,header?:string):Promise<DelegateCandidatesPage> {
    return this.manage(id,header,false,async tx=>{
      const term = page.search?.trim()
      // Apply the same eligibility as personFor/complete before pagination. Selection and saving still recheck it.
      const membership=eq(members.id,communityMembers.memberId)
      const chair=and(eq(chairs.communityId,communityMembers.communityId),eq(chairs.memberId,members.id))
      const delegate=and(eq(d.communityId,communityMembers.communityId),eq(d.memberId,members.id))
      const eligible=and(
          eq(communityMembers.communityId,id),currentCommunityMember,
          isNull(chairs.memberId),isNull(d.memberId),eq(members.kind,'member'),
          eq(members.avatarSetByUser,true),eq(members.nameSetByUser,true),
          sql`length(${members.boundPhone}) > 0 and length(${members.avatarUrl}) > 0 and ${members.displayName} regexp '[^[:space:]]'`,
          term ? sql`(locate(${term}, ${members.displayName}) > 0 or locate(${term}, ${communityMembers.userNumber}) > 0
            or locate(${term}, ${members.memberNumber}) > 0)` : undefined,
        )
      const [stats]=await tx.select({total:count()}).from(communityMembers)
        .innerJoin(members,membership).leftJoin(chairs,chair).leftJoin(d,delegate).where(eligible)
      const rows = await tx.select({
        name:members.displayName, number:members.memberNumber, communityNumber:communityMembers.userNumber,
      }).from(communityMembers)
        .innerJoin(members,membership).leftJoin(chairs,chair).leftJoin(d,delegate).where(eligible)
        .orderBy(communityMembers.sequenceNo).limit(page.limit+1).offset(page.offset)
      return {total:stats!.total,items:rows.slice(0,page.limit).map(row=>({...row,name:row.name!})),hasMore:rows.length>page.limit}
    })
  }
  list(id:string,page:DelegateListQuery,header?:string):Promise<DelegatePage> {
    return this.manage(id,header,false,async tx=>{
      const term=page.search?.trim()
      const match=and(eq(d.communityId,id),term
        ?sql`(locate(${term}, ${members.displayName}) > 0 or locate(${term}, ${members.memberNumber}) > 0)`:undefined)
      const [stats]=await tx.select({total:count(),operators:sql`coalesce(sum(${d.role} = 'operator'),0)`.mapWith(Number)})
        .from(d).innerJoin(members,eq(members.id,d.memberId)).where(match)
      const rows = await tx.select({number:members.memberNumber,name:members.displayName,role:d.role,
        permissions:d.permissions,revision:d.revision}).from(d).innerJoin(members,eq(members.id,d.memberId))
        .where(and(match,page.role?eq(d.role,page.role):undefined))
        .orderBy(desc(d.appointedAt),d.memberId).limit(page.limit+1).offset(page.offset)
      return {...stats!,catalog,items:rows.slice(0,page.limit).map(row=>({...row,name:row.name || '会员'})),hasMore:rows.length>page.limit}
    })
  }
  change(id:string,input:DelegateChange,header?:string) {
    return this.manage(id,header,true,async (tx,actor)=>{
      const {action,number,permissions,role,confirmed,revision} = input
      const drop = action==='remove' || action==='clear'
      const person = await personFor(tx,id,number,drop)
      const where = delegated(id,person.id)
      const [old] = await tx.select().from(d).where(where).for('update')
      if ((action==='appoint' ? !!old || !!revision : !old || revision!==old.revision)
        || (drop && (role!==old?.role || permissions.length))) {
        return fail('GRANT_CHANGED','任命或权限已变化，请刷新后重新选择',409)
      }
      const required = catalog.filter(r=>r.sensitive && permissions.includes(r.key)
        && (old?.role!==role || !old.permissions.includes(r.key)))
      if (required.length!==confirmed.length || required.some(r=>!confirmed.includes(r.key))) {
        return fail('GRANT_CONFIRM','请逐项核对本次新增的敏感权限并再次确认',400)
      }
      const next = {role,permissions,revision:randomUUID()}
      if (action==='remove') await tx.delete(d).where(where)
      else if (old) await tx.update(d).set(next).where(where)
      else await tx.insert(d).values({communityId:id,memberId:person.id,...next})
      await record(tx,{memberId:actor},'grant.'+action,{targetId:person.id,name:person.displayName,number:person.memberNumber,
        before:old ? {role:old.role,permissions:old.permissions} : null,after:action==='remove'?null:next,confirmed},id)
      return {ok:true}
    })
  }
  history(id:string,page:PageQuery,header?:string):Promise<GrantHistory> {
    return this.manage(id,header,false,async tx=>{
      const condition=and(eq(e.communityId,id),inArray(e.action,Object.keys(actions)))
      const [stats]=await tx.select({total:count()}).from(e).where(condition)
      const rows = await tx.select({id:e.id,action:e.action,name:members.displayName,number:members.memberNumber,
        time:e.createdAt,details:e.details}).from(e).leftJoin(members,eq(members.id,e.memberId))
        .where(condition).orderBy(desc(e.createdAt),desc(e.id))
        .limit(page.limit+1).offset(page.offset)
      return {total:stats!.total,hasMore:rows.length>page.limit,items:rows.slice(0,page.limit).map(({id,action,name,number,time,details})=>({
        beforeCount:permissionCount(details.before),afterCount:permissionCount(details.after),
        id,action:actions[action]!,actor:(name || '管理员')+' '+(number || ''),time:time.toISOString(),
        target:String(details.name || '会员')+' '+String(details.number || details.targetId),
        before:summary(details.before),after:summary(details.after),
      }))}
    })
  }
}
