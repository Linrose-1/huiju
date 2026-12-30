import type { OfficeTypes } from '../../services/office'

type Section = OfficeTypes['WorkInput']['section']
export const tabs:{area:string;key:string;section:Section;label:string}[]=[
  {area:'会员',key:'members.stats',section:'members.stats',label:'会员统计'},
  {area:'会员',key:'members.active',section:'members.active',label:'活跃统计'},
  {area:'会员',key:'members.list',section:'members.list',label:'会员名单'},
  {area:'会员',key:'members.profile',section:'members.profile',label:'基础资料'},
  {area:'会员',key:'members.rank',section:'members.rank',label:'邀请贡献'},
  {area:'会员',key:'members.links',section:'members.links',label:'邀请链路'},
  {area:'会员',key:'members.actions',section:'members.actions',label:'活跃明细'},
  {area:'会员',key:'members.free',section:'members.free',label:'免费入会审核'},
  {area:'会员',key:'members.register',section:'members.register',label:'认定在册'},
  {area:'会员',key:'members.revoke',section:'members.revoke',label:'撤销在册'},
  {area:'会员',key:'members.remove',section:'members.remove',label:'移除普通成员'},
  {area:'活动',key:'activity.stats',section:'activity.stats',label:'活动统计'},
  {area:'活动',key:'activity.list',section:'activity.list',label:'场次详情'},
  {area:'活动',key:'activity.roster',section:'activity.roster',label:'报名与到场'},
  {area:'活动',key:'activity.moderate',section:'activity.moderate',label:'下架与恢复'},
  {area:'活动',key:'activity.feedback',section:'activity.feedback',label:'评论处置'},
  {area:'活动',key:'activity.feedback',section:'reviews',label:'点评处置'},
  {area:'商友圈',key:'circle.stats',section:'circle.stats',label:'内容统计'},
  {area:'商友圈',key:'circle.list',section:'circle.list',label:'内容列表'},
  {area:'商友圈',key:'circle.review',section:'circle.review',label:'内容审核'},
  {area:'商友圈',key:'circle.moderate',section:'circle.moderate',label:'违规处置'},
  {area:'会费',key:'fees.follow',section:'fees.follow',label:'会费跟进'},
  {area:'会费',key:'fees.review',section:'fees.review',label:'收费入会审核'},
  {area:'会费',key:'fees.ledger',section:'fees.ledger',label:'金额明细'},
  {area:'会费',key:'fees.settings',section:'fees.settings',label:'会费与收款'},
]

export type OfficePage = 'chair'|'ops'|'members'|'activity'|'circle'|'fees'|'titles'|'admins'|'settings'|'service'
type Item = { key:OfficePage; label:string; area?:string }
type BoardArea = OfficeTypes['BoardInput']['area']

// Use the same authorization rules for the landing page, sidebar and topic bar.
export function boardTabs(permissions:string[], chair:boolean) {
  const items:{ key:BoardArea; label:string }[]=[]
  if (!permissions.includes('board.entry')) return items
  const can=(key:string)=>permissions.includes(key)
  function add(key:BoardArea,label:string) { items.push({key,label}) }
  if (can('board.summary')) add('overview',chair?'经营总览':'运营总览')
  if (!chair && can('board.tasks')) add('tasks','工作待办')
  if (can('members.stats') || (!chair && (can('members.rank') || can('members.links')))) add('growth','会员发展')
  if (chair && can('members.rank')) add('rank','会员发展贡献榜')
  if (can('members.active')) add('active','会员活跃')
  if (can('activity.stats')) add('activity','活动运营')
  if (can('circle.stats')) add('circle','商友圈运营')
  if (can('fees.ledger') || can('fees.follow')) add('fees',chair?'会费分析':'会费跟进')
  if (chair) add('service','社群服务概况')
  return items
}
export function officeRole(row:OfficeTypes['OfficeSummaryDto']) {
  if (row.owner) return '负责人 · 会长管理员'
  return { chair:'会长管理员', operator:'运营管理员', assistant:'助理管理员' }[row.role]
}
export function officeMenu(row:OfficeTypes['OfficeSummaryDto']) {
  const can = (key:string) => row.permissions.includes(key)
  const chair = row.role === 'chair'
  if (row.restriction?.status === '已归档') {
    const items: Item[] = chair ? [{ key:'service', label:'套餐与订阅' }] : []
    return items.length ? [{ label:'社群管理', items }] : []
  }
  const boards:Item[] = [], daily:Item[] = [], settings:Item[] = []
  if (chair && can('board.entry')) boards.push({ key:'chair', label:'会长看板' })
  if (boardTabs(row.permissions,false).length) boards.push({ key:'ops', label:'运营看板' })
  for (const [key,area] of [['members','会员'],['activity','活动'],['circle','商友圈'],['fees','会费']] as const) {
    if ((key === 'members' && (can('members.join') || can('fees.review'))) || tabs.some(t => t.area === area && can(t.key))) {
      daily.push({ key, area, label:area+'管理' })
    }
  }
  if (chair || can('members.title')) settings.push({ key:'titles', label:'职务管理' })
  if (chair) settings.push({ key:'admins', label:'管理员与权限' })
  if (row.owner) settings.push({ key:'settings', label:'社群设置' })
  if (chair) settings.push({ key:'service', label:'套餐与订阅' })
  return [
    {label:'数据看板',items:boards},
    {label:'日常管理',items:daily},
    {label:'社群管理',items:settings},
  ].filter(group=>group.items.length)
}
