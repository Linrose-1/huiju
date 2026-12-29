import { registrationChanged } from '../communities/title-state.js'
import { and, eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { communityMembers as cm, communityMembershipApplications as applications, communityMembershipFees as fees } from '../database/schema/communities.js'
import { members } from '../database/schema/members.js'
import { currentCommunityMember } from './community-scope.js'
import { complete, validAvatar } from './identity.js'
import { paymentQrDirectory } from './community-payment-qr.js'
import { archiveMembershipApplication } from './paid-membership.js'
import { fail } from './common.js'
import type { Tx } from '../communities/common.js'
import type { OfficeFeeInput } from '../communities/work-dto.js'

export const stale = () => fail('OFFICE_STATE_CHANGED','记录已变化或不属于本社群，请刷新后重试',409)
export async function changeMembership(tx:Tx,id:string,target:string,actor:string,action:'register'|'revoke'|'remove') {
  const where = and(eq(cm.communityId,id),eq(cm.memberId,target),currentCommunityMember)
  const [row] = await tx.select({relation:cm,person:members}).from(cm)
    .innerJoin(members,eq(members.id,cm.memberId)).where(where).for('update')
  if (!row || row.relation.isRegistered!==(action==='revoke')) return stale()
  const [pending] = await tx.select({id:applications.id}).from(applications).where(and(eq(applications.communityId,id),
    eq(applications.memberId,target),eq(applications.current,true),eq(applications.status,'pending_review'))).for('share')
  if (pending) fail('MEMBERSHIP_PENDING','请先处理待审的入会申请',409)
  if (action==='remove') {
    if (row.relation.isAdmin || row.relation.canViewRoster) fail('ROSTER_GRANT','请先解除原名单管理权限',409)
    await tx.update(cm).set({joinConfirmedAt:null}).where(where)
  } else {
    if (action==='register' && !complete(row.person)) fail('PROFILE_INCOMPLETE','会员资料未完善',409)
    if (action==='revoke') await archiveMembershipApplication(tx,id,target)
    await tx.update(cm).set({isRegistered:action==='register'}).where(where)
    await registrationChanged(tx,id,target,action==='register',{memberId:actor})
  }
}

export async function setOfficeFees(tx:Tx,id:string,actor:string,input:OfficeFeeInput) {
  const [old] = await tx.select().from(fees).where(eq(fees.communityId,id)).for('update')
  if ((old?.updatedAt.toISOString() || '')!==input.version) return stale()
  const paid = input.mode==='paid'
  if (paid ? !input.amountCents : input.amountCents || input.qr) fail('INVALID_FEE','请核对收费方式及金额',400)
  // A free configuration does not expose a receiving code. Switching back to paid
  // must never silently activate an old, unseen payee. Keep stored files intact.
  let paymentQrFile = paid && old?.mode==='paid' ? old.paymentQrFile : null
  if (input.qr) {
    const bytes = await validAvatar(input.qr)
    paymentQrFile = randomUUID()+(input.qr.mimeType==='image/png'?'.png':'.jpg')
    const directory = paymentQrDirectory()
    await mkdir(directory,{recursive:true})
    await writeFile(resolve(directory,paymentQrFile),bytes,{flag:'wx'})
  }
  const values = {mode:input.mode,amountCents:paid?input.amountCents:null,offlineInstructions:paid?input.instructions.trim() || null:null,
    paymentQrFile,updatedByMember:actor,updatedBy:null,updatedAt:new Date()}
  if (old) await tx.update(fees).set(values).where(eq(fees.communityId,id))
  else await tx.insert(fees).values({communityId:id,...values})
  return {previous:old?.amountCents,amount:values.amountCents,mode:input.mode,changedQr:paymentQrFile!==(old?.paymentQrFile??null)}
}
