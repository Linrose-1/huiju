import { checkEnrollment } from './subscription-state.js'
import { randomUUID } from 'node:crypto'
import { and,eq,inArray } from 'drizzle-orm'
import { assignments, favorites, titleRules, titles } from '../database/schema/titles.js'
import { fail } from '../flow/common.js'
import { record, type Tx } from './common.js'

type Actor = {adminId:string}|{memberId:string}
export const changed = () => fail('TITLE_CHANGED','职务设置或会员身份已变更，请刷新后重试',409)
export async function initTitles(tx:Tx,communityId:string) {
  const id=randomUUID()
  await tx.insert(titles).values({id,communityId,name:'会员',sort:100})
  await tx.insert(titleRules).values({communityId,defaultId:id})
}

export async function definitions(tx:Tx,id:string,ids:string[]) {
  if (!ids.length) return new Map<string,string>()
  const rows=await tx.select({id:titles.id,name:titles.name}).from(titles)
    .where(and(eq(titles.communityId,id),eq(titles.active,true),inArray(titles.id,[...new Set(ids)])))
    .for('share')
  return new Map(rows.map(r=>[r.id,r.name]))
}

// The caller holds the membership row for update. Preserve immutable names and order for historical appointments.
export async function writeAssignment(tx:Tx,communityId:string,memberId:string,actor:Actor,action:string,
  ids:string[],old:string[],names:Map<string,string>) {
  const next={ids,revision:randomUUID(),updatedAt:new Date()}
  await tx.insert(assignments).values({communityId,memberId,...next}).onDuplicateKeyUpdate({set:next})
  const snapshot=(keys:string[])=>keys.map(id=>({id,name:names.get(id)}))
  await record(tx,actor,action,{targetId:memberId,before:snapshot(old),after:snapshot(ids)},communityId)
}

export async function registrationChanged(tx:Tx,communityId:string,memberId:string,registered:boolean,actor:Actor) {
  const [rule]=await tx.select().from(titleRules).where(eq(titleRules.communityId,communityId)).for('share')
  if (!rule) return // Legacy organizations without a self-use office have no title catalog.
  if (registered) await checkEnrollment(tx,communityId)
  const [old]=await tx.select().from(assignments)
    .where(and(eq(assignments.communityId,communityId),eq(assignments.memberId,memberId))).for('update')
  const ids=registered && rule.automatic && rule.defaultId ? [rule.defaultId] : []
  const names=await definitions(tx,communityId,[...ids,...old?.ids??[]])
  if (ids.some(key=>!names.has(key))) return changed()
  await writeAssignment(tx,communityId,memberId,actor,registered?'title.enroll':'title.revoke',ids,old?.ids??[],names)
  if (!registered) await tx.delete(favorites).where(and(eq(favorites.memberId,memberId),eq(favorites.communityId,communityId)))
}
