import 'reflect-metadata'
import { ValidationPipe } from '@nestjs/common'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import type { SQL } from 'drizzle-orm'
import { expect, it, vi } from 'vitest'
import { CommunityMembershipGrantInput } from '../src/admin/community-membership-controller.js'
import { PaidMembershipReviewController } from '../src/admin/paid-membership-review-controller.js'
import type { AdminService } from '../src/admin/service.js'
import { MembershipReviewQuery } from '../src/flow/paid-membership-dto.js'
import type { PaidMembershipService } from '../src/flow/paid-membership.js'

const request = { headers: { cookie: 'session', origin: 'https://admin.example.test', 'x-csrf-token': 'csrf' } }
const params = { communityId: 'community-a', applicationId: '230a370c-d734-4968-a38e-e253b32c5df4' }

function fixture(role: 'operator' | 'super_admin', granted: boolean) {
  const forLock = vi.fn().mockResolvedValue(granted ? [{ communityId: params.communityId }] : [])
  const where = vi.fn<(_condition: SQL) => unknown>().mockReturnValue({ limit: () => ({ for: forLock }) })
  const tx = { select: vi.fn(() => ({ from: () => ({ where }) })) }
  const approve = vi.fn().mockResolvedValue({ ok: true })
  const pending = vi.fn().mockResolvedValue({ items: [], hasMore: false })
  const reviewOrganizations = vi.fn().mockResolvedValue({ items: [], hasMore: false })
  const proof = vi.fn()
  type Review = (transaction: typeof tx, account: { id: string; role: string }) => unknown
  const withSession = vi.fn<(_context: unknown, work: Review, _options?: unknown) => unknown>()
    .mockImplementation((_context, work) => work(tx, { id: 'reviewer', role }))
  const controller = new PaidMembershipReviewController({ withSession } as unknown as AdminService,
    { approve, pending, reviewOrganizations, proof } as unknown as PaidMembershipService)
  return { controller, tx, pending, reviewOrganizations, approve, proof, forLock, where, withSession }
}

it('validates independently optional booleans and rejects invalid types', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })
  const body = { type: 'body' as const, metatype: CommunityMembershipGrantInput }
  await expect(pipe.transform({ canManageMembership: false }, body)).resolves.toMatchObject({ canManageMembership: false })
  await expect(pipe.transform({ canReviewMembershipApplications: true }, body)).resolves.toMatchObject({ canReviewMembershipApplications: true })
  for (const value of ['false', 0, null]) {
    await expect(pipe.transform({ canReviewMembershipApplications: value }, body)).rejects.toThrow()
  }
})

it('rejects ungranted access before exposing a list, proof or approval effect', async () => {
  const f = fixture('operator', false)
  const denied = { response: { code: 'ADMIN_FORBIDDEN' } }
  await expect(f.controller.access(request)).resolves.toEqual({ canReview: false })
  await expect(f.controller.organizations(new MembershipReviewQuery(), request)).rejects.toMatchObject(denied)
  await expect(f.controller.pending(params, new MembershipReviewQuery(), request)).rejects.toMatchObject(denied)
  await expect(f.controller.proof(params, request)).rejects.toMatchObject(denied)
  await expect(f.controller.approve(params, request)).rejects.toMatchObject(denied)
  for (const guard of [f.pending, f.reviewOrganizations, f.proof, f.approve]) expect(guard).not.toHaveBeenCalled()
})

it('uses a shared grant lock in the same transaction as an approval and scopes directory access', async () => {
  const f = fixture('operator', true)
  await expect(f.controller.approve(params, request)).resolves.toEqual({ ok: true })
  expect(f.forLock).toHaveBeenCalledWith('share')
  expect(new MySqlDialect().sqlToQuery(f.where.mock.calls[0]![0]).params).toEqual(['reviewer', true, params.communityId])
  expect(f.approve).toHaveBeenCalledWith(f.tx, params.communityId, params.applicationId, 'reviewer')
  expect(f.withSession.mock.calls[0]![2]).toEqual({ write: true })
  const page = new MembershipReviewQuery()
  await f.controller.organizations(page, request)
  expect(f.reviewOrganizations).toHaveBeenCalledWith(f.tx, page, 'reviewer')
  const superAdmin = fixture('super_admin', false)
  await superAdmin.controller.organizations(page, request)
  expect(superAdmin.forLock).not.toHaveBeenCalled()
  expect(superAdmin.reviewOrganizations).toHaveBeenCalledWith(superAdmin.tx, page, undefined)
})
