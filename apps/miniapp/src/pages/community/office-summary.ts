import type { OfficeTypes } from '@/services/api/types'
type View = OfficeTypes['BoardResult']
export function planReminder(view:View) {
  const deadline = view.current.find(row => row.area === 'service' &&
    ['宽限至','保留至','试用至','到期日'].includes(row.label) && /^\d{4}-\d{2}-\d{2}$/.test(row.value))
  if (deadline) return deadline.label === '到期日' ? deadline.value + ' 到期' : deadline.label + ' ' + deadline.value
  return view.current.some(row => row.area === 'service' && row.label === '服务状态' && row.value === '已归档') ? '已归档' : ''
}
export function money(raw:string) {
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return raw
  const [whole,part] = raw.split('.')
  return '¥'+whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')+(part && part!=='00'?'.'+part:'')
}
// The API omits unauthorized metrics. Do not turn their absence into a zero.
export function summaryTiles(view:View, chair:boolean) {
  const cards:{label:string;value:string}[]=[]
  function add(name:string, label:string, source=view.metrics, amount=false) {
    const metric=source.find(item=>item.label===name)
    if(metric) cards.push({label,value:amount?money(metric.value):metric.value})
  }
  if(chair) add('正式在册','当前在册',view.current)
  else add('首次加入','新增成员')
  add('活跃会员','活跃人数')
  if(chair) add('已核对实收（元）','会费实收',view.metrics,true)
  else add('成功报名人数','活动报名')
  return cards
}
