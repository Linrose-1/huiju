import { Body,Controller,Headers,Header,HttpCode,Post,Param } from '@nestjs/common'
import { ApiBearerAuth,ApiOkResponse,ApiTags } from '@nestjs/swagger'
import { eq } from 'drizzle-orm'
import { offices } from '../database/schema/community-office.js'
import { FlowDatabase,fail } from '../flow/common.js'
import { deskToken,OfficeAccount } from './account.js'
import { authority,denied } from './rights.js'
import { record } from './common.js'
import { BoardInput,BoardResult,type Area } from './board-dto.js'
import { ranges,localDate,midnight,displayTime,comparison } from './board-period.js'
import { labels,totals,format } from './board-metrics.js'
import { detailPage,detailTables } from './board-details.js'
import { distribution,live } from './board-live.js'
import { capacity,reminders,serviceDeadline } from './subscription-pricing.js'
import { periods } from './subscription-state.js'
import { trend } from './board-daily.js'
import { workbook } from './board-file.js'

const needs:Record<Area,string[]>={
  overview:['board.summary'],tasks:['board.tasks'],growth:['members.stats','members.rank','members.links'],rank:['members.rank'],
  active:['members.active'],activity:['activity.stats'],circle:['circle.stats'],fees:['fees.ledger','fees.follow'],service:[],
}
const core=['added','enrolled','active','published','signed','rate','posts','received']
const series:Record<Area,string[]>={overview:['added','active','signed','posts'],tasks:[],growth:['added','enrolled'],rank:['invited'],
  active:['active'],activity:['published','signed','checkins'],circle:['posts','interactions'],fees:['received'],service:[]}

@ApiTags('office') @ApiBearerAuth()
@Controller('office/communities/:id')
export class BoardController {
  constructor(private readonly db:FlowDatabase,private readonly accounts:OfficeAccount) {}
  @Post('board') @HttpCode(200) @Header('Cache-Control','private, no-store') @ApiOkResponse({type:BoardResult})
  async query(@Param('id') id:string,@Body() input:BoardInput,@Headers('authorization') header?:string) {
    const actor=await this.accounts.actor(header)
    const {area,board,mode,detail}=input
    const download=mode==='image'||mode==='excel'
    if(download && !deskToken(header)) return denied()
    if(!!detail!==!!(download||mode==='rows')) return fail('BOARD_DETAIL','请选择可用的明细类型')
    return this.db.db.transaction(async tx=>{
      const grant=await authority(tx,id,actor,'board.entry')
      const can=(key:string)=>grant.permissions.includes(key)
      if(board==='chair' && grant.role!=='chair') return denied()
      if(board==='ops' && (area==='service' || area==='rank')) return denied()
      if(board==='chair' && area==='tasks') return denied()
      if(area!=='service' && !needs[area].some(can)) return denied()
      const now=Date.now()
      const asOf=detail?input.asOf??now:now
      if(asOf>now || asOf<now-24*3600000) return fail('BOARD_STALE','统计截止时点已失效，请刷新看板',409)
      const {current,previous,annual}=ranges(input.period,asOf,input.from,input.to)
      const view:BoardResult={asOf,range:localDate(current.start)+' 至 '+localDate(current.end-1),updated:displayTime(asOf),
        current:[],tasks:[],metrics:[],charts:[],details:[],notes:[],columns:[],rows:[],hasMore:false}
      const tables=detailTables(id,input,current,can)
      if(detail) {
        await detailPage(tx,tables.get(detail),input,view,can)
        if(download) {
          await record(tx,{memberId:actor},'data.export',{area,detail,mode,range:view.range,columns:view.columns,count:view.rows.length},id)
          if(mode==='excel') {view.file=await workbook(view.columns,view.rows.map(r=>r.cells));view.rows=[]}
        }
        return view
      }
      await live(tx,id,area,can,(area==='tasks'||area==='overview') && can('board.tasks'),view)
      if(area==='overview' && board==='chair') {
        const s=await periods(tx,id)
        view.current.push({label:'服务状态',value:s.status,area:'service'})
        if (s.current) view.current.push({label:'服务到期',value:s.current.end,area:'service'})
        const deadline=serviceDeadline(s)
        if (deadline) view.current.push({...deadline,area:'service'})
        if (s.current && !s.until) {
          const limit = capacity(s.current)
          view.current.push(
            {label:'剩余名额',value:String(Math.max(0,limit-s.used)),area:'service'},
            {label:'名额上限',value:String(limit),area:'service'},
          )
        }
        const notices=reminders(s,s.grace,grant.owner)
        for(const label of notices) view.current.push({label,value:'查看订阅',area:'service'})
      }
      if(mode==='pulse') return view
      for(const [key,t] of tables) view.details.push({key,label:t.label,downloadable:!!t.download && can(t.download)})
      if(area==='service') return view
      if(area==='tasks') return view
      if(area==='fees') view.notes.push('未缴、到期和续费暂无记录来源。申请或上传凭证不计实收，线下核对通过后按通过日计算。')
      if(area==='growth' && can('members.stats')) {
        await distribution(tx,id,view)
        view.notes.push('仅计首次确认加入与首次认定，重入只影响净增。首次访问与完善资料暂无可归属本社群的独立记录。')
      }
      if(area==='active') view.notes.push('活跃按社群内浏览、报名、到场、发起、评论和点评去重。期末连续入群满 30 天且近 30 天无参与，其中无浏览为完全沉默。')
      if(area==='activity') view.notes.push('到场率按本期结束且未取消的场次合并计算。当前报名与到场不受日期影响。取消报名保留历史报名次数。')
      if(area==='rank') view.notes.push('按本期直接邀请加入人数排名，同数并列。转化率只看本期受邀加入者在截止前首次在册的比例。')
      const [office]=await tx.select({created:offices.createdAt}).from(offices).where(eq(offices.communityId,id))
      if(!office) return denied()
      const sourceStart=office.created.getTime()
      const data=await totals(tx,id,current,area,can)
      const prior=previous.start>=sourceStart?await totals(tx,id,previous,area,can):{}
      const year=annual.start>=sourceStart?await totals(tx,id,annual,area,can):{}
      for(const [key,label,topic,link] of labels) {
        if(!(key in data) || (area==='overview' && !core.includes(key))) continue
        if(area==='rank' && !['invited','developed','conversion'].includes(key)) continue
        const value=current.end<=sourceStart?null:data[key]??null
        view.metrics.push({label,value:format(key,value),detail:link && tables.has(link)?link:undefined,
          area:area==='overview'?topic:undefined,previous:comparison(value,prior[key]??null),annual:comparison(value,year[key]??null)})
      }
      if(area==='overview' && !view.metrics.length) view.notes.push('暂无获授权的统计模块。')
      if(area==='active') {
        view.charts.push({label:'行为分布（人数可重叠）',points:[{label:'浏览',value:data.browsing??0},{label:'参与',value:data.participating??0}]})
      }
      view.notes.push('仅计明确归属本社群的记录。“—”表示缺少可比记录或分母为零。')
      if(current.start<sourceStart) view.notes.push('社群开通于 '+localDate(sourceStart)+'，此前无本社群统计。')
      if(current.end>sourceStart) view.charts.push(...await trend(tx,id,{start:Math.max(current.start,midnight(sourceStart)),end:current.end},
        series[area].filter(key=>key in data)))
      return view
    })
  }
}
