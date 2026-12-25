import { sql } from 'drizzle-orm'
import type { Tx } from './common.js'
import { activityPeople,behaviors,ending,inside,numbers,paid,people,social,type Totals } from './board-source.js'
import { dbTime,type Span } from './board-period.js'
import type { Area } from './board-dto.js'

export type Allowed=(key:string)=>boolean
export async function totals(tx:Tx,id:string,span:Span,area:Area,can:Allowed) {
  const start=dbTime(span.start),end=dbTime(span.end)
  const data:Totals={}
  const needs=(target:Area,right:string)=>can(right) && (area===target || area==='overview')
  if(needs('growth','members.stats') || area==='rank') {
    Object.assign(data,await numbers(tx,sql`WITH ${people(id)}
      SELECT count(if(first_in>=${start} AND first_in<${end},1,null)) added,
        count(if(since>=${start} AND since<${end},1,null)) enrolled,
        (SELECT count(distinct person) FROM departures WHERE stamp>=${start} AND stamp<${end}) exits,
        CAST((SELECT count(*) FROM arrivals WHERE stamp>=${start} AND stamp<${end}) AS SIGNED) -
        CAST((SELECT count(*) FROM departures WHERE stamp>=${start} AND stamp<${end}) AS SIGNED) net,
        count(if(inviter IS NOT NULL AND first_in>=${start} AND first_in<${end},1,null)) invited,
        count(if(inviter IS NOT NULL AND since>=${start} AND since<${end},1,null)) developed,
        100*count(if(inviter IS NOT NULL AND first_in>=${start} AND first_in<${end} AND since<${end},1,null))/
          nullif(count(if(inviter IS NOT NULL AND first_in>=${start} AND first_in<${end},1,null)),0) conversion
      FROM members_here`))
  }
  if(needs('active','members.active')) {
    Object.assign(data,await numbers(tx,sql`WITH ${activityPeople(id,span)}
      SELECT count(*) active,count(if(browsed,1,null)) browsing,count(if(participated,1,null)) participating,
        (SELECT count(*) FROM quiet) inactive,(SELECT count(*) FROM quiet WHERE times=0) silent,
        (SELECT count(distinct visitor) FROM behavior WHERE stamp>=${start} AND kind='browse' AND person IS NULL) anonymous,
        (SELECT count(*) FROM engaged WHERE stamp>=${start} AND kind IN ('comment','review')) feedback
      FROM participation`))
  }
  if(needs('activity','activity.stats')) {
    Object.assign(data,await numbers(tx,sql`WITH ${behaviors(id,span)}, funnel AS (
        SELECT person,activity,min(if(kind='browse',stamp,null)) viewed,max(if(kind='register',stamp,null)) booked
        FROM behavior WHERE person IS NOT NULL GROUP BY person,activity
      )
      SELECT count(if(kind='publish',1,null)) published,
        count(distinct if(kind='register',person,null)) signed,
        count(if(kind='register',1,null)) bookings,
        (SELECT count(*) FROM signups WHERE kind='cancelled') cancellations,
        (SELECT count(*) FROM signups WHERE kind='reregistered') repeats,
        count(if(kind='attend',1,null)) checkins,
        count(if(kind='attend',1,null))/nullif(count(distinct if(kind='attend',person,null)),0) frequency,
        (SELECT 100*count(distinct if(booked>viewed,person,null))/nullif(count(distinct if(viewed IS NOT NULL,person,null)),0) FROM funnel) browseRate
      FROM behavior`))
    Object.assign(data,await numbers(tx,sql`WITH ${ending(id,span)}
      SELECT coalesce(sum(total),0) effective,coalesce(sum(present),0) arrivalsCount,
        100*sum(present)/nullif(sum(total),0) rate FROM completed`))
  }
  if(needs('circle','circle.stats')) {
    Object.assign(data,await numbers(tx,sql`WITH ${people(id)},${social(id,span)}
      SELECT count(if(kind='post',1,null)) posts,count(if(kind='comment',1,null)) comments,
        count(if(kind='reply',1,null)) replies,count(if(kind='intent',1,null)) intents,
        count(if(kind<>'post',1,null)) interactions,count(distinct if(${inside},person,null)) authors
      FROM interactions e`))
  }
  if(needs('fees','fees.ledger')) {
    Object.assign(data,await numbers(tx,sql`SELECT coalesce(sum(if(status IN ('pending_review','approved') AND created_at>=${start} AND created_at<${end},amount_cents,0)),0) due,
        coalesce(sum(if(status='approved' AND approved_at>=${start} AND approved_at<${end},amount_cents,0)),0) received
        FROM ${paid(id)}`))
  }
  return data
}

type Metric=[string,string,Area,string?]
export const labels:Metric[]=[
  ['added','首次加入','growth','added'],['enrolled','首次在册','growth','enrolled'],['exits','退出人数','growth','exits'],
  ['net','净增成员','growth'],['invited','直接邀请加入','growth','links'],['developed','受邀首次在册','growth'],
  ['conversion','邀请转在册率','growth'],
  ['active','活跃会员','active','active'],['browsing','浏览活跃','active','browsing'],['participating','参与活跃','active','participating'],
  ['inactive','满 30 天未参与','active','inactive'],['silent','完全沉默','active','silent'],['anonymous','匿名访客','active'],
  ['feedback','评论与点评次数','active'],
  ['published','发布场次','activity','published'],['signed','成功报名人数','activity','signed'],['bookings','成功报名次数','activity'],
  ['cancellations','取消报名次数','activity'],['repeats','重新报名次数','activity'],['checkins','到场人次','activity','frequency'],
  ['frequency','人均到场场次','activity','frequency'],['effective','结束场次有效报名','activity','completed'],
  ['arrivalsCount','结束场次到场人次','activity','completed'],['rate','综合到场率','activity','completed'],['browseRate','浏览后报名率','activity'],
  ['posts','有效发帖','circle','posted'],['interactions','内容互动','circle','hot'],['comments','评论','circle'],
  ['replies','回复','circle'],['intents','合作意向','circle'],['authors','活跃成员','circle'],
  ['due','应收（元）','fees','due'],['received','已核对实收（元）','fees','received'],
]
export function format(key:string,value:number|null) {
  if(value===null) return '—'
  if(['conversion','rate','browseRate'].includes(key)) return Number(value.toFixed(2))+'%'
  if(['due','received'].includes(key)) return (value/100).toFixed(2)
  return String(Number(value.toFixed(2)))
}
