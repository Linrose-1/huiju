import { Injectable } from '@nestjs/common'
import { createDecipheriv,randomBytes,sign,verify } from 'node:crypto'
import { fail } from '../flow/common.js'

const unavailable=():never=>fail('WECHAT_PAY_UNAVAILABLE','微信支付暂不可用，已有交易请查原单，勿重复付款',503)
const invalid=():never=>fail('WECHAT_PAY_INVALID','微信交易信息未通过核验',400)
const nonce=()=>randomBytes(16).toString('hex')
const now=()=>String(Math.floor(Date.now()/1000))
const number=(id:string)=>id.replaceAll('-','')
const refundPath='/v3/refund/domestic/refunds'
type Result={appid?:string;mchid?:string;prepay_id?:string;out_trade_no?:string;transaction_id?:string;trade_state?:string;
  payer?:{openid:string};amount?:{total:number;refund?:number;currency?:string};status?:string;out_refund_no?:string;
  refund_id?:string;success_time?:string;code?:string}

@Injectable()
export class WechatPay {
  get appId(){return process.env.WECHAT_MINIAPP_APP_ID}
  private config() {
    const {WECHAT_PAY_MCH_ID:mch,WECHAT_PAY_SERIAL:serial,WECHAT_PAY_KEY:privateKey,WECHAT_PAY_PUBLIC_ID:publicId,
      WECHAT_PAY_PUBLIC_KEY:publicKey,WECHAT_PAY_V3_SECRET:secret,WECHAT_PAY_NOTIFY:notify}=process.env
    if(!mch || !serial || !this.appId || !privateKey || !publicId || !publicKey || !secret || Buffer.byteLength(secret)!==32 ||
      !notify?.startsWith('https://')) return unavailable()
    return {mch,serial,appId:this.appId,privateKey:privateKey.replaceAll('\\n','\n'),publicKey:publicKey.replaceAll('\\n','\n'),publicId,secret,notify}
  }
  ready(){this.config()}
  private signature(message:string) {
    return sign('RSA-SHA256',Buffer.from(message),this.config().privateKey).toString('base64')
  }
  private verify(body:string,get:(key:string)=>string|null|undefined) {
    const timestamp=get('wechatpay-timestamp'),salt=get('wechatpay-nonce'),signature=get('wechatpay-signature')
    const {publicId,publicKey}=this.config()
    if(!timestamp || !/^\d+$/.test(timestamp) || Math.abs(Number(timestamp)-Number(now()))>300 || !salt || !signature ||
      get('wechatpay-serial')!==publicId ||
      !verify('RSA-SHA256',Buffer.from([timestamp,salt,body,''].join('\n')),publicKey,Buffer.from(signature,'base64'))) return invalid()
  }
  notification(body:string,headers:Record<string,string>) {
    this.verify(body,key=>headers[key])
    const {resource}=JSON.parse(body)
    if(resource?.algorithm!=='AEAD_AES_256_GCM') return invalid()
    const data=Buffer.from(resource.ciphertext,'base64')
    const decipher=createDecipheriv('aes-256-gcm',Buffer.from(this.config().secret),resource.nonce)
    decipher.setAuthTag(data.subarray(-16))
    decipher.setAAD(Buffer.from(resource.associated_data??''))
    const transaction=JSON.parse(Buffer.concat([decipher.update(data.subarray(0,-16)),decipher.final()]).toString())
    const refund=transaction.out_refund_no!==undefined
    const id=refund?transaction.out_refund_no:transaction.out_trade_no
    if(transaction.mchid!==this.config().mch || (!refund && transaction.appid!==this.appId) || !/^[0-9a-f]{32}$/.test(id)) return invalid()
    return {refund,id:String(id).replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/,'$1-$2-$3-$4-$5')}
  }
  private async send(path:string,payload?:object):Promise<Result> {
    const {mch,serial}=this.config()
    const method=payload?'POST':'GET',body=payload?JSON.stringify(payload):'',salt=nonce(),timestamp=now()
    try {
      const signature=this.signature([method,path,timestamp,salt,body,''].join('\n'))
      const authorization='WECHATPAY2-SHA256-RSA2048 mchid="'+mch+'",nonce_str="'+salt+'",timestamp="'+timestamp+'",serial_no="'+serial+'",signature="'+signature+'"'
      const response=await fetch('https://api.mch.weixin.qq.com'+path,{method,signal:AbortSignal.timeout(8000),redirect:'error',
        headers:{Authorization:authorization,Accept:'application/json','Content-Type':'application/json'},body:body||undefined})
      const raw=await response.text()
      this.verify(raw,key=>response.headers.get(key))
      const result:Result=JSON.parse(raw)
      if(!response.ok && !(response.status===404 && result.code==='RESOURCE_NOT_EXISTS')) return unavailable()
      return result
    } catch {return unavailable()}
  }
  async prepay(id:string,total:number,openid:string) {
    const {mch,appId,notify}=this.config()
    const response=await this.send('/v3/pay/transactions/jsapi',{appid:appId,mchid:mch,description:'有聚点社群订阅',
      out_trade_no:number(id),notify_url:notify,amount:{total,currency:'CNY'},payer:{openid}})
    if(!response.prepay_id) return unavailable()
    const timeStamp=now(),nonceStr=nonce(),pkg='prepay_id='+response.prepay_id
    return {timeStamp,nonceStr,package:pkg,paySign:this.signature([appId,timeStamp,nonceStr,pkg,''].join('\n'))}
  }
  async lookup(id:string) {
    const {mch,appId}=this.config()
    const r=await this.send('/v3/pay/transactions/out-trade-no/'+number(id)+'?mchid='+mch)
    if(r.mchid!==mch || r.appid!==appId || r.out_trade_no!==number(id)) return invalid()
    if(r.trade_state!=='SUCCESS') return {closed:['CLOSED','REVOKED','PAYERROR'].includes(r.trade_state??'')}
    if(!r.transaction_id || !r.payer?.openid || r.amount?.currency!=='CNY' || !Number.isSafeInteger(r.amount.total) || r.amount.total<=0) return invalid()
    return {receipt:r.transaction_id,received:r.amount.total,payer:r.payer.openid}
  }
  async refund(request:string,receipt:string,total:number,refund:number,submit:boolean) {
    const key=number(request)
    const r=submit?await this.send(refundPath,{transaction_id:receipt,out_refund_no:key,notify_url:this.config().notify,amount:{total,refund,currency:'CNY'}}):
      await this.send(refundPath+'/'+key)
    if(!submit && r.code==='RESOURCE_NOT_EXISTS') return {status:'missing'}
    if(r.transaction_id!==receipt || r.out_refund_no!==key || r.amount?.total!==total || r.amount.refund!==refund ||
      r.amount.currency!=='CNY' || !r.refund_id) return invalid()
    return {status:r.status,receipt:r.refund_id}
  }
}
