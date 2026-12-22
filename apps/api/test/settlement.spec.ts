import 'reflect-metadata'
import { createCipheriv,generateKeyPairSync,randomBytes,randomUUID,sign,verify } from 'node:crypto'
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import { WechatPay } from '../src/communities/wechat-pay.js'
import { allocation } from '../src/communities/settlement.js'
import type { PlanQuote } from '../src/communities/subscription-dto.js'

const pair=()=>generateKeyPairSync('rsa',{modulusLength:2048})
const merchant=pair(),platform=pair()
const secret=randomBytes(16).toString('hex')
const appid='test-only',mchid='test-merchant',id=randomUUID(),trade=id.replaceAll('-','')
const gateway=new WechatPay()
const stamp=String(Math.floor(Date.now()/1000))
function headers(body:string) {
  return {'wechatpay-nonce':'test','wechatpay-serial':'test-id','wechatpay-timestamp':stamp,
    'wechatpay-signature':sign('sha256',Buffer.from([stamp,'test',body,''].join('\n')),platform.privateKey).toString('base64')}
}
function stub(value:object) {
  const body=JSON.stringify(value)
  vi.stubGlobal('fetch',vi.fn(async()=>new globalThis.Response(body,{headers:headers(body)})))
}
beforeEach(()=>{
  vi.stubEnv('WECHAT_MINIAPP_APP_ID',appid).stubEnv('WECHAT_PAY_MCH_ID',mchid).stubEnv('WECHAT_PAY_V3_SECRET',secret)
    .stubEnv('WECHAT_PAY_PUBLIC_ID','test-id').stubEnv('WECHAT_PAY_SERIAL','serial')
    .stubEnv('WECHAT_PAY_PUBLIC_KEY',String(platform.publicKey.export({type:'spki',format:'pem'})))
    .stubEnv('WECHAT_PAY_KEY',String(merchant.privateKey.export({type:'pkcs8',format:'pem'})))
    .stubEnv('WECHAT_PAY_NOTIFY','https://example.invalid/notify')
})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})

describe('subscription merchant adapter, no network',()=>{
  it('binds a verified prepayment to the mini program and checks the merchant and order on lookup',async()=>{
    stub({prepay_id:'test'})
    const p=await gateway.prepay(id,900,'sandbox')
    expect(verify('sha256',Buffer.from([appid,p.timeStamp,p.nonceStr,'prepay_id=test',''].join('\n')),merchant.publicKey,Buffer.from(p.paySign,'base64'))).toBe(true)
    const data={appid,mchid,out_trade_no:trade,trade_state:'SUCCESS',transaction_id:'fixture',amount:{total:900,currency:'CNY'},payer:{openid:'sandbox'}}
    stub(data)
    expect(await gateway.lookup(id)).toEqual({received:900,receipt:'fixture',payer:'sandbox'})
    stub({...data,mchid:'other'})
    await expect(gateway.lookup(id)).rejects.toThrow()
    stub(data)
    await expect(gateway.lookup(randomUUID())).rejects.toThrow()
  })
  it('never marks another refund or a different amount as settled',async()=>{
    const result={transaction_id:'fixture',out_refund_no:trade,status:'SUCCESS',amount:{total:900,refund:300,currency:'CNY'},refund_id:'ref'}
    stub(result)
    expect((await gateway.refund(id,'fixture',900,300,true)).status).toBe('SUCCESS')
    await expect(gateway.refund(id,'fixture',900,301,false)).rejects.toThrow()
    await expect(gateway.refund(randomUUID(),'fixture',900,300,false)).rejects.toThrow()
  })
  it.each([true,false])('accepts authenticated notification as a query signal, refund=%s',refund=>{
    const nonce=randomBytes(6).toString('hex')
    const cipher=createCipheriv('aes-256-gcm',Buffer.from(secret),nonce)
    cipher.setAAD(Buffer.from('resource'))
    const event={appid,mchid,out_trade_no:trade,out_refund_no:refund?trade:undefined}
    const ciphertext=Buffer.concat([cipher.update(JSON.stringify(event)),cipher.final(),cipher.getAuthTag()]).toString('base64')
    const body=JSON.stringify({resource:{ciphertext,nonce,algorithm:'AEAD_AES_256_GCM',associated_data:'resource'}})
    const signed=headers(body)
    expect(gateway.notification(body,signed)).toEqual({id,refund})
    expect(()=>gateway.notification(body+' ',signed)).toThrow()
    expect(()=>gateway.notification(body,{...signed,'wechatpay-timestamp':'0'})).toThrow()
  })
})
it('gift days have zero plan value while separately paid seats retain their own remaining value',()=>{
  const q:PlanQuote={start:'2026-04-21',paidEnd:'2026-05-20',end:'2026-05-30',action:'buy',seatsFee:0,
    base:10,quantity:0,extra:0,gift:10,price:3000,total:3000,discount:0,unit:400,duration:40,billed:40,months:1,
    name:'测试',tier:0,version:1,id,fingerprint:'fixture'}
  expect(allocation(q,q,3000,'2026-05-21').amount).toBe(0)
  expect(allocation({...q,seatsFee:400},q,3400,'2026-05-21').amount).toBe(90)
})
