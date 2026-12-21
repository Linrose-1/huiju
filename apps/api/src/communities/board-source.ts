import { sql,type SQL } from 'drizzle-orm'
import { analyticsRows } from '../admin/analytics-service.js'
import type { Tx } from './common.js'
import { dbTime,day,type Span } from './board-period.js'

export const rows=(tx:Tx,query:SQL)=>analyticsRows<Record<string,string|number|null>>(tx,query)
export type Totals=Record<string,number|null>
export async function numbers(tx:Tx,query:SQL):Promise<Totals> {
  const [row]=await rows(tx,query)
  return Object.fromEntries(Object.entries(row??{}).map(([k,v])=>[k,v==null?null:Number(v)]))
}

// The initial relation may predate admission tracking. Never count pending applications as members.
export function people(id:string) {
  return sql`events AS (
    SELECT action,member_id,created_at,details FROM community_events WHERE community_id=${id}
      AND action IN ('group.join','group.leave','office.remove','title.enroll','title.revoke')
  ), formal AS (
    SELECT person,min(stamp) since FROM (
      SELECT details->>'$.targetId' person,created_at stamp FROM events WHERE action='title.enroll'
      UNION ALL SELECT member_id,approved_at FROM community_membership_applications
        WHERE community_id=${id} AND status='approved' AND approved_at IS NOT NULL
    ) approvals GROUP BY person
  ), members_here AS (
    SELECT cm.member_id person,cm.user_number num,cm.is_registered reg,cm.join_confirmed_at confirmed,
      coalesce(s.first_joined_at,cm.join_confirmed_at,f.since,if(cm.is_registered,cm.joined_at,null)) first_in,
      s.inviter_id inviter,f.since, (cm.is_registered OR cm.join_confirmed_at IS NOT NULL) present
    FROM community_members cm LEFT JOIN group_join_sources s ON s.community_id=cm.community_id AND s.member_id=cm.member_id
    LEFT JOIN formal f ON f.person=cm.member_id WHERE cm.community_id=${id}
  ), departures AS (
    SELECT if(action='office.remove',details->>'$.target',member_id) person,created_at stamp
    FROM events WHERE action IN ('group.leave','office.remove')
  ), arrivals AS (
    SELECT person,first_in stamp FROM members_here WHERE first_in IS NOT NULL
    UNION ALL SELECT member_id,created_at FROM events WHERE action='group.join' AND details->>'$.first'='false'
  ), spells AS (
    SELECT j.person,j.stamp joined,min(d.stamp) departed FROM arrivals j
    LEFT JOIN departures d ON d.person=j.person AND d.stamp>=j.stamp GROUP BY j.person,j.stamp
  )`
}
export const inside=sql`EXISTS(SELECT 1 FROM spells s WHERE s.person=e.person AND s.joined<=e.stamp
  AND (s.departed IS NULL OR s.departed>e.stamp))`
export const sessions=(id:string)=>sql`sessions AS (
  SELECT id,title,organizer_member_id,starts_at,ends_at,published_at,lifecycle FROM activities
  WHERE community_id=${id} AND lifecycle<>'draft'
)`
// Filter on the owning activity before combining behaviors. Registration operations preserve re-entries.
export function behaviors(id:string,span:Span) {
  const start=dbTime(span.start),end=dbTime(span.end)
  return sql`${sessions(id)}, signups AS (
    SELECT r.member_id person,r.activity_id activity,o.created_at stamp,o.action kind
      FROM sessions a JOIN registrations r ON r.activity_id=a.id JOIN registration_operations o ON o.registration_id=r.id
      WHERE o.created_at>=${start} AND o.created_at<${end}
    UNION ALL SELECT r.member_id,r.activity_id,r.first_registered_at,'registered'
      FROM sessions a JOIN registrations r ON r.activity_id=a.id
      WHERE r.first_registered_at>=${start} AND r.first_registered_at<${end} AND NOT EXISTS
        (SELECT 1 FROM registration_operations o WHERE o.registration_id=r.id AND o.action IN ('registered','reregistered'))
  ), behavior AS (
    SELECT v.member_id person,r.activity_id activity,r.recorded_at stamp,'browse' kind,r.visitor_hash visitor
      FROM sessions a JOIN reading_events r ON r.activity_id=a.id JOIN reading_visitors v USING(visitor_hash)
      WHERE r.recorded_at>=${start} AND r.recorded_at<${end}
    UNION ALL SELECT person,activity,stamp,'register',NULL FROM signups WHERE kind<>'cancelled'
    UNION ALL SELECT r.member_id,a.id,r.attended_at,'attend',NULL FROM sessions a JOIN registrations r ON r.activity_id=a.id
      WHERE a.lifecycle<>'cancelled' AND r.status='active' AND r.attended AND r.attended_at>=r.current_registered_at
        AND r.attended_at>=${start} AND r.attended_at<${end}
    UNION ALL SELECT organizer_member_id,id,published_at,'publish',NULL FROM sessions
      WHERE published_at>=${start} AND published_at<${end}
    UNION ALL SELECT f.member_id,a.id,f.created_at,'comment',NULL FROM sessions a JOIN activity_comments f ON f.activity_id=a.id
      WHERE f.created_at>=${start} AND f.created_at<${end}
    UNION ALL SELECT f.member_id,a.id,f.created_at,'review',NULL FROM sessions a JOIN activity_reviews f ON f.activity_id=a.id
      WHERE f.created_at>=${start} AND f.created_at<${end}
  )`
}
export function activityPeople(id:string,span:Span) {
  const start=dbTime(span.start),end=dbTime(span.end),threshold=dbTime(span.end-30*day)
  return sql`${people(id)},${behaviors(id,{start:Math.min(span.end-30*day,span.start),end:span.end})},
    engaged AS (SELECT * FROM behavior e WHERE ${inside}),
    participation AS (
      SELECT person,count(*) times,max(stamp) latest,max(kind='browse') browsed,max(kind<>'browse') participated
      FROM engaged WHERE stamp>=${start} GROUP BY person
    ), quiet AS (
      SELECT s.person,max(e.stamp) latest,count(e.stamp) times FROM spells s
      LEFT JOIN engaged e ON e.person=s.person AND e.stamp>=${threshold}
      WHERE s.joined<=${threshold} AND (s.departed IS NULL OR s.departed>=${end})
      GROUP BY s.person HAVING count(if(e.kind<>'browse',1,null))=0
    )`
}
export function social(id:string,span:Span) {
  const start=dbTime(span.start),end=dbTime(span.end)
  return sql`posts AS (SELECT id,title,created_at,author_id FROM circle_posts WHERE community_id=${id} AND moderation='normal'),
  interactions AS (
    SELECT author_id person,id post,created_at stamp,'post' kind FROM posts WHERE created_at>=${start} AND created_at<${end}
    UNION ALL SELECT c.author_member_id,p.id,c.created_at,if(c.parent_id IS NULL,'comment','reply')
      FROM posts p JOIN circle_comments c ON c.post_id=p.id WHERE c.created_at>=${start} AND c.created_at<${end}
    UNION ALL SELECT i.member_id,p.id,i.created_at,'intent' FROM posts p JOIN circle_intents i ON i.post_id=p.id
      WHERE i.created_at>=${start} AND i.created_at<${end}
  )`
}

export function ending(id:string,span:Span) {
  return sql`${sessions(id)}, completed AS (
    SELECT a.id,a.title,a.ends_at,count(r.id) total,count(if(r.attended AND r.attended_at>=r.current_registered_at,1,null)) present
    FROM sessions a LEFT JOIN registrations r ON r.activity_id=a.id AND r.status='active'
    WHERE a.lifecycle<>'cancelled' AND a.ends_at>=${dbTime(span.start)} AND a.ends_at<${dbTime(span.end)}
    GROUP BY a.id,a.title,a.ends_at
  )`
}
export function paid(id:string) {
  return sql`community_membership_applications WHERE community_id=${id} AND mode='paid'`
}
