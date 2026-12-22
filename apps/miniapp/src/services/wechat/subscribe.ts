import { useSessionStore } from '@/stores/session'
import type { OfficeTypes } from '@/services/api/types'

export async function choosePaymentProof() {
  const session=useSessionStore(),epoch=session.epoch
  const path=await new Promise<string>((resolve,reject)=>uni.chooseImage({
    count:1,sizeType:['compressed'],sourceType:['album','camera'],
    success:r=>resolve(r.tempFilePaths[0]),fail:()=>reject(new Error('未选择凭证')),
  }))
  const data=await new Promise<string>((resolve,reject)=>uni.getFileSystemManager().readFile({
    filePath:path,encoding:'base64',success:r=>resolve(String(r.data)),fail:()=>reject(new Error('凭证读取失败')),
  }))
  if(session.epoch!==epoch || data.length>3900000) throw new Error('请重新选择 2.9 MB 以内的图片')
  return 'data:image/'+(data.startsWith('iVBOR')?'png':'jpeg')+';base64,'+data
}

export function paySubscription(params:OfficeTypes['PaymentParams']) {
  return new Promise<void>(resolve=>uni.requestPayment({provider:'wxpay',orderInfo:'',...params,signType:'RSA',
    success:()=>resolve(),fail:()=>resolve()}))
}
