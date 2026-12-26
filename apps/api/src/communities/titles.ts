import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { and,count,desc,eq,inArray,ne,sql } from 'drizzle-orm'
import { assignments as a, titleRules as rules, titles as t } from '../database/schema/titles.js'
import { communityMembers as cm } from '../database/schema/communities.js'
import { members as m } from '../database/schema/members.js'
import { communityEvents as e } from '../database/schema/community-office.js'
import { fail,FlowDatabase } from '../flow/common.js'
import type { PageQuery } from '../flow/pagination.js'
import { deskToken,OfficeAccount,requireChair } from './account.js'
import { lockOffice } from './handover.js'
import { authority,denied } from './rights.js'
import { record,type Tx } from './common.js'
import { changed,definitions,writeAssignment } from './title-state.js'
import type { Appointment,TitleEdit,TitleHistoryPage,TitleMembersPage,TitleMembersQuery,TitlePage,TitleSettings } from './titles-dto.js'

type Rule=typeof rules.$inferSelect
const actions:Record<string,string>={'title.enroll':'入会','title.revoke':'撤销在册','title.assign':'调整身份'}
function describe(value:unknown) {
  return Array.isArray(value) && value.length ? value.map(x=>x.name).join('、') : '无'
}
@Injectable()
export class TitlesService {
  constructor(private readonly db:FlowDatabase,private readonly accounts:OfficeAccount) {}
  private async run<T>(id:string,header:string|undefined,deskOnly:boolean,version:number|undefined,
    fn:(tx:Tx,actor:string,rule:Rule,manager:boolean)=>Promise<T>) {
    const actor=await this.accounts.actor(header)
    const desktop=!!deskToken(header)
    if (deskOnly && !desktop) return denied()
    return this.db.db.transaction(async tx=>{
      if (version!==undefined) await lockOffice(tx,id)
      const grant=await authority(tx,id,actor,'members.title')
      if (deskOnly) await requireChair(tx,id,actor)
      const [rule]=await tx.select().from(rules).where(eq(rules.communityId,id)).for('share')
      if (!rule || (version!==undefined && rule.version!==version)) return changed()
      return fn(tx,actor,rule,desktop && grant.role==='chair')
    })
  }

  catalog(id:string,page:PageQuery,header?:string):Promise<TitlePage> {
    return this.run(id,header,false,undefined,async (tx,_actor,rule,manager)=>{
      const visible=and(eq(t.communityId,id),manager?undefined:eq(t.active,true))
      const [counts]=await tx.select({total:count()}).from(t).where(visible)
      const inUse=sql`EXISTS(SELECT 1 FROM ${a} WHERE ${a.communityId}=${id} AND JSON_CONTAINS(${a.ids},JSON_QUOTE(${t.id})))`
        .mapWith(v=>Number(v)===1)
      const items=await tx.select({id:t.id,name:t.name,sort:t.sort,active:t.active,...manager?{inUse}:{}}).from(t)
        .where(visible)
        .orderBy(t.sort,t.name,t.id).limit(page.limit+1).offset(page.offset)
      const result={...counts,items:items.slice(0,page.limit),hasMore:items.length>page.limit}
      if (!manager) return {...result,settings:{version:rule.version}}
      const {version,automatic,shortName,scope,circle,defaultId}=rule
      const names=await definitions(tx,id,defaultId?[defaultId]:[])
      return {...result,
        settings:{version,automatic,shortName,scope,circle,defaultId:defaultId??''},defaultName:names.get(defaultId??'')??''}
    })
  }
  settings(id:string,input:TitleSettings,header?:string) {
    return this.run(id,header,true,input.version,async (tx,memberId,rule)=>{
      const {defaultId,shortName,automatic,scope,circle}=input
      if (automatic && !defaultId) fail('TITLE_DEFAULT_REQUIRED','请选择默认职务')
      if (defaultId && !(await definitions(tx,id,[defaultId])).has(defaultId)) return changed()
      const next={shortName:shortName.trim(),automatic,scope,circle,defaultId:defaultId||null,version:rule.version+1}
      await tx.update(rules).set(next).where(eq(rules.communityId,id))
      await record(tx,{memberId},'title.settings',{before:rule,after:next},id)
      return {ok:true}
    })
  }
  edit(id:string,input:TitleEdit,header?:string) {
    return this.run(id,header,true,input.version,async (tx,memberId,rule)=>{
      const name=input.name.trim(),key=input.id || randomUUID()
      const [duplicate]=await tx.select({id:t.id}).from(t).where(and(eq(t.communityId,id),eq(t.name,name),ne(t.id,key)))
      if (duplicate) fail('TITLE_DUPLICATE','本社群已有同名职务，请修改名称或启用原职务',409)
      const condition=and(eq(t.communityId,id),eq(t.id,key))
      const [before]=await tx.select().from(t).where(condition).for('update')
      if (input.id && !before) return changed()
      if (!input.active) {
        if (!before) return changed()
        if (key===rule.defaultId) fail('TITLE_DEFAULT_IN_USE','请先更换或清除默认职务',409)
        const [used]=await tx.select({id:a.memberId}).from(a).where(and(eq(a.communityId,id),
          sql`JSON_CONTAINS(${a.ids},JSON_QUOTE(${key}))`)).limit(1).for('share')
        if (used) fail('TITLE_IN_USE','仍有会员使用该职务，请先调整这些会员的身份',409)
      }
      const next={name,sort:input.sort,active:input.active}
      if (before) await tx.update(t).set(next).where(condition)
      else await tx.insert(t).values({id:key,communityId:id,...next})
      await tx.update(rules).set({version:rule.version+1}).where(eq(rules.communityId,id))
      await record(tx,{memberId},'title.edit',{key,before,after:next},id)
      return {ok:true}
    })
  }
  roster(id:string,page:TitleMembersQuery,header?:string):Promise<TitleMembersPage> {
    return this.run(id,header,false,undefined,async (tx,_actor,rule)=>{
      const term=page.search?.trim()
      const scope=and(eq(cm.communityId,id),eq(cm.isRegistered,true),page.memberId?eq(cm.memberId,page.memberId):undefined,
        term?sql`(LOCATE(${term}, ${cm.userNumber}) > 0 OR LOCATE(${term}, ${m.displayName}) > 0)`:undefined)
      const [counts]=page.memberId?[]:await tx.select({total:count()}).from(cm).innerJoin(m,eq(m.id,cm.memberId)).where(scope)
      const rows=await tx.select({memberId:cm.memberId,number:cm.userNumber,name:m.displayName,ids:a.ids,revision:a.revision})
        .from(cm).innerJoin(m,eq(m.id,cm.memberId)).leftJoin(a,and(eq(a.memberId,cm.memberId),eq(a.communityId,cm.communityId)))
        .where(scope)
        .orderBy(cm.sequenceNo).limit(page.limit+1).offset(page.offset)
      const names=await definitions(tx,id,rows.flatMap(r=>r.ids??[]))
      return {...counts,version:rule.version,shortName:rule.shortName,hasMore:rows.length>page.limit,items:rows.slice(0,page.limit).map(r=>({
        memberId:r.memberId,number:r.number,name:r.name||'会员',revision:r.revision||'',
        titles:(r.ids??[]).map(key=>({id:key,name:names.get(key)!})),
      }))}
    })
  }
  assign(id:string,input:Appointment,header?:string) {
    return this.run(id,header,false,input.version,async (tx,actor)=>{
      const targets=new Map(input.targets.map(row=>[row.memberId,row.revision]))
      if (targets.size!==input.targets.length) return changed()
      const keys=[...targets.keys()].sort()
      const enrolled=await tx.select({memberId:cm.memberId}).from(cm)
        .where(and(eq(cm.communityId,id),inArray(cm.memberId,keys),eq(cm.isRegistered,true))).orderBy(cm.memberId).for('update')
      if (enrolled.length!==keys.length) return changed()
      const current=await tx.select().from(a).where(and(eq(a.communityId,id),inArray(a.memberId,keys))).for('update')
      const states=new Map(current.map(row=>[row.memberId,row]))
      if (keys.some(key=>(states.get(key)?.revision??'')!==targets.get(key))) return changed()
      const names=await definitions(tx,id,[...input.ids,...current.flatMap(row=>row.ids)])
      if (input.ids.some(key=>!names.has(key))) return changed()
      for (const {memberId} of enrolled) {
        const old=states.get(memberId)
        await writeAssignment(tx,id,memberId,{memberId:actor},'title.assign',input.ids,old?.ids??[],names)
      }
      return {ok:true}
    })
  }
  history(id:string,page:PageQuery,header?:string):Promise<TitleHistoryPage> {
    return this.run(id,header,true,undefined,async tx=>{
      const scope=and(eq(e.communityId,id),inArray(e.action,Object.keys(actions)))
      const [counts]=await tx.select({total:count()}).from(e).where(scope)
      const rows=await tx.select({id:e.id,action:e.action,details:e.details,time:e.createdAt,name:m.displayName,number:m.memberNumber,localNumber:cm.userNumber})
        .from(e).leftJoin(m,sql`${m.id}=JSON_UNQUOTE(JSON_EXTRACT(${e.details},'$.targetId'))`)
        .leftJoin(cm,and(eq(cm.communityId,e.communityId),eq(cm.memberId,m.id)))
        .where(scope).orderBy(desc(e.createdAt),desc(e.id))
        .limit(page.limit+1).offset(page.offset)
      return {...counts,hasMore:rows.length>page.limit,items:rows.slice(0,page.limit).map(r=>({id:r.id,name:(r.name||'会员')+' '+(r.number||''),
        displayName:r.name||'会员',number:r.localNumber??undefined,
        action:actions[r.action]!,before:describe(r.details.before),after:describe(r.details.after),time:r.time.toISOString()}))}
    })
  }
}
