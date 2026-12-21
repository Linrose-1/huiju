import { periods } from './subscription-state.js'
import { capacity,reminders } from './subscription-pricing.js'
import { sql } from 'drizzle-orm'
import { numbers,rows } from './board-source.js'
import type { Allowed } from './board-metrics.js'
import type { Tx } from './common.js'
import type { Area,BoardResult } from './board-dto.js'

export async function live(tx:Tx,id:string,area:Area,can:Allowed,showTasks:boolean,view:BoardResult) {
  const count=(label:string,n:number|null|undefined,detail?:string)=>view.current.push({label,value:String(n??0),detail})
  if((area==='overview' || area==='growth' || area==='service') && can('members.stats')) {
    const r=await numbers(tx,sql`SELECT count(*) total,sum(is_registered) formal,sum(not is_registered) ordinary
      FROM community_members WHERE community_id=${id} AND (is_registered OR join_confirmed_at IS NOT NULL)`)
    const list=area==='growth' && can('members.list')
    count('社群成员',r.total,list?'all':undefined)
    count('正式在册',r.formal,list?'formal':undefined)
    count('普通成员',r.ordinary)
  }
  if((area==='activity' || area==='overview') && can('activity.stats')) {
    const r=await numbers(tx,sql`SELECT count(r.id) total,count(if(r.attended AND r.attended_at>=r.current_registered_at,1,null)) present
      FROM registrations r JOIN activities a ON r.activity_id=a.id
      WHERE a.community_id=${id} AND a.lifecycle='published' AND r.status='active'`)
    count('有效报名人次',r.total)
    count('已到场人次',r.present)
  }
  if(area==='service') {
    const state=await periods(tx,id),term=state.current
    view.current.push({label:'服务状态',value:state.status})
    if(term) {
      view.current.push({label:'套餐',value:term.name},{label:'服务到期',value:term.end})
      count('基础名额',term.base);count('本期增购',term.extra)
      count('剩余名额',state.status==='保留期'?0:Math.max(0,capacity(term)-state.used))
      count('超额人数',Math.max(0,state.used-capacity(term)))
    }
    view.notes.push(...reminders(state,state.grace))
  }
  if(area==='fees' && (can('fees.ledger') || can('fees.follow'))) {
    const r=await numbers(tx,sql`SELECT count(*) total FROM community_membership_applications
      WHERE community_id=${id} AND mode='paid' AND is_current AND status='pending_review'`)
    count('待核对申请',r.total)
  }
  if(!showTasks) return
  const list=await numbers(tx,sql`SELECT
    (SELECT count(*) FROM group_join_requests WHERE community_id=${id} AND state='pending') joining,
    (SELECT count(*) FROM community_membership_applications WHERE community_id=${id} AND is_current AND mode='free' AND status='pending_review') free,
    (SELECT count(*) FROM community_membership_applications WHERE community_id=${id} AND is_current AND mode='paid' AND status='pending_review') paid,
    (SELECT count(*) FROM activities WHERE community_id=${id} AND lifecycle='published' AND starts_at>=utc_timestamp(3)
       AND starts_at<utc_timestamp(3)+interval 24 hour) upcoming`)
  for(const [key,label,n] of [['members.join','待审核入群',list.joining],['members.free','免费入会审核',list.free],
    ['fees.review','缴费凭证核对',list.paid],['activity.list','24 小时内开始',list.upcoming]] as const) {
    if(can(key)) view.tasks.push({key,label,count:n??0})
  }
  if(can('circle.review')) view.notes.push('商友圈没有独立待审队列，可从内容审核查看现有帖子。')
}

export async function distribution(tx:Tx,id:string,view:BoardResult) {
  const data=await rows(tx,sql`SELECT coalesce(t.name,'未设置') label,count(*) n FROM community_members cm
    LEFT JOIN member_titles m ON m.member_id=cm.member_id AND m.community_id=cm.community_id
    LEFT JOIN office_titles t ON t.id=m.title_ids->>'$[0]' AND t.community_id=cm.community_id AND t.active
    WHERE cm.community_id=${id} AND cm.is_registered GROUP BY t.name ORDER BY n DESC,label LIMIT 13`)
  const points=data.slice(0,12).map(r=>({label:String(r.label),value:Number(r.n)}))
  if(points.length) view.charts.push({label:'当前主要身份分布（人）',points})
  if(data.length>12) view.notes.push('身份分布显示人数最多的 12 类，每人只计主职。')
}
