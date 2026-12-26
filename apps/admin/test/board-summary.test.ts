import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import type { OfficeTypes } from '../src/services/office'
import ChairSummary from '../src/modules/communities/ChairSummary.vue'
import OpsSummary from '../src/modules/communities/OpsSummary.vue'
import { trendPoints } from '../src/modules/communities/chair-summary'

const view:OfficeTypes['BoardResult']={
  asOf:1,updated:'2026-12-25 10:30:00',range:'2026-12-19 至 2026-12-25',
  current:[
    {label:'社群成员',value:'248'},{label:'正式在册',value:'186'},{label:'普通成员',value:'62'},
    {label:'剩余名额',value:'14'},{label:'名额上限',value:'200'},
    {label:'服务状态',value:'付费使用中'},{label:'服务到期',value:'2027-01-15'},
  ],
  tasks:[
    {key:'members.join',count:0,label:'待审核入群'},{key:'members.free',count:2,label:'免费入会审核'},
    {key:'fees.review',count:1,label:'缴费凭证核对'},{key:'activity.list',count:2,label:'即将开始'},
  ],
  metrics:[
    {label:'首次加入',area:'growth',value:'16',previous:'新增'},
    {label:'首次在册',area:'growth',value:'9',previous:'+25.0%'},
    {label:'活跃会员',area:'active',value:'96',previous:'+20.0%',annual:'-2.5%'},
    {label:'发布场次',area:'activity',value:'3',previous:'无变化'},
    {label:'成功报名人数',area:'activity',value:'42',previous:'—'},
    {label:'综合到场率',area:'activity',value:'87.5%',previous:'+4.5%'},
    {label:'有效发帖',area:'circle',value:'18',previous:'+50.0%'},
    {label:'已核对实收（元）',area:'fees',value:'12700.50',previous:'+12.5%'},
  ],
  charts:[{label:'活跃会员',points:[{label:'2026-12-25',value:0}]}],
  details:[],notes:[],columns:[],rows:[],hasMore:false,
}
const ops=(...permissions:string[])=>renderToString(h(OpsSummary,{view,period:'week',permissions:['board.entry','board.summary',...permissions]}))
describe('community dashboard summaries',()=>{
  it('presents the chair’s live quota and three queues, separate from the period comparison',async()=>{
    const html=await renderToString(h(ChairSummary,{view,compare:'annual'}))
    for (const label of ['普通成员 62 人','186 / 200','剩余名额 14 人','同比 -2.5%','¥12,700.50','普通入群申请','免费在册申请','缴费凭证核对']) {
      expect(html).toContain(label)
    }
    for (const label of ['24 小时内开始','商友圈内容','+20.0%']) expect(html).not.toContain(label)
  })
  it('shows only authorized queues, distinct from data grants, retaining zeros without inventing post counts',async()=>{
    const html=await ops('board.tasks','members.join','circle.review','fees.follow')
    expect(html).toContain('普通入群申请')
    expect(html).toMatch(/>0<\/strong>/)
    expect(html).toContain('已发布')
    expect(html).toContain('去核查')
    for (const label of ['免费在册申请','缴费凭证核对','24 小时内开始','会员名单','会员名额','会费实收','12,700','每日活跃人数','正式在册']) expect(html).not.toContain(label)
    expect(html).toContain('暂无获授权的统计模块')
  })
  it('hides the member list, amount, and unassigned queues even if a prior response had data',async()=>{
    const html=await ops('members.stats','activity.stats','members.join','circle.review','fees.follow')
    expect(html).toContain('近 7 天 · 含今天')
    expect(html).toContain('当前成员')
    expect(html).toContain('首次在册')
    expect(html).toContain('87.5%')
    expect(html).toContain('无变化')
    for(const label of ['工作待办','去核查','普通入群申请','活跃会员','每日活跃人数','会员名单','12,700','会费实收','付费使用中','2027-01-15']) expect(html).not.toContain(label)
  })
  it('renders all eight granted metrics and the server comparison without converting percentages to counts',async()=>{
    const html=await ops('members.stats','members.active','members.list','activity.stats','circle.stats','fees.ledger','board.tasks','activity.list')
    for (const label of ['首次加入','首次在册','活跃会员','发布场次','成功报名人数','综合到场率','有效发帖','会费实收','¥12,700.50','+12.5%','24 小时内开始','会员名单','本期仅有 1 天']) expect(html).toContain(label)
    expect(html).not.toContain('社群服务概况')
  })
  it('shows all seven dates at weekly scale, and never invents decimals for small daily headcounts',()=>{
    const week=Array.from({length:7},(_,i)=>({label:'2026-12-'+(19+i),value:i?1:0}))
    const chart=trendPoints(week,7)
    expect(chart.line.every(p=>p.tick)).toBe(true)
    expect(chart.levels).toEqual([4,3,2,1,0])
    expect(trendPoints([{label:'2026-12-25',value:67}],7).levels).toEqual([80,60,40,20,0])
  })
})
