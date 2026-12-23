import type { OfficeTypes } from '../../services/office'

type Metric = OfficeTypes['BoardMetric']
const overviewMetrics = [
  { source:'活跃会员', label:'活跃人数' },
  { source:'发布场次', label:'活动场次' },
  { source:'已核对实收（元）', label:'会费实收' },
]
export function coreMetrics(metrics:Metric[]) {
  return overviewMetrics.flatMap(({source,label})=>{
    const metric=metrics.find(m=>m.label===source)
    if (!metric) return []
    const amount=metric.value.replace(/\.00$/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    const value=metric.area==='fees' && metric.value!=='—' ? '¥'+amount : metric.value
    return [{...metric,label,value,source}]
  })
}

export function quota(metrics:Metric[]) {
  const get=(name:string)=>metrics.find(metric=>metric.label===name)?.value
  const limit=get('名额上限'),used=get('正式在册')
  const total=limit===undefined ? undefined : Number(limit)
  const over=total!==undefined && used!==undefined ? Math.max(0,Number(used)-total) : 0
  const percent=total && used!==undefined ? Math.min(100,Number(used)*100/total) : 0
  const notices=metrics.filter(m=>m.area==='service' && m.value==='查看订阅')
  return { used,total,percent,remaining:get('剩余名额'),status:get('服务状态'),end:get('服务到期'),over,notices }
}

export function trendPoints(points:OfficeTypes['BoardPoint'][]) {
  const peak=points.reduce((max,p)=>Math.max(max,p.value),1)
  const factor=10**Math.floor(Math.log10(peak))
  const half=Math.max(1,Math.ceil(peak/2/Math.max(1,factor/2))*Math.max(1,factor/2))
  const ticks=Math.min(5,points.length)
  const marks=Array.from({length:ticks},(_,i)=>Math.round(i*(points.length-1)/Math.max(ticks-1,1)))
  const line=points.map((p,i)=>({
    ...p,x:points.length===1 ? 300 : i*600/(points.length-1),y:160-p.value*80/half,
    tick:marks.includes(i),date:p.label.slice(5).replace('-','/'),
  }))
  return {line,levels:[half*2,half,0],coords:line.map(p=>p.x+','+p.y).join(' ')}
}
