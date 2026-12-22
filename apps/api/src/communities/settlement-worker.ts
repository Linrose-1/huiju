import { Injectable,Logger,type OnModuleDestroy } from '@nestjs/common'
import { and,eq,lte,sql } from 'drizzle-orm'
import { FlowDatabase } from '../flow/common.js'
import { orders,refunds } from '../database/schema/subscriptions.js'
import { displayTime } from './board-period.js'
import { record } from './common.js'
import { lockOffice } from './handover.js'
import { collect } from './collection.js'
import { WechatPay } from './wechat-pay.js'

const later=()=>sql`DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 120 SECOND)`
@Injectable()
export class SettlementWorker implements OnModuleDestroy {
  private timer?:ReturnType<typeof setTimeout>
  private stopped=false
  constructor(private readonly database:FlowDatabase,private readonly pay:WechatPay){}
  start() {
    const schedule=()=>{
      if(this.stopped) return
      this.timer=setTimeout(async()=>{
        try {await this.poll()} catch {Logger.warn('订阅交易查询延后重试')}
        finally {schedule()}
      },15000)
      this.timer.unref()
    }
    schedule()
  }
  onModuleDestroy(){this.stopped=true;clearTimeout(this.timer)}
  async poll() {
    const db=this.database.db
    const payments=await db.select({id:orders.id}).from(orders).where(lte(orders.poll,sql`UTC_TIMESTAMP(3)`)).orderBy(orders.poll).limit(12)
    const lines=await db.select({id:refunds.id}).from(refunds).where(lte(refunds.poll,sql`UTC_TIMESTAMP(3)`)).orderBy(refunds.poll).limit(12)
    const tasks=[...payments.map(o=>()=>this.query(o.id)),...lines.map(l=>()=>this.process(l.id))]
    for(let i=0;i<tasks.length;i+=4) {
      await Promise.all(tasks.slice(i,i+4).map(fn=>fn().catch(()=>Logger.warn('等待微信交易核对，未确认成功'))))
    }
  }
  async refundNotice(request:string) {
    // Signatures authenticate the signal. Only a matching merchant lookup can change the ledger.
    await this.database.db.update(refunds).set({poll:sql`UTC_TIMESTAMP(3)`})
      .where(and(eq(refunds.request,request),eq(refunds.state,'processing')))
  }
  async query(id:string) {
    const db=this.database.db
    const [o]=await db.select().from(orders).where(eq(orders.id,id))
    if(!o || o.channel!=='wechat' || o.receipt || !o.payer) return
    await db.update(orders).set({poll:later()}).where(and(eq(orders.id,id),eq(orders.state,o.state)))
    const result=await this.pay.lookup(id)
    await db.transaction(async tx=>{
      await lockOffice(tx,o.communityId,true)
      const [row]=await tx.select().from(orders).where(eq(orders.id,id)).for('update')
      if(row.receipt) return
      if(result.receipt) await collect(tx,row,result.receipt,result.received,result.payer)
      else if(result.closed) await tx.update(orders).set({state:'closed',poll:null}).where(eq(orders.id,id))
    })
  }
  async process(id:string) {
    const db=this.database.db
    // Claim before sending. A crash, timeout or lost reply always resumes by querying the same refund number.
    const task=await db.transaction(async tx=>{
      const [row]=await tx.select({l:refunds,o:orders}).from(refunds).innerJoin(orders,eq(orders.id,refunds.orderId))
        .where(and(eq(refunds.id,id),lte(refunds.poll,sql`UTC_TIMESTAMP(3)`))).for('update')
      if(!row || row.o.channel!=='wechat' || !['due','processing'].includes(row.l.state)) return
      await tx.update(refunds).set({state:'processing',poll:later()}).where(eq(refunds.id,id))
      await record(tx,{adminId:undefined},'refund.'+(row.l.state==='due'?'send':'query'),{id,request:row.l.request},row.o.communityId)
      return row
    })
    if(!task) return
    const {l,o}=task
    const r=await this.pay.refund(l.request,o.receipt!,o.received!,l.part.amount,l.state==='due')
    await db.transaction(async tx=>{
      const [current]=await tx.select().from(refunds).where(eq(refunds.id,id)).for('update')
      if(current.state!=='processing'||current.request!==l.request) return
      const success=r.status==='SUCCESS',failed=r.status==='CLOSED'
      await tx.update(refunds).set({state:success?'done':failed?'failed':r.status==='missing'?'due':'processing',
        receipt:success?r.receipt:null,paidAt:success?displayTime(Date.now()):null,poll:success||failed?null:later(),
        note:failed?'原退款已关闭':r.status==='ABNORMAL'?'渠道异常，需核查原单':null}).where(eq(refunds.id,id))
      await record(tx,{adminId:undefined},'refund.result',{id,request:l.request,status:r.status,receipt:r.receipt},o.communityId)
    })
  }
}
