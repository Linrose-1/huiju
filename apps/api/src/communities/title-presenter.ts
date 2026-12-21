import { Injectable,SetMetadata,type CallHandler,type ExecutionContext,type NestInterceptor } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { mergeMap } from 'rxjs'
import { inArray } from 'drizzle-orm'
import { activities } from '../database/schema/activities.js'
import { FlowDatabase } from '../flow/common.js'
import { complete, IdentityService } from '../flow/identity.js'
import { groupLabels,socialTitles } from './title-display.js'

const marker=Symbol('title-surface')
type Surface='circle'|'connection'|'members'|'activities'|'attendees'
export const ShowTitles=(surface:Surface)=>SetMetadata(marker,surface)
type Person={id?:string;memberId?:string|null;identityLabel?:string;identityLabels?:string[]}
type Row=Person & {member?:Person;author?:Person;organizer?:Person;registeredMembers?:Person[];activity?:Row}
type Payload=Row & {items?:Row[];nodes?:Row[];source?:Person;target?:Person}

// Only annotated successful responses reach this projector. Gather people once per page, never from a client-supplied list.
@Injectable()
export class TitlePresenter implements NestInterceptor {
  constructor(private readonly reflector:Reflector,private readonly db:FlowDatabase,private readonly identity:IdentityService) {}
  intercept(context:ExecutionContext,next:CallHandler) {
    const surface=this.reflector.get<Surface|undefined>(marker,context.getHandler())
    if (!surface) return next.handle()
    const http=context.switchToHttp()
    const request=http.getRequest<{params:{id?:string;communityId?:string};headers:{authorization?:string}}>()
    http.getResponse().setHeader('Cache-Control','private, no-store')
    return next.handle().pipe(mergeMap(async (body:Payload)=>{
      const rows=body.items??[body]
      if (!rows.length) return body
      const caller=await this.identity.require(request.headers.authorization,true)
      const viewer=caller && complete(caller)?caller.id:undefined
      await this.db.db.transaction(async tx=>{
        if (surface==='circle' || surface==='connection') {
          const people=(surface==='circle'?rows.map(r=>r.author):[body.source,body.target,...(body.nodes??[]).map(n=>n.member)])
            .filter((r):r is Person=>!!(r?.memberId||r?.id))
          const values=await socialTitles(tx,viewer,people.map(p=>p.memberId||p.id!),surface==='circle')
          for (const person of people) {
            const value=values.get(person.memberId||person.id!)
            if (value) person.identityLabel=value
          }
          return
        }
        const pairs:{person:Person;group:string}[]=[]
        if (surface==='members') {
          for (const person of rows) pairs.push({person,group:request.params.communityId!})
        } else {
          const entries=rows.map(row=>row.activity??row)
          const ids=surface==='attendees'?[request.params.id!]:entries.map(r=>r.id!).filter(Boolean)
          if (!ids.length) return
          const groups=await tx.select({id:activities.id,group:activities.communityId}).from(activities).where(inArray(activities.id,ids))
          const byId=new Map(groups.map(a=>[a.id,a.group]))
          for (const row of entries) {
            const group=byId.get(surface==='attendees'?request.params.id!:row.id!)
            if (!group) continue
            if (surface==='attendees') pairs.push({person:row.member??row,group})
            else for (const person of [row.organizer,...row.registeredMembers??[]]) if (person) pairs.push({person,group})
          }
        }
        const labels=await groupLabels(tx,viewer,pairs.map(p=>p.person.memberId!).filter(Boolean),[...new Set(pairs.map(p=>p.group))])
        for (const {person,group} of pairs) {
          const names=labels.get(group+'/'+person.memberId)
          if (!names?.length) continue
          if (surface==='members') person.identityLabels=names
          else person.identityLabel=names[0]
        }
      })
      return body
    }))
  }
}
