import { fail } from '../flow/common.js'
export const periods=['today','yesterday','week','rolling','month','last','quarter','year','custom'] as const
export type Period=typeof periods[number]
export const day=86400000
const shift=8*3600000
export const localDate=(t:number)=>new Date(t+shift).toISOString().slice(0,10)
export const midnight=(t:number)=>Math.floor((t+shift)/day)*day-shift
export const displayTime=(t:number)=>new Date(t+shift).toISOString().slice(0,19).replace('T',' ')
export const dbTime=(t:number)=>new Date(t).toISOString().slice(0,23).replace('T',' ')
export type Span={start:number;end:number}
function date(value?:string) {
  const t=Date.parse(value+'T00:00:00+08:00')
  if (!value || !Number.isFinite(t) || t<0 || localDate(t)!==value) return fail('BOARD_DATE','请选择有效日期',400)
  return t
}
function monthStart(t:number,offset:number) {
  const d=new Date(t+shift)
  return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+offset,1)-shift
}
function move(t:number,n:number) {
  const start=monthStart(t,n)
  return Math.min(start+midnight(t)-monthStart(t,0),monthStart(t,n+1)-day)+t-midnight(t)
}
// End is exclusive. Shift the final included millisecond, including on leap days.
export function ranges(period:Period,now:number,from?:string,to?:string) {
  const today=midnight(now),month=new Date(now+shift).getUTCMonth()
  let start=today,end=now+1,months=0
  switch(period) {
    case 'today':break
    case 'yesterday':start-=day;end=today;break
    case 'week':start-=6*day;break
    case 'rolling':start-=29*day;break
    case 'month':months=1;start=monthStart(today,0);break
    case 'last':months=1;start=monthStart(today,-1);end=monthStart(today,0);break
    case 'quarter':months=3;start=monthStart(today,-(month%3));break
    case 'year':months=12;start=monthStart(today,-month);break
    case 'custom': {
      start=date(from)
      const last=date(to)
      if(last<start || last>today) return fail('BOARD_RANGE','结束日期须在开始日期和今天之间',400)
      end=Math.min(end,last+day)
    }
  }
  const distance=midnight(end-1)+day-start
  const shifted=(n:number)=>({start:move(start,n),end:period==='last'?move(end,n):move(end-1,n)+1})
  return {current:{start,end},previous:months?shifted(-months):{start:start-distance,end:end-distance},annual:shifted(-12)}
}
export function comparison(value:number|null,base:number|null) {
  if(value===null || base===null) return '—'
  if(base===0) return value===0?'无变化':value>0?'新增':'减少'
  const change=(value-base)/Math.abs(base)*100
  return (change>0?'+':'')+change.toFixed(1)+'%'
}
