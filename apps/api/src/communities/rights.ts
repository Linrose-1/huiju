import { and, eq } from 'drizzle-orm'
import { chairs, delegates, offices } from '../database/schema/community-office.js'
import { fail } from '../flow/common.js'
import type { Tx } from './common.js'

const right = (key:string, group:string, label:string, preset:boolean, sensitive=false) =>
  ({key,group,label,preset,sensitive})
export const catalog = [
  right('board.entry','运营看板','进入运营看板',true),
  right('board.summary','运营看板','运营总览',true),
  right('board.tasks','运营看板','本人待办',true),
  right('members.stats','会员与入会','会员发展统计',true),
  right('members.active','会员与入会','活跃统计',true),
  right('members.list','会员与入会','会员名单',true),
  right('members.profile','会员与入会','基础资料',true),
  right('members.join','会员与入会','审核普通入群',true),
  right('members.free','会员与入会','审核免费入会',true),
  right('members.rank','会员与入会','贡献榜',false),
  right('members.links','会员与入会','社群人脉链路',false),
  right('members.actions','会员与入会','行为明细',false),
  right('members.contact','会员与入会','联系方式',false,true),
  right('members.title','会员与入会','设置会员身份',false,true),
  right('members.register','会员与入会','直接认定在册',false,true),
  right('members.revoke','会员与入会','撤销在册',false,true),
  right('members.remove','会员与入会','移除社群成员',false,true),
  right('members.export','会员与入会','导出会员数据',false,true),
  right('activity.stats','活动','活动统计',true),
  right('activity.list','活动','场次详情',true),
  right('activity.roster','活动','报名与到场名单',true),
  right('activity.moderate','活动','下架或恢复活动',false),
  right('activity.feedback','活动','处置违规评论或点评',false),
  right('activity.contact','活动','报名联系方式',false,true),
  right('activity.answers','活动','自定义答案',false,true),
  right('activity.export','活动','导出场次名单',false,true),
  right('circle.stats','商友圈','运营统计',true),
  right('circle.list','商友圈','查看可管理内容',true),
  right('circle.review','商友圈','内容审核',false),
  right('circle.moderate','商友圈','违规内容处置',false),
  right('fees.follow','会费','跟进名单及到期状态',false),
  right('fees.ledger','会费','金额与明细',false,true),
  right('fees.review','会费','核验凭证及审批收费申请',false,true),
  right('fees.settings','会费','调整会费与收款',false,true),
  right('fees.export','会费','导出财务数据',false,true),
]
export const permissionKeys = catalog.map(r=>r.key)
export const delegated = (id:string,actor:string) => and(eq(delegates.communityId,id),eq(delegates.memberId,actor))
export const denied = () => fail('OFFICE_FORBIDDEN','当前没有该社群的操作权限，请刷新后重试',403)

// A locking read holds the grant until the business action commits.
import { guardService } from './subscription-state.js'
export async function authority(tx:Tx,id:string,actor:string,need?:string) {
  const service=need?await guardService(tx,id,'read'):undefined
  const review=need==='members.free'||need==='fees.review'?service:undefined
  const [office] = await tx.select().from(offices).where(eq(offices.communityId,id)).for('share')
  if (!office || office.communityId !== id) return denied()
  const [chair] = await tx.select().from(chairs).where(and(eq(chairs.communityId,id),eq(chairs.memberId,actor))).for('share')
  if (chair) return {...review,role:'chair' as const,permissions:permissionKeys,revision:chair.appointedAt.toISOString(),owner:office.ownerId===actor}
  const [grant] = await tx.select().from(delegates).where(delegated(id,actor)).for('share')
  if (!grant || (need && !grant.permissions.includes(need))) return denied()
  return {...review,role:grant.role,permissions:grant.permissions,revision:grant.revision,owner:false}
}
