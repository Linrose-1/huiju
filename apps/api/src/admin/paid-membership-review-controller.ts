import { Controller, Get, Header, HttpCode, Param, Post, Query, Req, StreamableFile } from '@nestjs/common'
import { ApiCookieAuth, ApiHeader, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger'
import { and, eq } from 'drizzle-orm'
import { communityAdminGrants } from '../database/schema/communities.js'
import { fail } from '../flow/common.js'
import { CommunityRouteParams } from '../flow/community-roster-dto.js'
import { OkDto } from '../flow/dto.js'
import { MembershipReviewQuery, PaidApplicationParams, PendingPaidApplicationsDto, ReviewOrganizationsDto } from '../flow/paid-membership-dto.js'
import { PaidMembershipService } from '../flow/paid-membership.js'
import { AdminService, type AdminTransaction } from './service.js'
import type { AdminAccountDto } from './dto.js'

type Request = { headers: { cookie?: string; origin?: string; 'x-csrf-token'?: string } }

class MembershipReviewAccessDto {
  @ApiProperty() canReview!: boolean
}

@ApiTags('admin-membership') @ApiCookieAuth('admin_session')
@Controller('admin/membership-applications')
export class PaidMembershipReviewController {
  constructor(private readonly admin: AdminService, private readonly service: PaidMembershipService) {}

  private async hasGrant(tx: AdminTransaction, account: AdminAccountDto, communityId?: string) {
    if (account.role === 'super_admin') return true
    // Keep the grant locked through the review operation. Revocation changes this same row.
    const [grant] = await tx.select({ communityId: communityAdminGrants.communityId }).from(communityAdminGrants)
      .where(and(eq(communityAdminGrants.adminAccountId, account.id), eq(communityAdminGrants.canReviewMembershipApplications, true),
        communityId === undefined ? undefined : eq(communityAdminGrants.communityId, communityId)))
      .limit(1).for('share')
    return Boolean(grant)
  }

  private async requireGrant(tx: AdminTransaction, account: AdminAccountDto, communityId?: string) {
    if (!await this.hasGrant(tx, account, communityId)) fail('ADMIN_FORBIDDEN', '没有会员申请审核权限', 403)
  }

  @Get('access') @Header('Cache-Control', 'private, no-store') @ApiOkResponse({ type: MembershipReviewAccessDto })
  access(@Req() request: Request) {
    return this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => ({ canReview: await this.hasGrant(tx, account) }))
  }

  @Get('organizations') @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ReviewOrganizationsDto })
  organizations(@Query() page: MembershipReviewQuery, @Req() request: Request) {
    return this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => {
      await this.requireGrant(tx, account)
      return this.service.reviewOrganizations(tx, page, account.role === 'super_admin' ? undefined : account.id)
    })
  }

  @Get('organizations/:communityId') @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PendingPaidApplicationsDto })
  pending(@Param() params: CommunityRouteParams, @Query() page: MembershipReviewQuery, @Req() request: Request) {
    return this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => {
      await this.requireGrant(tx, account, params.communityId)
      return this.service.pending(tx, params.communityId, page)
    })
  }

  @Get('organizations/:communityId/:applicationId/proof')
  @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  @ApiOkResponse({ content: { 'image/png': { schema: { type: 'string', format: 'binary' } }, 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } })
  async proof(@Param() params: PaidApplicationParams, @Req() request: Request) {
    const image = await this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => {
      await this.requireGrant(tx, account, params.communityId)
      return this.service.proof(tx, params.communityId, params.applicationId)
    })
    return new StreamableFile(image.bytes, { type: image.type, disposition: 'inline', length: image.bytes.length })
  }

  @Post('organizations/:communityId/:applicationId/approve') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OkDto })
  approve(@Param() params: PaidApplicationParams, @Req() request: Request) {
    const { cookie, origin, 'x-csrf-token': csrfToken } = request.headers
    return this.admin.withSession({ cookie, origin, csrfToken }, async (tx, account) => {
      await this.requireGrant(tx, account, params.communityId)
      return this.service.approve(tx, params.communityId, params.applicationId, account.id)
    }, { write: true })
  }
}
