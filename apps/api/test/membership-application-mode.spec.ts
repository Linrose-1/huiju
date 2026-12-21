import 'reflect-metadata'
import { ValidationPipe } from '@nestjs/common'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import type { SQL } from 'drizzle-orm'
import sharp from 'sharp'
import { expect, it, vi } from 'vitest'
import type { FlowDatabase } from '../src/flow/common.js'
import type { IdentityService } from '../src/flow/identity.js'
import { MembershipApplicationInput, MembershipReviewQuery } from '../src/flow/paid-membership-dto.js'
import { PaidMembershipService } from '../src/flow/paid-membership.js'

const caller = { id: 'applicant', boundPhone: '19900000000', avatarUrl: '/avatar.png', displayName: '验收', avatarSetByUser: true, nameSetByUser: true }
const community = { id: 'test', name: '验收社群' }
const actor = 'reviewer'
const applicationId = '44fbd4c3-48ac-4bc2-be3f-c4600fabf635'

function fixture(results: unknown[][]) {
  const query: Record<string, unknown> = {}
  const where = vi.fn<(_filter: SQL) => typeof query>().mockReturnValue(query)
  for (const name of ['from', 'limit', 'orderBy', 'offset', 'innerJoin', 'for']) query[name] = () => query
  query.where = where
  query.then = (resolve: (rows: unknown[]) => unknown) => Promise.resolve(results.shift() ?? []).then(resolve)
  const insertValues = vi.fn()
  const updateWhere = vi.fn()
  const updateValues = vi.fn(() => ({ where: updateWhere }))
  const tx = { select: () => query, insert: () => ({ values: insertValues }), update: () => ({ set: updateValues }) }
  const db = { ...tx, transaction: (work: (transaction: typeof tx) => unknown) => work(tx) }
  const service = new PaidMembershipService({ db } as unknown as FlowDatabase, { require: async () => caller } as unknown as IdentityService)
  return { service, tx: tx as unknown as Parameters<PaidMembershipService['approve']>[0], where, insertValues, updateValues, updateWhere }
}

const pendingRows = (fee: { mode: string; amountCents: number | null } | null) =>
  [[], [{ isRegistered: false }], [community], [], fee ? [fee] : []]

it('accepts empty JSON, rejects null or extra fields and defaults the review filter to paid', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })
  const body = { type: 'body' as const, metatype: MembershipApplicationInput }
  await expect(pipe.transform({}, body)).resolves.toBeInstanceOf(MembershipApplicationInput)
  for (const invalid of [{ base64: null }, { mimeType: null }, { mode: 'free' }, { amountCents: 0 }]) {
    await expect(pipe.transform(invalid, body)).rejects.toThrow()
  }
  const query = { type: 'query' as const, metatype: MembershipReviewQuery }
  await expect(pipe.transform({}, query)).resolves.toMatchObject({ mode: 'paid' })
  await expect(pipe.transform({ mode: 'free' }, query)).resolves.toMatchObject({ mode: 'free' })
})

it('stores a free application without a proof and returns the stored state on retry', async () => {
  const f = fixture(pendingRows({ mode: 'free', amountCents: null }))
  const { application } = await f.service.submit(community.id, {})
  expect(application).toMatchObject({ mode: 'free', status: 'pending_review', communityId: community.id })
  expect(f.insertValues).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    id: application.id, mode: 'free', amountCents: 0, proof: null, proofMimeType: null,
  }))
  const approved = { ...application, status: 'approved' }
  const retry = fixture([[approved], [approved]])
  await expect(retry.service.submit(community.id, {})).resolves.toEqual({ application: approved })
  await expect(retry.service.status(community.id)).resolves.toEqual({ application: approved })
  expect(retry.insertValues).not.toHaveBeenCalled()
})

it('requires explicitly configured fees and preserves the paid proof requirement and amount', async () => {
  const missing = fixture(pendingRows(null))
  await expect(missing.service.submit(community.id, {})).rejects.toMatchObject({ response: { code: 'MEMBERSHIP_FEE_NOT_CONFIGURED' } })
  const paid = { mode: 'paid', amountCents: 32860 }
  const withoutProof = fixture(pendingRows(paid))
  await expect(withoutProof.service.submit(community.id, {})).rejects.toMatchObject({ response: { code: 'MEMBERSHIP_PROOF_REQUIRED' } })
  const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#ffffff' } }).png().toBuffer()
  const image = { mimeType: 'image/png', base64: bytes.toString('base64') }
  const wrongMode = fixture(pendingRows({ mode: 'free', amountCents: null }))
  await expect(wrongMode.service.submit(community.id, image)).rejects.toMatchObject({ response: { code: 'FREE_MEMBERSHIP_NO_PROOF' } })
  const withProof = fixture(pendingRows(paid))
  await expect(withProof.service.submit(community.id, image)).resolves.toMatchObject({ application: { mode: 'paid', status: 'pending_review' } })
  expect(withProof.insertValues).toHaveBeenCalledWith(expect.objectContaining({ mode: 'paid', proof: bytes, proofMimeType: 'image/png', amountCents: 32860 }))
  for (const f of [missing, withoutProof, wrongMode]) expect(f.insertValues).not.toHaveBeenCalled()
})

it('scopes review and proof reads to their modes and approves only the target membership once', async () => {
  const dialect = new MySqlDialect()
  const f = fixture([[], [], [], [{ memberId: caller.id }], [{ isRegistered: false }], [{ status: 'pending_review' }]])
  await f.service.pending(f.tx, community.id, Object.assign(new MembershipReviewQuery(), { mode: 'free' as const }))
  await expect(f.service.proof(f.tx, community.id, applicationId)).rejects.toMatchObject({ status: 404 })
  expect(dialect.sqlToQuery(f.where.mock.calls[0]![0]).params).toEqual([community.id, true, 'pending_review', 'free'])
  expect(dialect.sqlToQuery(f.where.mock.calls[1]![0]).params).toEqual([community.id, applicationId, true, 'pending_review', 'paid'])
  await expect(f.service.approve(f.tx, community.id, applicationId, actor)).resolves.toEqual({ ok: true })
  expect(dialect.sqlToQuery(f.where.mock.calls[2]![0]).params).toEqual([community.id])
  expect(f.updateValues.mock.calls).toEqual([[{ isRegistered: true }], [{ status: 'approved', approvedBy: actor, approvedAt: expect.any(Date) }]])
  expect(dialect.sqlToQuery(f.updateWhere.mock.calls[0]![0]).params).toEqual([community.id, caller.id, 'xuejia', true])
  const retry = fixture([[], [{ memberId: caller.id }], [{ isRegistered: true }], [{ status: 'approved' }]])
  await expect(retry.service.approve(retry.tx, community.id, applicationId, actor)).resolves.toEqual({ ok: true })
  expect(retry.updateValues).not.toHaveBeenCalled()
})
