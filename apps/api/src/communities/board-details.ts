import { sql,type SQL } from 'drizzle-orm'
import type { Tx } from './common.js'
import type { BoardInput,BoardResult } from './board-dto.js'
import { activityPeople,behaviors,ending,people,rows,social } from './board-source.js'
import { dbTime,displayTime,type Span } from './board-period.js'
import { denied } from './rights.js'
import type { Allowed } from './board-metrics.js'
import { fail } from '../flow/common.js'

type Table={label:string;right:string;download?:string;columns:string[];query:SQL}
export function detailTables(id:string,input:BoardInput,span:Span,can:Allowed) {
  const tables=new Map<string,Table>()
  const add=(key:string,table:Table)=>{if(can(table.right)) tables.set(key,table)}
  const start=dbTime(span.start),end=dbTime(span.end)
  const {area}=input
  const member=(label:string,query:SQL):Table=>({label,right:'members.list',download:'members.export',columns:['会员编号','名称','时间（北京）'],query})
  if(area==='growth') {
    for(const [key,label,date] of [['added','首次加入','first_in'],['enrolled','首次在册','since']] as const) {
      const col=sql.raw(date)
      add(key,member(label,sql`WITH ${people(id)} SELECT p.num a,m.display_name b,${col} c FROM members_here p
        JOIN members m ON p.person=m.id WHERE ${col}>=${start} AND ${col}<${end} ORDER BY c DESC,a`))
    }
    add('exits',member('退出成员',sql`WITH ${people(id)} SELECT p.num a,m.display_name b,max(d.stamp) c
      FROM departures d JOIN members_here p ON d.person=p.person JOIN members m ON m.id=p.person
      WHERE d.stamp>=${start} AND d.stamp<${end} GROUP BY p.num,m.display_name ORDER BY c DESC,a`))
    for(const [key,label,extra] of [['all','当前成员',sql``],['formal','当前在册',sql`AND cm.is_registered`]] as const) {
      add(key,{...member(label,sql`SELECT cm.user_number a,m.display_name b,if(cm.is_registered,'在册','普通') c
        FROM community_members cm JOIN members m ON m.id=cm.member_id WHERE cm.community_id=${id}
        AND (cm.is_registered OR cm.join_confirmed_at IS NOT NULL) ${extra} ORDER BY cm.sequence_no`),columns:['会员编号','名称','当前状态']})
    }
  }
  if(area==='rank' || area==='growth') {
    add('rank',{label:'邀请贡献榜',right:'members.rank',columns:['名次','邀请人','邀请加入','首次转在册'],query:sql`WITH ${people(id)}, scores AS (
      SELECT inviter,count(if(first_in>=${start} AND first_in<${end},1,null)) joined,
        count(if(since>=${start} AND since<${end},1,null)) promoted FROM members_here WHERE inviter IS NOT NULL GROUP BY inviter
    ) SELECT rank() over(ORDER BY joined DESC) a,m.display_name b,joined c,promoted d FROM scores JOIN members m ON m.id=inviter
      WHERE joined+promoted>0 ORDER BY joined DESC,promoted DESC,m.id`})
    add('links',{label:'受邀加入链路',right:'members.links',columns:['邀请人','加入人','加入时间','期末前已在册过'],query:sql`WITH ${people(id)}
      SELECT i.display_name a,m.display_name b,p.first_in c,if(p.since<${end},'是','否') d FROM members_here p
      JOIN members i ON p.inviter=i.id JOIN members m ON m.id=p.person WHERE p.first_in>=${start} AND p.first_in<${end}
      ORDER BY c DESC,m.id`})
  }
  if(area==='active') {
    for(const [key,label,scope] of [
      ['active','活跃名单','participation'],['browsing','浏览活跃','participation WHERE browsed'],
      ['participating','参与活跃','participation WHERE participated'],['inactive','满 30 天未参与','quiet'],['silent','完全沉默','quiet WHERE times=0'],
    ] as const) {
      add(key,{label,right:'members.actions',download:'members.export',columns:['会员编号','名称','行为次数','最近活跃时间'],
        query:sql`WITH ${activityPeople(id,span)} SELECT p.num a,m.display_name b,q.times c,q.latest d
          FROM (SELECT * FROM ${sql.raw(scope)}) q JOIN members_here p ON p.person=q.person JOIN members m ON m.id=q.person ORDER BY c DESC,a`})
    }
  }
  if(area==='activity') {
    add('published',{label:'发布场次',right:'activity.list',columns:['活动','发布时间','当前报名','当前到场','状态'],query:sql`
      SELECT a.title a,a.published_at b,if(a.lifecycle='cancelled',0,count(r.id)) c,
        if(a.lifecycle='cancelled',0,count(if(r.attended AND r.attended_at>=r.current_registered_at,1,null))) d,
        if(a.lifecycle='cancelled','已取消','已发布') e FROM activities a LEFT JOIN registrations r ON a.id=r.activity_id AND r.status='active'
        WHERE a.community_id=${id} AND a.published_at>=${start} AND a.published_at<${end} GROUP BY a.id ORDER BY b DESC,a.id`})
    add('completed',{label:'结束场次到场率',right:'activity.list',columns:['活动','结束时间','有效报名','到场','到场率'],query:sql`WITH ${ending(id,span)}
      SELECT title a,ends_at b,total c,present d,concat(round(100*present/nullif(total,0),2),'%') e FROM completed ORDER BY ends_at DESC,id`})
    for(const [key,label,kind] of [['signed','成功报名人数','register'],['frequency','参加频次','attend']] as const) {
      add(key,{label,right:'activity.roster',download:'activity.export',columns:['用户编号','名称','场次','人次','最近时间'],query:sql`WITH ${behaviors(id,span)}
        SELECT m.member_number a,m.display_name b,count(distinct activity) c,count(*) d,max(stamp) e FROM behavior v
        JOIN members m ON m.id=v.person WHERE v.kind=${kind} GROUP BY m.id ORDER BY c DESC,a`})
    }
  }
  if(area==='circle') {
    add('hot',{label:'热门帖子',right:'circle.list',columns:['帖子','互动次数','最近互动'],query:sql`WITH ${social(id,span)}
      SELECT p.title a,count(*) b,max(i.stamp) c FROM interactions i JOIN posts p ON p.id=i.post WHERE kind<>'post'
      GROUP BY p.id,p.title ORDER BY b DESC,c DESC,p.id`})
    add('posted',{label:'有效帖子',right:'circle.list',columns:['帖子','发布时间'],query:sql`WITH ${social(id,span)}
      SELECT p.title a,i.stamp b FROM interactions i JOIN posts p ON p.id=i.post WHERE kind='post' ORDER BY b DESC,p.id`})
  }
  if(area==='fees') {
    for(const [key,label,date] of [['due','应收申请','created_at'],['received','已核对实收','approved_at']] as const) {
      const col=sql.raw('f.'+date)
      add(key,{label,right:'fees.ledger',download:'fees.export',columns:['用户编号','名称','金额（元）','统计时间'],query:sql`
        SELECT m.member_number a,m.display_name b,f.amount_cents/100 c,${col} d FROM community_membership_applications f
        JOIN members m ON m.id=f.member_id WHERE f.community_id=${id} AND f.mode='paid' AND ${col}>=${start} AND ${col}<${end}
        ${key==='received'?sql`AND f.status='approved'`:sql`AND f.status IN ('pending_review','approved')`} ORDER BY d DESC,f.id`})
    }
  }
  return tables
}

export const fieldIndexes=(fields:number[]|undefined,columns:string[])=>{
  if(!fields) return columns.map((_,i)=>i)
  if(!fields.length || fields.some(i=>!columns[i])) return fail('BOARD_COLUMNS','请重新选择有效列')
  return fields
}
export async function detailPage(tx:Tx,table:Table|undefined,input:BoardInput,result:BoardResult,can:Allowed) {
  if(!table) return denied()
  const download=input.mode==='excel' || input.mode==='image'
  if(download && (!table.download || !can(table.download))) return denied()
  const search=input.search?.trim()
  const filter=search?sql`WHERE locate(${search},concat_ws(' ',a,b))>0`:sql``
  const limit=download?10000:input.limit
  const list=await rows(tx,sql`SELECT * FROM (${table.query}) report ${filter} LIMIT ${limit+1} OFFSET ${download?0:input.offset}`)
  result.hasMore=list.length>limit
  if(result.hasMore && download) return fail('BOARD_EXPORT_SIZE','超过一万条，请缩小日期或筛选范围')
  const cols=fieldIndexes(download?input.fields:undefined,table.columns)
  result.columns=cols.map(i=>table.columns[i]!)
  result.rows=list.slice(0,limit).map(r=>({cells:cols.map(i=>{
    const value:unknown=r['abcde'[i]!]
    if(typeof value==='string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(value) &&
      /时间|首次加入|最近互动/.test(table.columns[i]!)) return displayTime(Date.parse(value.replace(' ','T')+'Z'))
    if(value instanceof Date) return displayTime(value.getTime())
    if(i===2 && ['due','received'].includes(input.detail!)) return Number(value).toFixed(2)
    return String(value??'—')
  })}))
}
