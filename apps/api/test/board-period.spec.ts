import { describe,expect,it } from 'vitest'
import { comparison,displayTime,ranges,type Period,type Span } from '../src/communities/board-period.js'
const now=Date.parse('2026-12-21T14:36:01+08:00')
const pair=(r:Span)=>[displayTime(r.start),displayTime(r.end-1)]
describe('Beijing community board periods',()=>{
  it.each<[Period,string,string]>([
    ['today','2026-12-21','2026-12-20'],['yesterday','2026-12-20','2026-12-19'],
    ['week','2026-12-15','2026-12-08'],['rolling','2026-11-22','2026-10-23'],
    ['month','2026-12-01','2026-11-01'],['last','2026-11-01','2026-10-01'],
    ['quarter','2026-10-01','2026-07-01'],['year','2026-01-01','2025-01-01'],
    ['custom','2026-12-16','2026-12-10'],
  ])('%s uses an inclusive start and equal progress',(key,start,previous)=>{
    const r=ranges(key,now,'2026-12-16','2026-12-21')
    expect(displayTime(r.current.start)).toBe(start+' 00:00:00')
    expect(displayTime(r.previous.start)).toBe(previous+' 00:00:00')
    if(!['last','yesterday'].includes(key)) for(const span of [r.current,r.previous,r.annual]) expect(displayTime(span.end-1)).toContain('14:36:01')
  })
  it('covers entire closed months and clamps leap days',()=>{
    expect(pair(ranges('last',now).previous)).toEqual(['2026-10-01 00:00:00','2026-10-31 23:59:59'])
    expect(pair(ranges('month',Date.parse('2024-03-31T19:15:00+08:00')).previous)).toEqual(['2024-02-01 00:00:00','2024-02-29 19:15:00'])
    expect(pair(ranges('today',Date.parse('2024-02-29T00:00:00+08:00')).annual)).toEqual(['2023-02-28 00:00:00','2023-02-28 00:00:00'])
  })
  it('rejects impossible or future intervals',()=>{
    for(const from of ['2026-02-29','2026-12-22','2026-04-31']) expect(()=>ranges('custom',now,from,'2026-12-21')).toThrow()
  })
  it('distinguishes no denominator from an observed zero',()=>{
    expect([comparison(1,null),comparison(null,1),comparison(0,0),comparison(1,0),comparison(0,2)]).toEqual(['—','—','无变化','新增','-100.0%'])
  })
})
