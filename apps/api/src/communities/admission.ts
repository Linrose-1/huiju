import { Injectable } from '@nestjs/common'
import { randomBytes, randomUUID } from 'node:crypto'
import { and, count, desc, eq, sql } from 'drizzle-orm'
import { communities, communityMembers as cm, communityMembershipApplications as applications } from '../database/schema/communities.js'
import { chairs, delegates, offices } from '../database/schema/community-office.js'
import { invitations, joinRequests as requests, joinSources } from '../database/schema/community-admission.js'
import { members } from '../database/schema/members.js'
import { fail, FlowDatabase } from '../flow/common.js'
import { allocateCommunityNumber } from '../flow/member-number.js'
import { WechatAdapter } from '../flow/wechat.js'
import type { PageQuery } from '../flow/pagination.js'
import { authority, delegated } from './rights.js'
import { OfficeAccount } from './account.js'
import { record, type Tx } from './common.js'
import { effective, mayInvite } from './policy.js'
import { lockOffice } from './handover.js'
import type { AdmissionDto, ConfirmAdmission, DiscoveryQuery, DiscoveryDto, InvitationDto, JoinDecision, JoinQueueDto, JoinQueueQuery, MyRequestsDto } from './admission-dto.js'

import { available,guardService } from './subscription-state.js'
const invalid = () => fail('GROUP_INVITATION_INVALID','社群入口或邀请已失效，请重新获取',404)
const changed = () => fail('ADMISSION_CHANGED','社群设置或申请状态已变化，请刷新后重新确认',409)
const membership = (id:string, actor:string) => and(eq(cm.communityId,id),eq(cm.memberId,actor))
async function loadGroup(tx: Tx,id: string, write = false) {
  if (!/^c[a-f0-9]{24}$/.test(id)) return invalid()
  if (write) await lockOffice(tx,id)
  else await guardService(tx,id,'write')
  const [row] = await tx.select({ group:communities,office:offices }).from(offices)
    .innerJoin(communities,eq(communities.id,offices.communityId)).where(eq(offices.communityId,id)).for('share')
  if (!row) return invalid()
  return {id,name:row.group.name,mode:row.group.operatingMode,version:row.office.policyVersion,
    ...effective(row.group.operatingMode,row.office)}
}
type Group = Awaited<ReturnType<typeof loadGroup>>
async function access(tx: Tx, group: Group, memberId: string) {
  const [chair] = await tx.select().from(chairs).where(and(eq(chairs.communityId,group.id),eq(chairs.memberId,memberId))).for('share')
  const [relation] = await tx.select().from(cm).where(membership(group.id,memberId)).for('share')
  const registered = !!relation?.isRegistered, joined = registered || !!relation?.joinConfirmedAt
  const [grant] = await tx.select().from(delegates).where(delegated(group.id,memberId)).for('share')
  const canInvite = mayInvite(group.invite, !!chair || !!grant?.permissions.length, joined, registered)
  return { registered, joined, chair:!!chair, canInvite, canLeave:joined && !registered && !chair && !grant && !relation?.isAdmin }
}
async function resolve(tx:Tx,group:Group,memberId:string,scene?:string) {
  const rights = await access(tx,group,memberId)
  let inviterId: string | null = null
  if (scene) {
    const [source] = await tx.select().from(invitations).where(and(eq(invitations.scene,scene),eq(invitations.communityId,group.id))).for('share')
    if (!source || !(await access(tx,group,source.inviterId)).canInvite) return invalid()
    if (source.inviterId !== memberId) inviterId = source.inviterId
  }
  if (group.mode === 'private' && group.join === 'invitation' && !scene && !rights.joined && !rights.chair) return invalid()
  const [row] = await tx.select().from(requests).where(and(eq(requests.communityId,group.id),eq(requests.memberId,memberId)))
    .orderBy(desc(requests.createdAt),desc(requests.id)).limit(1)
  const view:AdmissionDto = { id:group.id,name:group.name,join:group.join,version:group.version,...rights,
    invitation:!!scene,state:row?.state ?? 'none' }
  return {view,inviterId}
}
async function admit(tx:Tx,id:string,memberId:string,inviterId:string|null) {
  const [relation] = await tx.select().from(cm).where(membership(id,memberId)).for('update')
  if (relation?.joinConfirmedAt || relation?.isRegistered) return
  const now = new Date()
  if (relation) await tx.update(cm).set({joinConfirmedAt:now}).where(membership(id,memberId))
  else await tx.insert(cm).values({ ...await allocateCommunityNumber(tx,id,now),memberId,joinConfirmedAt:now })
  const [prior] = await tx.select().from(joinSources).where(and(eq(joinSources.communityId,id),eq(joinSources.memberId,memberId))).for('update')
  if (!prior) await tx.insert(joinSources).values({communityId:id,memberId,inviterId,firstJoinedAt:now})
  await record(tx,{memberId},'group.join',{first:!prior},id)
}

@Injectable()
export class AdmissionService {
  constructor(private readonly database:FlowDatabase,private readonly account:OfficeAccount,private readonly wechat:WechatAdapter) {}
  async discover(page:DiscoveryQuery):Promise<DiscoveryDto> {
    const term = page.q?.trim()
    const rows = await this.database.db.select({id:communities.id,name:communities.name,joinChoice:offices.joinChoice,inviteChoice:offices.inviteChoice})
      .from(communities).innerJoin(offices,eq(offices.communityId,communities.id))
      .where(and(available(communities.id),eq(communities.operatingMode,'open'),term ? sql`locate(${term}, ${communities.name}) > 0`:undefined))
      .orderBy(communities.name,communities.id).limit(page.limit+1).offset(page.offset)
    return {hasMore:rows.length>page.limit,items:rows.slice(0,page.limit).map(row=>({id:row.id,name:row.name,join:effective('open',row).join}))}
  }
  async enter(ref:string,input?:ConfirmAdmission,header?:string):Promise<AdmissionDto> {
    const memberId = await this.account.actor(header)
    const scene = /^i[a-f0-9]{24}$/.test(ref) ? ref : undefined
    const [invitation] = scene ? await this.database.db.select().from(invitations).where(eq(invitations.scene,scene)) : []
    return this.database.db.transaction(async tx=>{
      const group = await loadGroup(tx,invitation?.communityId ?? ref,!!input)
      const {view,inviterId} = await resolve(tx,group,memberId,scene)
      if (!input || view.joined || view.state === 'pending') return view
      if (input.version !== group.version) return changed()
      if (group.join === 'invitation' && !scene) fail('INVITATION_REQUIRED','请通过有效的社群邀请确认加入',403)
      if (group.join === 'review') {
        const id = randomUUID()
        await tx.insert(requests).values({id,communityId:group.id,memberId,inviterId,state:'pending',createdAt:new Date()})
        await record(tx,{memberId},'group.apply',{id},group.id)
        return {...view,state:'pending'}
      }
      await admit(tx,group.id,memberId,inviterId)
      return {...view,...await access(tx,group,memberId)}
    })
  }
  async invite(id:string,image:boolean,header?:string):Promise<InvitationDto> {
    const actor = await this.account.actor(header)
    const scene = await this.database.db.transaction(async tx=>{
      const group = await loadGroup(tx,id,true)
      if (!(await access(tx,group,actor)).canInvite) fail('INVITE_DENIED','当前没有本社群邀请权限',403)
      const [prior] = await tx.select().from(invitations).where(and(eq(invitations.communityId,id),eq(invitations.inviterId,actor)))
      if (prior) return prior.scene
      const code = 'i'+randomBytes(12).toString('hex')
      await tx.insert(invitations).values({scene:code,communityId:id,inviterId:actor,createdAt:new Date()})
      return code
    })
    if (!image) return {scene}
    const code = await this.wechat.communityCode(scene)
    return { scene,image:'data:'+code.mimeType+';base64,'+code.base64 }
  }
  async leave(id:string,input:ConfirmAdmission,header?:string) {
    const memberId = await this.account.actor(header)
    return this.database.db.transaction(async tx=>{
      const group = await loadGroup(tx,id,true)
      const rights = await access(tx,group,memberId)
      if (!rights.joined) return {ok:true}
      if (input.version !== group.version) return changed()
      if (!rights.canLeave) fail('GROUP_LEAVE_BLOCKED','请先处理管理职务或在册资格',409)
      const [pending] = await tx.select({id:applications.id}).from(applications).where(and(eq(applications.communityId,id),
        eq(applications.memberId,memberId),eq(applications.current,true),eq(applications.status,'pending_review'))).for('share')
      if (pending) fail('MEMBERSHIP_PENDING','请先处理待审的在册申请',409)
      await tx.update(cm).set({joinConfirmedAt:null,canViewRoster:false}).where(membership(id,memberId))
      await record(tx,{memberId},'group.leave',{},id)
      return {ok:true}
    })
  }
  async mine(page:PageQuery,header?:string):Promise<MyRequestsDto> {
    const memberId = await this.account.actor(header)
    const rows = await this.database.db.select({id:requests.id,communityId:requests.communityId,name:communities.name,
      state:requests.state,createdAt:requests.createdAt}).from(requests).innerJoin(communities,eq(communities.id,requests.communityId))
      .where(and(available(requests.communityId),eq(requests.memberId,memberId))).orderBy(desc(requests.createdAt),desc(requests.id)).limit(page.limit+1).offset(page.offset)
    return {hasMore:rows.length>page.limit,items:rows.slice(0,page.limit).map(row=>({...row,createdAt:row.createdAt.toISOString()}))}
  }
  async queue(id:string,page:JoinQueueQuery,header?:string):Promise<JoinQueueDto> {
    const actor = await this.account.actor(header)
    return this.database.db.transaction(async tx=>{
      await authority(tx,id,actor,'members.join')
      const pending = and(eq(requests.communityId,id),eq(requests.state,'pending'))
      const [counts] = page.target ? [] : await tx.select({total:count()}).from(requests).where(pending)
      const rows = await tx.select({id:requests.id,name:members.displayName,number:members.memberNumber,createdAt:requests.createdAt,
        applicant:requests.memberId,source:requests.inviterId}).from(requests).innerJoin(members,eq(members.id,requests.memberId))
        .where(and(pending,page.target ? eq(requests.id,page.target) : undefined))
        .orderBy(...(page.order==='newest'?[desc(requests.createdAt),desc(requests.id)]:[requests.createdAt,requests.id]))
        .limit(page.limit+1).offset(page.offset)
      return {...counts,hasMore:rows.length>page.limit,items:rows.slice(0,page.limit).map(({source,applicant,...row})=>({...row,name:row.name || '会员',
        ...applicant===actor?{ownApplication:true}:{},
        createdAt:row.createdAt.toISOString(),invited:!!source}))}
    })
  }
  async decide(id:string,input:JoinDecision,header?:string) {
    const memberId = await this.account.actor(header)
    return this.database.db.transaction(async tx=>{
      await lockOffice(tx,id)
      await authority(tx,id,memberId,'members.join')
      const [row] = await tx.select().from(requests).where(and(eq(requests.id,input.id),eq(requests.communityId,id))).for('update')
      if (!row || row.state !== 'pending') return changed()
      if (row.memberId === memberId) fail('SELF_REVIEW_DENIED','不能审核本人申请，请其他会长管理员处理',403)
      if (input.approve) await admit(tx,id,row.memberId,row.inviterId)
      await tx.update(requests).set({state:input.approve?'approved':'rejected',reviewerId:memberId,decidedAt:new Date()}).where(eq(requests.id,row.id))
      await record(tx,{memberId},'group.review',{id:row.id,approve:input.approve},id)
      return {ok:true}
    })
  }
}
