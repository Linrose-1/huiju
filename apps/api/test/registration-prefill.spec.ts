import 'reflect-metadata'
import type { SQL } from 'drizzle-orm'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import { expect, it, vi } from 'vitest'
import { activities, registrationQuestions } from '../src/database/schema/activities.js'
import { communityMembers } from '../src/database/schema/communities.js'
import { registrations } from '../src/database/schema/registrations.js'
import { ActivityService } from '../src/flow/activity.js'
import type { FlowDatabase } from '../src/flow/common.js'
import { IdentityService } from '../src/flow/identity.js'
import { WechatAdapter } from '../src/flow/wechat.js'

const member = {
  id: 'owner', boundPhone: '13800000000', avatarUrl: '/avatar.png', displayName: '会员', avatarSetByUser: true, nameSetByUser: true,
}
const activity = {
  id: 'target', lifecycle: 'published', moderation: 'normal', registrationScope: 'all', communityId: 'target-organization',
  startsAt: new Date('2099-01-01'), registrationDeadline: null, capacity: null,
}

function fixture(history: Record<string, string> = {}, caller = member, target = activity) {
  const dialect = new MySqlDialect()
  const select = vi.fn((projection?: Record<string, unknown>) => ({ from: (table: unknown) => ({
    where: (condition: SQL) => {
      const { sql, params } = dialect.sqlToQuery(condition)
      if (table === activities) {
        expect(sql).toContain('cm.community_id')
        expect(params).toEqual([target.id, caller.id])
        return { limit: async () => [target] }
      }
      if (table === communityMembers) {
        expect(params).toEqual([target.communityId, caller.id, 'xuejia', true])
        return { limit: async () => [] }
      }
      if (table === registrationQuestions) {
        expect(params).toEqual([target.id])
        expect(sql).toContain('`registration_questions`.`common_field` is not null')
        return { orderBy: async () => [] }
      }
      expect(table).toBe(registrations)
      expect(projection).toEqual({ contactPhone: registrations.contactPhone })
      expect(sql).toBe('`registrations`.`member_id` = ?')
      expect(params).toEqual([caller.id])
      return { orderBy: (...order: SQL[]) => {
        expect(order.map(part => dialect.sqlToQuery(part).sql)).toEqual(['`registrations`.`current_registered_at` desc', '`registrations`.`id` desc'])
        return { limit: async (count: number) => {
          expect(count).toBe(1)
          const contactPhone = history[String(params[0])]
          return contactPhone ? [{ contactPhone }] : []
        } }
      } }
    },
  }) }))
  const database = { db: { select } } as unknown as FlowDatabase
  const requireSession = vi.fn(async () => caller)
  const service = new ActivityService(database, { require: requireSession } as unknown as IdentityService)
  return { service, database, select, requireSession }
}

it('defaults to the caller’s current bound phone and does not use another member’s submission', async () => {
  const f = fixture({ other: '13900000000' })
  await expect(f.service.registrationPrefill(activity.id, 'Bearer owner-session')).resolves.toEqual({ contactPhone: member.boundPhone, answers: [] })
  expect(f.requireSession).toHaveBeenCalledExactlyOnceWith('Bearer owner-session')
})

it('uses only the caller’s latest successful contact submission and returns no source data', async () => {
  const f = fixture({ owner: '+12025550123', other: '13900000000' })
  await expect(f.service.registrationPrefill(activity.id, 'Bearer owner-session')).resolves.toEqual({ contactPhone: '+12025550123', answers: [] })
  expect(f.select).toHaveBeenCalledTimes(3)
})

it('rejects anonymous access, incomplete profiles, private drafts and an ineligible registration target before reading history', async () => {
  const f = fixture()
  const anonymous = new ActivityService(f.database, new IdentityService(f.database, new WechatAdapter()))
  await expect(anonymous.registrationPrefill(activity.id)).rejects.toMatchObject({ response: { code: 'SESSION_REQUIRED' } })
  expect(f.select).not.toHaveBeenCalled()
  for (const [caller, target, code, reads] of [
    [{ ...member, nameSetByUser: false }, activity, 'PROFILE_INCOMPLETE', 1],
    [member, { ...activity, lifecycle: 'draft' }, 'NOT_FOUND', 1],
    [member, { ...activity, moderation: 'removed' }, 'ACTIVITY_UNAVAILABLE', 1],
    [member, { ...activity, registrationScope: 'registered' }, 'REGISTRATION_SCOPE_MISMATCH', 2],
  ] as const) {
    const targetFixture = fixture({}, caller, target)
    await expect(targetFixture.service.registrationPrefill(activity.id, 'Bearer owner-session')).rejects.toMatchObject({ response: { code } })
    expect(targetFixture.select).toHaveBeenCalledTimes(reads)
  }
})
