import { randomUUID } from 'node:crypto'
import { complete, type IdentityService } from '../flow/identity.js'
import { fail } from '../flow/common.js'
import { communityEvents } from '../database/schema/community-office.js'
import type { AdminTransaction } from '../admin/service.js'
export type Tx = AdminTransaction
export type AdminRequest = { headers: { cookie?: string; origin?: string; 'x-csrf-token'?: string } }
export function context({ headers }: AdminRequest) {
  return { cookie: headers.cookie, origin: headers.origin, csrfToken: headers['x-csrf-token'] }
}
export async function personal(identity: IdentityService, header?: string) {
  const member = (await identity.require(header))!
  if (!complete(member)) fail('PROFILE_INCOMPLETE', '请先完善手机号、头像和名称', 403)
  return member
}
export async function record(tx: Tx, actor: { adminId: string | undefined } | { memberId: string }, action: string,
  details: Record<string, unknown>, communityId?: string) {
  await tx.insert(communityEvents).values({ id: randomUUID(), ...actor, action, details, communityId })
}
