import { displayTime } from './board-period.js'
import { officeIdentityLines } from './title-display.js'
import { and, count, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { activities as a, registrationQuestions as questions } from '../database/schema/activities.js'
import { registrations as reg, registrationAnswers as answers } from '../database/schema/registrations.js'
import { circlePosts as posts } from '../database/schema/circle.js'
import { activityComments, activityReviews } from '../database/schema/feedback.js'
import { members as m } from '../database/schema/members.js'
import { communityMembers as cm, communityMembershipApplications as apps, communityMembershipFees as fees } from '../database/schema/communities.js'
import { joinSources as sources } from '../database/schema/community-admission.js'
import { titleRules, titles } from '../database/schema/titles.js'
import { confirmedCommunityMember, currentCommunityMember } from '../flow/community-scope.js'
import { readPaymentQr } from '../flow/community-payment-qr.js'
import { stale } from '../flow/office-membership.js'
import type { Tx } from './common.js'
import type { WorkInput, WorkPage, WorkRow } from './work-dto.js'

const currency = (amount:number)=>(amount/100).toFixed(2)
export const dataImage = (file:{type:string;bytes:Buffer})=>'data:'+file.type+';base64,'+file.bytes.toString('base64')
function item(id:string,cells:unknown[],action?:WorkRow['action']):WorkRow {
  return {id,cells:cells.map(v=>v instanceof Date?displayTime(v.getTime()):String(v??'—')),action}
}

async function roster(tx:Tx,id:string,input:WorkInput,rights:string[],viewer:string):Promise<WorkPage> {
  const activityId = input.activity
  if (!activityId) return stale()
  const [activity] = await tx.select({title:a.title,state:a.lifecycle}).from(a).where(and(eq(a.communityId,id),eq(a.id,activityId),ne(a.lifecycle,'draft')))
  if (!activity) return stale()
  const contact = rights.includes('activity.contact'), custom = rights.includes('activity.answers')
  const rows = await tx.select({id:reg.id,memberId:m.id,name:m.displayName,number:m.memberNumber,status:reg.status,attended:reg.attended,registered:reg.currentRegisteredAt,attendedAt:reg.attendedAt,
    ...(contact?{phone:reg.contactPhone}:{})}).from(reg).innerJoin(m,eq(m.id,reg.memberId))
    .where(and(eq(reg.activityId,activityId),input.status==='all'?undefined:eq(reg.status,input.status??'active'))).orderBy(reg.currentRegisteredAt,reg.id)
    .limit(input.limit+1).offset(input.offset)
  const fields = custom ? await tx.select({id:questions.id,prompt:questions.prompt}).from(questions)
    .where(eq(questions.activityId,activityId)).orderBy(questions.sortOrder,questions.id) : []
  const values = fields.length && rows.length ? await tx.select().from(answers).where(and(
    inArray(answers.registrationId,rows.map(r=>r.id)),inArray(answers.questionId,fields.map(q=>q.id)))) : []
  const byField = new Map(values.map(v=>[v.registrationId+v.questionId,v.answer]))
  const lines=input.download?[]:(await officeIdentityLines(tx,viewer,rows.map(r=>r.memberId),id)).items
  const labels=new Map(lines.map(row=>[row.group+'/'+row.memberId,row.names.map(name=>row.label+'·'+name)]))
  const showTitle=!input.download && (!!input.status || labels.size>0)
  return {columns:['用户编号','名称','到场',...showTitle?['主要身份']:[],...contact?['报名电话']:[],...fields.map(q=>q.prompt),...input.status?['报名状态','报名时间','到场时间']:[]],
    note:activity.title,hasMore:rows.length>input.limit,items:rows.slice(0,input.limit).map(r=>item(r.id,
      [r.number,r.name,activity.state!=='cancelled' && r.status==='active' && r.attended && r.attendedAt && r.attendedAt>=r.registered?'已到场':'未到场',...showTitle?[labels.get(id+'/'+r.memberId)?.[0]]:[],...contact?[r.phone]:[],...fields.map(q=>byField.get(r.id+q.id)??''),...input.status?[activity.state==='cancelled'?'活动已取消':r.status==='active'?'有效报名':'已取消',
        displayTime(r.registered.getTime()),activity.state!=='cancelled' && r.status==='active' && r.attended && r.attendedAt && r.attendedAt>=r.registered?displayTime(r.attendedAt.getTime()):'']:[]]))}
}

// Only events that can be attributed to this community. No platform-wide activity or invitation data.
async function engagement(tx:Tx,id:string,input:WorkInput):Promise<WorkPage> {
  const events = tx.select({person:reg.memberId,at:reg.currentRegisteredAt}).from(reg).innerJoin(a,eq(a.id,reg.activityId))
    .where(and(eq(a.communityId,id),ne(a.lifecycle,'draft'),eq(reg.status,'active')))
    .unionAll(tx.select({person:posts.authorId,at:posts.createdAt}).from(posts).where(eq(posts.communityId,id))).as('events')
  const where = and(eq(cm.communityId,id),confirmedCommunityMember)
  const note = '仅统计当前成员在本社群的有效报名和发帖记录'
  if (input.section==='members.active') {
    const [row] = await tx.select({total:sql<number>`COUNT(DISTINCT ${cm.memberId})`}).from(cm)
      .innerJoin(events,eq(events.person,cm.memberId)).where(where)
    return {note,columns:['有记录的成员数'],items:[item(id,[row!.total])],hasMore:false}
  }
  const rows = await tx.select({id:m.id,name:m.displayName,number:cm.userNumber,total:count(),last:sql<string>`date_format(MAX(${events.at}) + interval 8 hour,'%Y-%m-%d %H:%i:%s')`})
    .from(cm).innerJoin(m,eq(cm.memberId,m.id)).innerJoin(events,eq(events.person,cm.memberId)).where(where)
    .groupBy(m.id,cm.userNumber,m.displayName).orderBy(desc(count()),m.id).limit(input.limit+1).offset(input.offset)
  return {note,columns:['会员编号','名称','行为次数','最近活跃时间'],hasMore:rows.length>input.limit,
    items:rows.slice(0,input.limit).map(r=>item(r.id,[r.number,r.name,r.total,r.last]))}
}

async function includePending(tx:Tx,id:string,row:WorkRow,registered:boolean,rights:string[]) {
  const mayChange=registered ? rights.includes('members.revoke') : rights.includes('members.register') || rights.includes('members.remove')
  if (!mayChange && !rights.includes('members.free') && !rights.includes('fees.review')) return
  const [request]=await tx.select({id:apps.id,mode:apps.mode}).from(apps).where(and(
    eq(apps.communityId,id),eq(apps.memberId,row.id),eq(apps.current,true),eq(apps.status,'pending_review'))).limit(1)
  if (mayChange) row.pending=!!request
  if (!request) return
  const section=request.mode==='free'?'members.free':'fees.review'
  if (rights.includes(section)) {
    row.pending=true
    row.pendingId=request.id
    row.pendingSection=section
  }
}

export async function workData(tx:Tx,id:string,input:WorkInput,rights:string[],viewer:string,seatFull?:boolean):Promise<WorkPage> {
  const {section:s,offset,limit} = input
  const page = (columns:string[],rows:WorkRow[],note?:string)=>({columns,items:rows.slice(0,limit),hasMore:rows.length>limit,note})
  const activity = and(eq(a.communityId,id),ne(a.lifecycle,'draft'))
  // WorkService already verified the read grant and the service period. Retention keeps historical rows.
  const membership = and(eq(cm.communityId,id),confirmedCommunityMember)
  switch (s) {
    case 'members.stats': {
      const [row]=await tx.select({total:count(),registered:sql<number>`COALESCE(SUM(${cm.isRegistered}),0)`}).from(cm).where(membership)
      return page(['当前成员','正式在册'],[item(id,[row!.total,row!.registered])])
    }
    case 'members.active': case 'members.actions': return engagement(tx,id,input)
    case 'members.rank': {
      const rows=await tx.select({id:m.id,name:m.displayName,total:count()}).from(sources)
        .innerJoin(m,eq(m.id,sources.inviterId)).where(eq(sources.communityId,id)).groupBy(m.id,m.displayName)
        .orderBy(desc(count()),m.id).limit(limit+1).offset(offset)
      return page(['邀请人','首次邀请加入人数'],rows.map(r=>item(r.id,[r.name,r.total])),'仅计本社群首次确认加入')
    }
    case 'members.links': {
      const inviter=alias(m,'inviter')
      const rows=await tx.select({id:m.id,name:m.displayName,source:inviter.displayName,at:sources.firstJoinedAt}).from(sources)
        .innerJoin(m,eq(m.id,sources.memberId)).innerJoin(inviter,eq(inviter.id,sources.inviterId))
        .where(eq(sources.communityId,id)).orderBy(desc(sources.firstJoinedAt),m.id).limit(limit+1).offset(offset)
      return page(['邀请人','加入人','首次加入'],rows.map(r=>item(r.id,[r.source,r.name,r.at])))
    }
    case 'members.list': case 'members.profile': case 'members.register': case 'members.revoke': case 'members.remove': {
      const action = s==='members.register'?'register':s==='members.remove'?'remove':s==='members.revoke'?'revoke':undefined
      const contact = !action && rights.includes('members.contact')
      const profile = s==='members.profile'
      // Keep the three counts stable across qualification tabs. Search only community-visible fields.
      const term = input.search?.trim()
      const match = and(action ? and(eq(cm.communityId,id),currentCommunityMember) : membership, term
        ? sql`(LOCATE(${term}, ${cm.userNumber}) > 0 OR LOCATE(${term}, ${m.displayName}) > 0)`
        : undefined)
      const permitted = action?eq(cm.isRegistered,action==='revoke'):undefined
      const [counts] = !input.target && !input.download
        ? await tx.select({total:count(),registered:sql`COALESCE(SUM(${cm.isRegistered}),0)`.mapWith(Number)})
          .from(cm).innerJoin(m,eq(m.id,cm.memberId)).where(and(match,permitted))
        : []
      const rows = await tx.select({id:m.id,name:m.displayName,number:cm.userNumber,registered:cm.isRegistered,
        ...(profile?{account:m.memberNumber,industry:m.industry}:{}),...(contact?{phone:m.boundPhone}:{})})
        .from(cm).innerJoin(m,eq(m.id,cm.memberId)).where(and(match,
          input.target?eq(cm.memberId,input.target):undefined,
          permitted,
          input.qualification?eq(cm.isRegistered,input.qualification==='registered'):undefined))
        .orderBy(cm.sequenceNo).limit(limit+1).offset(offset)
      const showTitles = !action && !input.download
      const lines = showTitles ? (await officeIdentityLines(tx,viewer,rows.map(r=>r.id),id)).items : []
      const labels = new Map(lines.map(line=>[line.memberId,line]))
      const columns = ['会员编号','名称','资格',...labels.size?['身份（主要在前）']:[],...profile?['用户编号','行业']:[],...contact?['绑定电话']:[]]
      const results = rows.map(r=>{
        const line = labels.get(r.id)
        const full = line?.names.map(name=>line.label+'·'+name)
        const row = item(r.id,[r.number,r.name,r.registered?'正式在册':'普通成员',...labels.size?[full?.join('、')]:[],
          ...profile?[r.account,r.industry]:[],...contact?[r.phone]:[]],action)
        if (showTitles) {
          row.titles = full ?? []
          row.titleNames = line?.names ?? []
        }
        return row
      })
      if (input.target && !input.download && results[0]) await includePending(tx,id,results[0],rows[0]!.registered,rights)
      return {...page(columns,results),...counts}
    }
    case 'members.free': case 'fees.review': case 'fees.follow': case 'fees.ledger': {
      const free = s==='members.free', review = free || s==='fees.review', follow = s==='fees.follow'
      const scope = and(eq(apps.communityId,id),eq(apps.mode,free?'free':'paid'),review || follow ? eq(apps.current,true):undefined,
        review?eq(apps.status,'pending_review'):undefined)
      const [counts] = review && !input.target ? await tx.select({total:count()}).from(apps).where(scope) : []
      const query = tx.select({id:apps.id,name:m.displayName,number:m.memberNumber,status:apps.status,at:apps.createdAt,
        ...review?{registered:cm.isRegistered,applicant:apps.memberId}:{},...follow?{}:{amount:apps.amountCents}}).from(apps).innerJoin(m,eq(m.id,apps.memberId))
      // A legacy roster manager may already have enrolled the applicant while the request was pending.
      const rows = await (review?query.leftJoin(cm,and(eq(cm.communityId,apps.communityId),eq(cm.memberId,apps.memberId))):query)
        .where(and(scope,review && input.target?eq(apps.id,input.target):undefined))
        .orderBy(desc(apps.createdAt),apps.id).limit(limit+1).offset(offset)
      const result = page(['用户编号','名称','申请时间','状态',...follow?[]:['申请金额（元）']],rows.map(r=>{
        const row=item(r.id,[r.number,r.name,r.at,r.status==='approved'?'已核准':r.status==='rejected'?'未通过':free?'待审核':'待核对',
          ...follow?[]:[currency(r.amount!)]],review?free?'free':'paid':undefined)
        if (review && r.registered) row.alreadyRegistered=true
        if (review && r.applicant===viewer) row.ownApplication=true
        return row
      }),
        follow?'仅含已有收费申请。到期及续费暂无记录来源':s==='fees.ledger'?'申请金额不代表实际到账':'')
      if (!review || !rows.length) return {...result,...counts}
      const [rule]=await tx.select({automatic:titleRules.automatic,name:titles.name}).from(titleRules)
        .leftJoin(titles,and(eq(titles.communityId,titleRules.communityId),eq(titles.id,titleRules.defaultId),eq(titles.active,true)))
        .where(eq(titleRules.communityId,id))
      const defaultTitle=rule?.automatic===false?'':rule?.name??undefined
      return {...result,...counts,seatFull,defaultTitle}
    }
    case 'fees.settings': {
      const [fee] = await tx.select().from(fees).where(eq(fees.communityId,id))
      const file=fee?.mode==='paid' ? await readPaymentQr(fee.paymentQrFile):null
      return {...page(['方式','金额（元）','收款说明'],fee?[item(fee.updatedAt.toISOString(),[fee.mode==='paid'?'收费':'免费',currency(fee.amountCents??0),fee.offlineInstructions||''])]:[]),
        qr:file?dataImage(file):undefined}
    }
    case 'activity.stats': case 'circle.stats': {
      const [r]=s==='activity.stats' ? await tx.select({total:count()}).from(a).where(activity)
        : await tx.select({total:count()}).from(posts).where(eq(posts.communityId,id))
      return page([s==='activity.stats'?'非草稿场次':'帖子数'],[item(id,[r!.total])],'含已下架记录')
    }
    case 'activity.list': case 'activity.moderate': case 'activity.roster': {
      const details = s==='activity.list'
      const rows = await tx.select({id:a.id,title:a.title,at:a.startsAt,state:a.moderation,
        ...details?{location:a.location,description:a.description,ends:a.endsAt}:{}}).from(a).where(and(activity,
          input.activity?eq(a.id,input.activity):undefined,
          input.upcoming?sql`${a.lifecycle}='published' and ${a.startsAt}>=utc_timestamp(3) and ${a.startsAt}<utc_timestamp(3)+interval 24 hour`:undefined))
        .orderBy(desc(a.startsAt),a.id).limit(limit+1).offset(offset)
      return page(['活动','开始时间','展示状态',...details?['结束时间','地点','介绍']:[]],rows.map(r=>item(r.id,
        [r.title,r.at,r.state==='removed'?'已下架':'正常',...details?[r.ends,r.location,r.description]:[]],
        s==='activity.roster'?'open':details?undefined:r.state==='removed'?'restore':'unpublish')))
    }
    case 'registrations': return roster(tx,id,input,rights,viewer)
    case 'activity.feedback': case 'reviews': {
      const f=s==='reviews'?activityReviews:activityComments
      const rows=await tx.select({id:f.id,title:a.title,content:f.content}).from(f).innerJoin(a,eq(a.id,f.activityId))
        .where(and(activity,isNull(f.deletedAt),isNull(f.hiddenAt))).orderBy(desc(f.createdAt),f.id).limit(limit+1).offset(offset)
      return page(['活动','内容'],rows.map(r=>item(r.id,[r.title,r.content],s==='reviews'?'hideReview':'hideComment')))
    }
    case 'circle.list': case 'circle.moderate': case 'circle.review': {
      const rows=await tx.select({id:posts.id,title:posts.title,body:posts.body,state:posts.moderation}).from(posts)
        .where(and(eq(posts.communityId,id),s==='circle.review'?eq(posts.moderation,'normal'):undefined))
        .orderBy(desc(posts.createdAt),posts.id).limit(limit+1).offset(offset)
      return page(['标题','内容','状态'],rows.map(r=>item(r.id,[r.title,r.body,r.state==='removed'?'已下架':'正常'],
        s==='circle.moderate'?r.state==='removed'?'restorePost':'removePost':undefined)),
        s==='circle.review'?'核查现有内容，违规处置需单独授权':'')
    }
  }
}
