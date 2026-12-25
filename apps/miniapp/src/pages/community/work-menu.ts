import type { OfficeTypes } from '@/services/api/types'

type Section = OfficeTypes['WorkInput']['section']
export type BoardSelection = Pick<OfficeTypes['BoardInput'], 'board' | 'period' | 'area'> & {
  group:string; from:string; to:string; comparing:boolean
}
const workAreas = [
  { area:'会员', icon:'members' },
  { area:'活动', icon:'event' },
  { area:'商友圈', icon:'circle' },
  { area:'会费', icon:'wallet' },
] as const

export const feeTasks = [
  {key:'fees.review',label:'缴费审核',icon:'shield',hint:'核对会员提交的缴费凭证'},
  {key:'fees.follow',label:'会费跟进',icon:'clock',hint:'查看当前收费入会申请的进度'},
  {key:'fees.ledger',label:'会费明细',icon:'wallet',hint:'查看历次申请金额，不代表实际到账'},
] as const

// 点评和评论共用处置权限，但使用不同的列表和操作。
export const dailySections = [
  {area:'活动',key:'activity.list',section:'activity.list',label:'活动列表',icon:'event',hint:'查看活动时间、地点和介绍'},
  {area:'活动',key:'activity.roster',section:'activity.roster',label:'报名与到场',icon:'members',hint:'按场次查看报名名单和到场情况'},
  {area:'活动',key:'activity.moderate',section:'activity.moderate',label:'活动下架与恢复',icon:'shield',hint:'下架违规活动，或恢复活动展示'},
  {area:'活动',key:'activity.feedback',section:'activity.feedback',label:'评论管理',icon:'send',hint:'查看活动评论，隐藏违规内容'},
  {area:'活动',key:'activity.feedback',section:'reviews',label:'点评管理',icon:'edit',hint:'查看活动结束后的点评，隐藏违规内容'},
  {area:'商友圈',key:'circle.list',section:'circle.list',label:'帖子列表',icon:'circle',hint:'查看全部帖子及展示状态'},
  {area:'商友圈',key:'circle.review',section:'circle.review',label:'内容审核',icon:'application',hint:'核查当前展示中的帖子'},
  {area:'商友圈',key:'circle.moderate',section:'circle.moderate',label:'违规处置',icon:'shield',hint:'下架违规帖子，或恢复帖子展示'},
] as const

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
  {area:'商友圈',key:'circle.stats',section:'circle.stats',label:'内容统计'},
  ...dailySections,
  ...feeTasks.map(({key,label})=>({area:'会费',key,section:key,label})),
  {area:'会费',key:'fees.settings',section:'fees.settings',label:'会费设置'},
]

export function workMenu(permissions: string[]) {
  return workAreas.map(item => ({
    ...item,
    links: tabs.filter(tab => tab.area === item.area && permissions.includes(tab.key)),
  })).filter(item => item.links.length || (item.area === '会员' &&
    (permissions.includes('members.join') || permissions.includes('members.title'))))
}

export const reviews = [
  { key:'members.join', name:'入群审核', short:'入群审核', title:'入群审核', hint:'通过后成为普通成员' },
  { key:'members.free', name:'免费在册申请', short:'免费在册审核', title:'免费在册审核', hint:'审核通过后成为正式在册会员' },
  { key:'fees.review', name:'缴费凭证核对', short:'缴费核对', title:'缴费凭证核对', hint:'核对金额和凭证，通过后正式在册' },
] as const
export const reports = [
  {key:'members.stats',label:'会员统计',icon:'members',hint:'查看社群规模和在册情况'},
  {key:'members.active',label:'活跃统计',icon:'sparkle',hint:'查看活跃人数'},
  {key:'members.actions',label:'活跃明细',icon:'clock',hint:'查看成员的参与明细'},
  {key:'members.rank',label:'邀请贡献',icon:'trophy',hint:'查看邀请人数和贡献排名'},
  {key:'members.links',label:'邀请链路',icon:'switch',hint:'查看成员邀请关系'},
]
const lists = ['members.list','members.profile','members.register','members.revoke','members.remove']
export function memberMenu(permissions:string[]) {
  const can=(key:string)=>permissions.includes(key)
  const list = lists.find(can) ?? ''
  const review = reviews.filter(item=>can(item.key))
  const stats = reports.filter(item=>can(item.key))
  const pages=[]
  if(list || can('members.title')) pages.push({key:list?'list':'titles', label:list?'会员名单':'调整职务'})
  if(review.length) pages.push({key:'audits',label:'审核申请'})
  if(stats.length) pages.push({key:'stats',label:'统计与分析'})
  return { list, review, stats, pages }
}

export function officeTitle(panel:string, section:string) {
  const area=panel==='events'?'活动':panel==='posts'?'商友圈':panel==='fees'?'会费':''
  if(area && section) return tabs.find(t=>t.area===area && t.section===section)?.label ?? area+'管理'
  if(panel==='review') return reviews.find(r=>r.key===section)?.title ?? '申请审核'
  if(panel==='analysis') return reports.find(r=>r.key===section)?.label ?? '统计与分析'
  const names:Record<string,string>={
    switch:'切换管理社群', tasks:'当前待办', members:'会员管理', titles:'调整会员职务',
    person:'会员详情', edit:'设置职务', batch:'批量设置职务', board:'社群看板',
    events:'活动管理', posts:'商友圈管理', fees:'会费管理', admins:'管理员与权限',
    settings:'社群设置', plan:'社群服务与套餐', computer:'电脑端管理', handover:'负责人交接',
  }
  return Object.prototype.hasOwnProperty.call(names,panel)?names[panel]!:'社群管理'
}

// A page URL identifies an object, never the authority to view it.
export function canOpenPanel(panel:string, section:string, target:string, row:OfficeTypes['OfficeSummaryDto']) {
  const can=(key:string)=>row.permissions.includes(key)
  const m=memberMenu(row.permissions)
  switch(panel) {
    case 'computer': return row.permissions.length > 0
    case 'members': return m.pages.length>0
    case 'titles': case 'batch': return can('members.title')
    case 'edit': return !!target && can('members.title')
    case 'person': return !!target && lists.includes(section) && can(section)
    case 'analysis': return m.stats.some(r=>r.key===section)
    case 'review': return m.review.some(r=>r.key===section)
    case 'board': return can('board.entry')
    case 'tasks': return can('board.entry') && can('board.tasks')
    case 'admins': return row.role==='chair'
    case 'settings': return row.owner
    case 'plan': return row.role==='chair' && can('board.entry')
    case 'events': case 'posts': case 'fees': {
      const area = panel==='events'?'活动':panel==='posts'?'商友圈':'会费'
      return tabs.some(t=>t.area===area && can(t.key) && (!section || t.section===section))
    }
    default: return false
  }
}
