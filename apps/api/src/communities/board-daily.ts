import { Injectable, Logger,type OnModuleDestroy } from '@nestjs/common'
import { and,eq,gte,lt,sql } from 'drizzle-orm'
import { FlowDatabase } from '../database/service.js'
import { boardDays } from '../database/schema/board.js'
import { offices } from '../database/schema/community-office.js'
import { day,dbTime,localDate,midnight,type Span } from './board-period.js'
import { behaviors,inside,people,rows,social } from './board-source.js'
import type { Tx } from './common.js'
import type { BoardSeries } from './board-dto.js'

const names:Record<string,string>={added:'首次加入',enrolled:'首次在册',active:'活跃会员',signed:'报名人数',published:'发布场次',checkins:'到场人次',posts:'发帖',interactions:'互动',received:'已核对实收（元）',invited:'受邀加入'}
type Counts=Record<string,number>
async function daily(tx:Tx,id:string,span:Span) {
  const start=dbTime(span.start),end=dbTime(span.end)
  const result=await rows(tx,sql`WITH ${people(id)},${behaviors(id,span)},${social(id,span)}, points AS (
    SELECT first_in stamp,'added' metric,1 n FROM members_here WHERE first_in>=${start} AND first_in<${end}
    UNION ALL SELECT first_in,'invited',1 FROM members_here WHERE inviter IS NOT NULL AND first_in>=${start} AND first_in<${end}
    UNION ALL SELECT since,'enrolled',1 FROM members_here WHERE since>=${start} AND since<${end}
    UNION ALL SELECT min(stamp),'active',1 FROM behavior e WHERE ${inside} GROUP BY person,date(stamp+interval 8 hour)
    UNION ALL SELECT min(stamp),'signed',1 FROM behavior WHERE kind='register' GROUP BY person,date(stamp+interval 8 hour)
    UNION ALL SELECT stamp,if(kind='publish','published','checkins'),1 FROM behavior WHERE kind IN ('attend','publish')
    UNION ALL SELECT stamp,if(kind='post','posts','interactions'),1 FROM interactions
    UNION ALL SELECT approved_at,'received',amount_cents FROM community_membership_applications
      WHERE community_id=${id} AND mode='paid' AND status='approved' AND approved_at>=${start} AND approved_at<${end}
  ) SELECT date_format(stamp+interval 8 hour,'%Y-%m-%d') dt,metric,sum(n) n FROM points
    GROUP BY dt,metric`)
  const map=new Map<string,Counts>()
  for(const r of result) {
    const date=String(r.dt)
    const counts=map.get(date)??{}
    counts[String(r.metric)]=Number(r.n)
    map.set(date,counts)
  }
  return map
}

export async function trend(tx:Tx,id:string,span:Span,keys:string[],refresh=false):Promise<BoardSeries[]> {
  if(!keys.length) return []
  const last=midnight(span.end-1)
  const dates:string[]=[]
  for(let t=span.start;t<=last;t+=day) dates.push(localDate(t))
  // Deletion, moderation and activity cancellation can change historical participation.
  const mutable=keys.some(key=>['active','checkins','posts','interactions'].includes(key))
  const history=refresh || mutable?[]:await tx.select().from(boardDays).where(and(eq(boardDays.communityId,id),
    gte(boardDays.day,dates[0]!),lt(boardDays.day,localDate(Math.min(last+day,midnight(Date.now()))))))
  const byDay=new Map(history.map(r=>[r.day,r.counts]))
  // A missing roll-up (cold start or downtime) is recomputed from the source, never added to a partial day.
  if(dates.some(d=>!byDay.has(d))) {
    const first=dates.findIndex(d=>!byDay.has(d))
    const source=await daily(tx,id,{start:span.start+first*day,end:span.end})
    for(const date of dates.slice(first)) byDay.set(date,source.get(date)??{})
  }
  return keys.map(key=>({label:names[key]!,points:dates.map(label=>({label,value:(byDay.get(label)?.[key]??0)/(key==='received'?100:1)}))}))
}

@Injectable()
export class BoardRollup implements OnModuleDestroy {
  constructor(private readonly database:FlowDatabase) {}
  private timer?:ReturnType<typeof globalThis.setTimeout>
  private stopped=false
  // Started only by the real server after listen, never by OpenAPI, tests or module construction.
  start() {
    const schedule=()=>{
      if(this.stopped) return
      this.timer=globalThis.setTimeout(async()=>{
        try {await this.summarize(Date.now())}
        catch {Logger.warn('社群日汇总未完成，看板缺失日期将按源记录计算')}
        finally {schedule()}
      },midnight(Date.now())+day+30000-Date.now())
      this.timer.unref()
    }
    schedule()
  }
  onModuleDestroy(){this.stopped=true;globalThis.clearTimeout(this.timer)}
  async summarize(now:number) {
    const end=midnight(now),start=end-day
    const db=this.database.db
    let after=''
    for(;;) {
      const list=await db.select({id:offices.communityId}).from(offices).where(sql`${offices.communityId}>${after}`)
        .orderBy(offices.communityId).limit(50)
      for(const {id} of list) {
        await db.transaction(async tx=>{
          const counts=(await daily(tx,id,{start,end})).get(localDate(start))??{}
          const value={counts,updatedAt:new Date()}
          await tx.insert(boardDays).values({communityId:id,day:localDate(start),...value}).onDuplicateKeyUpdate({set:value})
        })
        after=id
      }
      if(list.length<50) break
    }
  }
}
