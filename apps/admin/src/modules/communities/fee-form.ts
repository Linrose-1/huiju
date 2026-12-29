import type { WorkResult } from './daily-work'
export function currentFee(page:WorkResult) {
  const row=page.items[0]
  return {version:row?.id??'',mode:row?(row.cells[0]==='收费'?'paid':'free'):'',
    amount:row?.cells[0]==='收费'?row.cells[1]??'':'',instructions:row?.cells[2]||'',replace:false}
}
export function feeText(page:WorkResult) {
  const fee=currentFee(page)
  if (!fee.mode) return '未设置入会方式'
  return fee.mode==='paid'?'收费入会 ¥ '+fee.amount+' / 人':'免费入会'
}
export function amountCents(input:string) {
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(input)) return
  const [yuan,fen='']=input.split('.')
  const total=Number(yuan)*100+Number(fen.padEnd(2,'0'))
  if (total>0 && total<=2147483647) return total
}
