import { randomUUID } from 'node:crypto'
import { and,eq,gte } from 'drizzle-orm'
import { previousAttendance } from '../database/schema/board.js'
import { registrations as r } from '../database/schema/registrations.js'
import type { FlowDatabase } from './common.js'

type Registration=typeof r.$inferSelect
type Tx=Parameters<Parameters<FlowDatabase['db']['transaction']>[0]>[0]

// Older clients could leave the last check-in on a subsequent registration.
export const effectiveAttendance=and(eq(r.status,'active'),eq(r.attended,true),gte(r.attendedAt,r.currentRegisteredAt))
export function hasAttendance(row:Pick<Registration,'status'|'attended'|'attendedAt'|'currentRegisteredAt'>) {
  return row.status==='active' && row.attended && !!row.attendedAt && row.attendedAt>=row.currentRegisteredAt
}
export const resetAttendance={attended:false,attendedAt:null,attendanceMarkedByMemberId:null}
export async function archiveAttendance(tx:Tx,row:Registration,now:Date) {
  if(!row.attendedAt || !row.attendanceMarkedByMemberId) return
  await tx.insert(previousAttendance).values({id:randomUUID(),registrationId:row.id,
    registeredAt:row.currentRegisteredAt,attendedAt:row.attendedAt,markedBy:row.attendanceMarkedByMemberId,archivedAt:now})
}
