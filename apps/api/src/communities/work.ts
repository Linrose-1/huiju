import { Injectable } from '@nestjs/common'
import { and, eq, ne, sql } from 'drizzle-orm'
import { chairs, communityEvents, delegates } from '../database/schema/community-office.js'
import { communityMembershipApplications as apps } from '../database/schema/communities.js'
import { members } from '../database/schema/members.js'
import { activities } from '../database/schema/activities.js'
import { activityComments, activityReviews } from '../database/schema/feedback.js'
import { circlePosts } from '../database/schema/circle.js'
import { CircleService } from '../circle/service.js'
import { FeedbackService } from '../flow/feedback.js'
import { ActivityModerationService } from '../flow/activity-moderation.js'
import { PaidMembershipService } from '../flow/paid-membership.js'
import { changeMembership, setOfficeFees, stale } from '../flow/office-membership.js'
import { fail, FlowDatabase } from '../flow/common.js'
import { record, type Tx } from './common.js'
import { lockOffice } from './handover.js'
import { workbook } from './board-file.js'
import { fieldIndexes } from './board-details.js'
import { deskToken,OfficeAccount } from './account.js'
import { authority, denied, delegated } from './rights.js'
import { dataImage, workData } from './work-data.js'
import type { OfficeFeeInput, ProofInput, WorkInput, WorkAction } from './work-dto.js'

const operationRights:Record<WorkAction['action'],string> = {
  register:'members.register',revoke:'members.revoke',remove:'members.remove',free:'members.free',paid:'fees.review',
  rejectFree:'members.free',rejectPaid:'fees.review',
  unpublish:'activity.moderate',restore:'activity.moderate',hideComment:'activity.feedback',hideReview:'activity.feedback',
  removePost:'circle.moderate',restorePost:'circle.moderate',
}
const downloadRights:Partial<Record<WorkInput['section'],string>> = {
  'members.list':'members.export','members.actions':'members.export',registrations:'activity.export','fees.ledger':'fees.export',
}

@Injectable()
export class WorkService {
  constructor(private readonly database:FlowDatabase,private readonly accounts:OfficeAccount,private readonly membership:PaidMembershipService,
    private readonly circle:CircleService,private readonly activity:ActivityModerationService,private readonly feedback:FeedbackService) {}
  private async run<T>(id:string,header:string|undefined,need:string,write:boolean,
    fn:(tx:Tx,actor:string,rights:string[],seatFull?:boolean)=>Promise<T>) {
    const actor=await this.accounts.actor(header)
    return this.database.db.transaction(async tx=>{
      if (write) await lockOffice(tx,id)
      const grant=await authority(tx,id,actor,need)
      return fn(tx,actor,grant.permissions,grant.seatFull)
    })
  }
  page(id:string,input:WorkInput,header?:string) {
    const {section,download}=input
    const need=section==='registrations'?'activity.roster':section==='reviews'?'activity.feedback':section
    return this.run(id,header,need,false,async (tx,memberId,rights,seatFull)=>{
      if (input.format && (!download || !deskToken(header))) return denied()
      if (download) {
        const extra=downloadRights[section]
        if (!extra || !rights.includes(extra)) return denied()
        await record(tx,{memberId},'data.export',{section,offset:input.offset,activity:input.activity},id)
      }
      if(!input.format) return workData(tx,id,input,rights,memberId,seatFull)
      const page=await workData(tx,id,{...input,offset:0,limit:10000},rights,memberId)
      if(page.hasMore) return fail('BOARD_EXPORT_SIZE','超过一万条，请缩小导出范围')
      if(input.expected && JSON.stringify(page.columns)!==JSON.stringify(input.expected)) return stale()
      const indexes=fieldIndexes(input.fields,page.columns)
      page.columns=indexes.map(i=>page.columns[i]!)
      for(const row of page.items) row.cells=indexes.map(i=>row.cells[i]!)
      if(input.format==='excel') {
        page.file=await workbook(page.columns,page.items.map(row=>row.cells))
        page.items=[]
      }
      return page
    })
  }
  proof(id:string,input:ProofInput,header?:string) {
    return this.run(id,header,'fees.review',false,async (tx,memberId)=>{
      const image=await this.membership.proof(tx,id,input.target)
      await record(tx,{memberId},'proof.view',{target:input.target},id)
      return {image:dataImage(image)}
    })
  }
  fee(id:string,input:OfficeFeeInput,header?:string) {
    return this.run(id,header,'fees.settings',true,async (tx,memberId)=>{
      const detail=await setOfficeFees(tx,id,memberId,input)
      await record(tx,{memberId},'fees.settings',detail,id)
      return {ok:true}
    })
  }
  act(id:string,input:WorkAction,header?:string) {
    const {action,target}=input
    const reason=input.reason?.trim() ?? ''
    return this.run(id,header,operationRights[action],true,async (tx,memberId)=>{
      if (action==='register' || action==='revoke' || action==='remove') {
        if (memberId===target) return denied()
        if (action==='remove') {
          const [chair]=await tx.select().from(chairs).where(and(eq(chairs.communityId,id),eq(chairs.memberId,target)))
          const [grant]=await tx.select().from(delegates).where(delegated(id,target))
          if (chair || grant) fail('OFFICE_APPOINTED','请先解除管理员任命',409)
        }
        await changeMembership(tx,id,target,memberId,action)
      } else if (action==='rejectFree' || action==='rejectPaid') {
        await this.membership.reject(tx,id,target,action==='rejectFree'?'free':'paid',memberId,reason)
      } else if (action==='paid' || action==='free') {
        const [row]=await tx.select({applicant:apps.memberId}).from(apps).where(and(eq(apps.communityId,id),eq(apps.id,target),
          eq(apps.current,true),eq(apps.status,'pending_review'),eq(apps.mode,action))).for('update')
        if (!row) return stale()
        if (row.applicant===memberId) return denied()
        if (action==='paid') {
          // Proof is immutable per application. A different reviewer or an earlier application cannot satisfy this check.
          const [seen]=await tx.select({id:communityEvents.id}).from(communityEvents).where(and(
            eq(communityEvents.communityId,id),eq(communityEvents.memberId,memberId),eq(communityEvents.action,'proof.view'),
            sql`JSON_UNQUOTE(JSON_EXTRACT(${communityEvents.details}, '$.target')) = ${target}`)).limit(1)
          if (!seen) return fail('PAYMENT_PROOF_REQUIRED','请先查看该申请的缴费凭证，核实到账后再通过',409)
          await this.membership.proof(tx,id,target)
        }
        await this.membership.approve(tx,id,target,{memberId})
      } else if (action==='unpublish' || action==='restore') {
        const [row]=await tx.select({state:activities.moderation}).from(activities).where(and(eq(activities.id,target),
          eq(activities.communityId,id),ne(activities.lifecycle,'draft'))).for('update')
        if (!row || (row.state==='removed')!==(action==='restore')) return stale()
        await this.activity.change(tx,target,action==='restore'?'restore':'remove',reason,{memberId})
      } else if (action==='hideComment' || action==='hideReview') {
        const f=action==='hideComment'?activityComments:activityReviews
        const [row]=await tx.select({id:f.id}).from(f).innerJoin(activities,eq(f.activityId,activities.id))
          .where(and(eq(f.id,target),eq(activities.communityId,id))).for('update')
        if (!row) return stale()
        const [actor]=await tx.select({name:members.displayName}).from(members).where(eq(members.id,memberId))
        await this.feedback.hideForModeration(tx,action==='hideComment'?'comment':'review',target,reason,{memberId,displayName:actor!.name!})
      } else {
        const [row]=await tx.select({state:circlePosts.moderation}).from(circlePosts)
          .where(and(eq(circlePosts.id,target),eq(circlePosts.communityId,id))).for('update')
        if (!row || (row.state==='removed')!==(action==='restorePost')) return stale()
        await this.circle.moderate(tx,target,action==='restorePost'?'restore':'remove',reason,{memberId})
      }
      await record(tx,{memberId},'office.'+action,{target,reason},id)
      return {ok:true}
    })
  }
}
