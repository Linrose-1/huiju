import type { OfficeTypes } from '../../services/office'

type Metric = OfficeTypes['BoardMetric']
const overviewMetrics = [
  { source:'首次加入', area:'growth', permission:'members.stats' },
  { source:'首次在册', area:'growth', permission:'members.stats' },
  { source:'活跃会员', area:'active', permission:'members.active', icon:'bolt' },
  { source:'发布场次', area:'activity', permission:'activity.stats', icon:'announce' },
  { source:'成功报名人数', area:'activity', permission:'activity.stats' },
  { source:'综合到场率', area:'activity', permission:'activity.stats' },
  { source:'有效发帖', area:'circle', permission:'circle.stats' },
  { source:'已核对实收（元）', area:'fees', permission:'fees.ledger', icon:'coins' },
] as const

// Retain the server's precision, including trailing cents on non-integer amounts.
function amount(value:string) {
  if (!/^\d+(\.\d+)?$/.test(value)) return value
  return '¥'+value.replace(/\.00$/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export function coreMetrics(metrics:Metric[],permissions?:string[]) {
  return overviewMetrics.flatMap(def=>{
    if (permissions ? !permissions.includes(def.permission) : !('icon' in def)) return []
    const metric=metrics.find(m=>m.label===def.source && m.area===def.area)
    if (!metric) return []
    return [{
      ...metric, area:def.area, source:def.source, icon:'icon' in def ? def.icon : undefined,
      label:def.area==='fees'?'会费实收':def.source,
      value:def.area==='fees'?amount(metric.value):metric.value,
    }]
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

export function trendPoints(points:OfficeTypes['BoardPoint'][],maxTicks=5) {
  const peak=points.reduce((max,p)=>Math.max(max,p.value),1)
  const scale=10**Math.floor(Math.log10(peak/4))
  const step=Math.max(1,Math.ceil(peak/4/scale)*scale)
  const ticks=Math.min(maxTicks,points.length)
  const marks=Array.from({length:ticks},(_,i)=>Math.round(i*(points.length-1)/Math.max(ticks-1,1)))
  const line=points.map((p,i)=>({
    ...p,x:points.length===1 ? 300 : i*600/(points.length-1),y:160-p.value*40/step,
    tick:marks.includes(i),date:p.label.slice(5).replace('-','/'),
  }))
  return {line,levels:[step*4,step*3,step*2,step,0],coords:line.map(p=>p.x+','+p.y).join(' ')}
}
