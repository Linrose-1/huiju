import 'reflect-metadata'
import { ValidationPipe } from '@nestjs/common'
import type { SQL } from 'drizzle-orm'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import { expect, it, vi } from 'vitest'
import type { OfficeAccount } from '../src/communities/account.js'
import { detailTables } from '../src/communities/board-details.js'
import { totals } from '../src/communities/board-metrics.js'
import { WorkService } from '../src/communities/work.js'
import { workData } from '../src/communities/work-data.js'
import { WorkAction } from '../src/communities/work-dto.js'
import type { FlowDatabase } from '../src/flow/common.js'
import type { IdentityService } from '../src/flow/identity.js'
import { PaidMembershipService } from '../src/flow/paid-membership.js'
import { MembershipApplicationInput } from '../src/flow/paid-membership-dto.js'

const caller = { id: 'applicant', boundPhone: '19900000000', avatarUrl: '/avatar.png', displayName: '验收', avatarSetByUser: true, nameSetByUser: true }
const actor = 'reviewer', group = 'group-a'
const id = 'e75980e7-9472-4ed0-8c51-da83ac84a2a7'
const rejected = { id, status: 'rejected', rejectionReason: '请核对资料', mode: 'free', amountCents: 0 }
const member = { isRegistered: false }, org = { id: group, name: '社区' }
const changed = { status: 409, response: { code: 'MEMBERSHIP_APPLICATION_CHANGED' } }
const office = [{ communityId: group }]
const grant = (right: string) => [office, [], [], office, [], [{ permissions: [right] }]]
const params = (condition: SQL) => new MySqlDialect().sqlToQuery(condition).params

function fixture(results: unknown[][], affectedRows = 1) {
  const query: Record<string, unknown> = {}
  const where = vi.fn<(_condition: SQL) => typeof query>().mockReturnValue(query)
  for (const name of ['from', 'limit', 'orderBy', 'offset', 'innerJoin', 'for']) query[name] = () => query
  query.where = where
  query.then = (resolve: (rows: unknown[]) => unknown) => Promise.resolve(results.shift() ?? []).then(resolve)
  const insert = vi.fn()
  const updateWhere = vi.fn<(_condition: SQL) => unknown>().mockResolvedValue([{ affectedRows }])
  const update = vi.fn(() => ({ where: updateWhere }))
  const tx = { select: () => query, insert: () => ({ values: insert }), update: () => ({ set: update }) }
  const db = { ...tx, transaction: (work: (t: typeof tx) => unknown) => work(tx) }
  const database = { db } as unknown as FlowDatabase
  const service = new PaidMembershipService(database, { require: async () => caller } as unknown as IdentityService)
  const work = new WorkService(database, { actor: async () => actor } as unknown as OfficeAccount, service,
    {} as never, {} as never, {} as never)
  return { service, work, tx: tx as unknown as Parameters<PaidMembershipService['approve']>[0], where, insert, update, updateWhere }
}

it('accepts a UUID for resubmission and only the two explicit rejection actions', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })
  const body = { type: 'body' as const, metatype: MembershipApplicationInput }
  await expect(pipe.transform({ reapplyAfterId: id }, body)).resolves.toMatchObject({ reapplyAfterId: id })
  for (const value of [null, '', 'another-id']) await expect(pipe.transform({ reapplyAfterId: value }, body)).rejects.toThrow()
  const review = { type: 'body' as const, metatype: WorkAction }
  for (const action of ['rejectFree','rejectPaid']) {
    await expect(pipe.transform({ action, target: id, reason: '请核对' }, review)).resolves.toMatchObject({ action })
  }
  await expect(pipe.transform({ action: 'reject', target: id }, review)).rejects.toThrow()
})

it('shows only the current applicant their reason while eligible, without fee or proof data', async () => {
  const f = fixture([[rejected], [member], [rejected], [], [rejected], [{ isRegistered: true }]])
  await expect(f.service.status(group)).resolves.toEqual({ application: null, rejection: { id, communityId: group, reason: rejected.rejectionReason } })
  expect(params(f.where.mock.calls[0]![0])).toEqual([group, caller.id, true])
  await expect(f.service.status(group)).rejects.toMatchObject({ status: 404 })
  await expect(f.service.status(group)).resolves.toEqual({ application: null })
})

it.each([['rejectFree','members.free','free'], ['rejectPaid','fees.review','paid']] as const)(
  '%s checks the review grant and the current group, application and mode before setting a reason', async (action, right, mode) => {
    const input = { action, target: id, reason: '  请核对资料  ' }
    const denied = fixture(grant(mode === 'paid' ? 'members.free' : 'fees.review'))
    await expect(denied.work.act(group, input)).rejects.toMatchObject({ status: 403 })
    expect(denied.update).not.toHaveBeenCalled()
    const f = fixture([...grant(right), [{ memberId: caller.id }], [member]])
    await expect(f.work.act(group, input)).resolves.toEqual({ ok: true })
    expect(params(f.where.mock.calls[6]![0])).toEqual([group, id, true, 'pending_review', mode])
    expect(params(f.updateWhere.mock.calls[0]![0])).toEqual([group, id, true, 'pending_review', mode])
    expect(f.update).toHaveBeenCalledExactlyOnceWith({ status: 'rejected', rejectionReason: '请核对资料' })
    expect(f.insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      memberId: actor, communityId: group, action: 'office.' + action, details: { target: id, reason: '请核对资料' },
    }))
  })

it('rejects missing reasons, self review, stale actions and late approvals', async () => {
  const f = fixture([[{ memberId: actor }], [], [{ memberId: caller.id }], [member]], 0)
  const reject = (reason: string) => f.service.reject(f.tx, group, id, 'free', actor, reason)
  for (const reason of ['  ', 'a'.repeat(501)]) await expect(reject(reason)).rejects.toMatchObject({ status: 400 })
  await expect(reject('原因')).rejects.toMatchObject({ status: 403 })
  await expect(reject('原因')).rejects.toMatchObject(changed)
  await expect(reject('原因')).rejects.toMatchObject(changed)
  const stale = fixture([[], [{ memberId: caller.id }], [member], [rejected]])
  await expect(stale.service.approve(stale.tx, group, id, actor)).rejects.toMatchObject(changed)
  expect(stale.update).not.toHaveBeenCalled()
})

it('blocks old requests and stale rejection ids, checks the new fee before archiving', async () => {
  const start = [[rejected], [member], [org], [rejected]]
  for (const input of [{}, { reapplyAfterId: 'another-round' }]) {
    const f = fixture([...start])
    await expect(f.service.submit(group, input)).rejects.toMatchObject(changed)
    expect(f.update).not.toHaveBeenCalled()
    expect(f.insert).not.toHaveBeenCalled()
  }
  const paid = fixture([...start, [{ mode: 'paid', amountCents: 2500 }]])
  await expect(paid.service.submit(group, { reapplyAfterId: id })).rejects.toMatchObject({ response: { code: 'MEMBERSHIP_PROOF_REQUIRED' } })
  expect(paid.update).not.toHaveBeenCalled()
  const f = fixture([...start, [{ mode: 'free' }]])
  const { application } = await f.service.submit(group, { reapplyAfterId: id })
  expect(application.id).not.toBe(id)
  expect(application.status).toBe('pending_review')
  expect(f.update).toHaveBeenCalledExactlyOnceWith({ current: null })
  expect(params(f.updateWhere.mock.calls[0]![0])).toEqual([group, caller.id, true])
  expect(f.insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: application.id, communityId: group, memberId: caller.id }))
  const retry = fixture([[application]])
  await expect(retry.service.submit(group, { reapplyAfterId: id })).resolves.toEqual({ application })
  expect(retry.insert).not.toHaveBeenCalled()
})

it('distinguishes rejected payments in the ledger and follow-up list', async () => {
  for (const section of ['fees.ledger','fees.follow'] as const) {
    const f = fixture([[{ ...rejected, mode: 'paid', amount: 2500 }]])
    const page = await workData(f.tx, group, { section, limit: 10, offset: 0 }, [section], actor)
    expect(page.items[0]?.cells[3]).toBe('未通过')
    expect(page.items[0]?.action).toBeUndefined()
  }
})

it('excludes rejected rounds from dues in both dashboard totals and details, keeping approved history', async () => {
  const span = { start: 0, end: 86400000 }
  const can = (name: string) => name === 'fees.ledger'
  const dialect = new MySqlDialect()
  const execute = vi.fn<(query: SQL) => Promise<unknown>>().mockResolvedValue([[{ due: 0, received: 0 }]])
  await totals({ execute } as unknown as Parameters<typeof totals>[0], group, span, 'fees', can)
  const summary = dialect.sqlToQuery(execute.mock.calls[0]![0]).sql
  const details = detailTables(group, { area: 'fees', board: 'chair', period: 'today', limit: 10, offset: 0 }, span, can)
  const due = dialect.sqlToQuery(details.get('due')!.query).sql
  const received = dialect.sqlToQuery(details.get('received')!.query).sql
  for (const query of [summary, due]) expect(query).toContain("status IN ('pending_review','approved')")
  for (const query of [summary, received]) expect(query).toContain("status='approved'")
  for (const query of [summary, due, received]) expect(query).not.toContain('is_current')
})
