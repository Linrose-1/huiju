import { Body, Controller, Get, Header, Param, Put, Post, Query, Req, StreamableFile } from '@nestjs/common'
import { ApiCookieAuth, ApiHeader, ApiOkResponse, ApiTags, ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator'
import { Transform, Type } from 'class-transformer'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import sharp from 'sharp'
import { eq, and, or } from 'drizzle-orm'
import { communities, communityAdminGrants, communityMembershipFees } from '../database/schema/communities.js'
import { adminAccounts } from '../database/schema/members.js'
import { adminCredentials } from '../database/schema/admin.js'
import { AdminService, type AdminTransaction } from './service.js'
import { fail } from '../flow/common.js'
import { CommunityRouteParams } from '../flow/community-roster-dto.js'
import { AvatarInput, OkDto } from '../flow/dto.js'
import { paymentQrDirectory, readPaymentQr } from '../flow/community-payment-qr.js'

type Request = { headers: { cookie?: string; origin?: string; 'x-csrf-token'?: string } }

export class MembershipFeeInput {
  @ApiProperty({ enum: ['free', 'paid'] })
  @IsIn(['free', 'paid']) mode!: 'free' | 'paid'
  @ApiPropertyOptional()
  @ValidateIf(value => value.mode === 'paid') @Type(() => Number) @IsInt() @Min(1) @Max(2147483647) amountCents?: number
  @ApiPropertyOptional({ maxLength: 1000, nullable: true })
  @IsOptional() @IsString() @MaxLength(1000) offlineInstructions?: string
}

export class CommunityMembershipGrantInput {
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsBoolean()
  canManageMembership?: boolean
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsBoolean()
  canReviewMembershipApplications?: boolean
}

class CommunityMembershipManagerParams extends CommunityRouteParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() adminId!: string
}

class CommunityMembershipManagerQuery {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional() @Transform(({ value }) => value === 'true' ? true : value === 'false' ? false : value) @IsBoolean()
  includeReview?: boolean
}

class CommunityMembershipManagerDto {
  @ApiProperty({ format: 'uuid' }) id!: string
  @ApiProperty() displayName!: string
  @ApiProperty() canManageMembership!: boolean
  @ApiProperty() canReviewMembershipApplications!: boolean
}

class CommunityMembershipManagersDto {
  @ApiProperty({ type: [CommunityMembershipManagerDto] }) items!: CommunityMembershipManagerDto[]
}

@ApiTags('admin-membership') @ApiCookieAuth('admin_session')
@Controller('admin/communities/:communityId/membership')
export class CommunityMembershipController {
  constructor(private readonly admin: AdminService) {}
  async organizations(@Req() request: Request) {
    return this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => {
      const isSuper = account.role === 'super_admin'
      const rows = isSuper
        ? await tx.select({ id: communities.id, name: communities.name }).from(communities).orderBy(communities.id)
        : await tx.select({ id: communities.id, name: communities.name }).from(communityAdminGrants)
          .innerJoin(communities, eq(communities.id, communityAdminGrants.communityId))
          .where(and(eq(communityAdminGrants.adminAccountId, account.id), eq(communityAdminGrants.canManageMembership, true))).orderBy(communities.id)
      return { items: rows }
    })
  }
  @Put('managers/:adminId') @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OkDto })
  async grant(@Param() { communityId, adminId }: CommunityMembershipManagerParams,
    @Body() input: CommunityMembershipGrantInput, @Req() request: Request) {
    const { cookie, origin, 'x-csrf-token': csrfToken } = request.headers
    return this.admin.withSession({ cookie, origin, csrfToken }, async tx => {
      const { canManageMembership, canReviewMembershipApplications } = input
      if (canManageMembership === undefined && canReviewMembershipApplications === undefined) {
        fail('MEMBERSHIP_GRANT_REQUIRED', '请选择要变更的组织权限')
      }
      const [community] = await tx.select({ id: communities.id }).from(communities).where(eq(communities.id, communityId)).limit(1)
      if (!community) fail('COMMUNITY_NOT_FOUND', '组织不存在', 404)
      const [operator] = await tx.select({ id: adminAccounts.id }).from(adminAccounts)
        .innerJoin(adminCredentials, eq(adminCredentials.adminAccountId, adminAccounts.id))
        .where(and(eq(adminAccounts.id, adminId), eq(adminCredentials.role, 'operator'))).limit(1)
      if (!operator) fail('ADMIN_ACCOUNT_NOT_FOUND', '管理员账号不存在', 404)
      const changes = { canManageMembership, canReviewMembershipApplications }
      await tx.insert(communityAdminGrants).values({ communityId, adminAccountId: adminId, ...changes })
        .onDuplicateKeyUpdate({ set: changes })
      return { ok: true }
    }, { write: true, superOnly: true })
  }
  @Get('managers') @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: CommunityMembershipManagersDto })
  async managers(@Param() params: CommunityRouteParams, @Query() query: CommunityMembershipManagerQuery, @Req() request: Request) {
    return this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => {
      await this.authorize(tx, account, params.communityId)
      const feeGrant = eq(communityAdminGrants.canManageMembership, true)
      const scope = query.includeReview ? or(feeGrant, eq(communityAdminGrants.canReviewMembershipApplications, true)) : feeGrant
      const rows = await tx.select({
        id: adminAccounts.id, displayName: adminAccounts.displayName,
        canManageMembership: communityAdminGrants.canManageMembership,
        canReviewMembershipApplications: communityAdminGrants.canReviewMembershipApplications,
      })
        .from(communityAdminGrants).innerJoin(adminAccounts, eq(adminAccounts.id, communityAdminGrants.adminAccountId))
        .where(and(eq(communityAdminGrants.communityId, params.communityId), scope)).orderBy(adminAccounts.id)
      return { items: rows }
    }, { superOnly: true })
  }
  private async authorize(tx: AdminTransaction, account: { id: string; role: string }, communityId: string) {
    const [community] = await tx.select({ id: communities.id, name: communities.name }).from(communities).where(eq(communities.id, communityId)).limit(1)
    if (!community) fail('COMMUNITY_NOT_FOUND', '组织不存在', 404)
    if (account.role !== 'super_admin') {
      const [grant] = await tx.select({ canManageMembership: communityAdminGrants.canManageMembership })
        .from(communityAdminGrants).where(and(eq(communityAdminGrants.communityId, communityId), eq(communityAdminGrants.adminAccountId, account.id))).for('share')
      if (!grant?.canManageMembership) fail('ADMIN_FORBIDDEN', '没有该组织会费配置权限', 403)
    }
    return community
  }
  @Get()
  @ApiOkResponse({ schema: { type: 'object', properties: { communityId: { type: 'string' }, communityName: { type: 'string' }, mode: { type: 'string', nullable: true }, amountCents: { type: 'number', nullable: true }, offlineInstructions: { type: 'string', nullable: true }, paymentQrUrl: { type: 'string', nullable: true } } } })
  async get(@Param() params: CommunityRouteParams, @Req() request: Request) {
    return this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => {
      const community = await this.authorize(tx, account, params.communityId)
      const [fee] = await tx.select().from(communityMembershipFees).where(eq(communityMembershipFees.communityId, params.communityId)).limit(1)
      return { ...community, mode: fee?.mode ?? null, amountCents: fee?.amountCents ?? null, offlineInstructions: fee?.offlineInstructions ?? null,
        paymentQrUrl: fee?.paymentQrFile ? `/api/v1/admin/communities/${params.communityId}/membership/payment-qr` : null }
    })
  }
  @Put() @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiOkResponse({ schema: { type: 'object', properties: { ok: { type: 'boolean' } } } })
  async save(@Param() params: CommunityRouteParams, @Body() input: MembershipFeeInput, @Req() request: Request) {
    const { cookie, origin, 'x-csrf-token': csrfToken } = request.headers
    return this.admin.withSession({ cookie, origin, csrfToken }, async (tx, account) => {
      await this.authorize(tx, account, params.communityId)
      if (input.mode === 'paid' && !input.amountCents) fail('INVALID_MEMBERSHIP_FEE', '收费组织须设置正数金额')
      const values = { mode: input.mode, amountCents: input.mode === 'paid' ? input.amountCents! : null,
        offlineInstructions: input.mode === 'paid' ? input.offlineInstructions?.trim() || null : null, updatedBy: account.id, updatedByMember:null, updatedAt: new Date() }
      const [existing] = await tx.select().from(communityMembershipFees).where(eq(communityMembershipFees.communityId, params.communityId)).limit(1)
      if (existing) await tx.update(communityMembershipFees).set(values).where(eq(communityMembershipFees.communityId, params.communityId))
      else await tx.insert(communityMembershipFees).values({ communityId: params.communityId, ...values, paymentQrFile: null })
      return { ok: true }
    }, { write: true })
  }
  @Post('payment-qr') @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiOkResponse({ schema: { type: 'object', properties: { paymentQrUrl: { type: 'string' } } } })
  async upload(@Param() params: CommunityRouteParams, @Body() input: AvatarInput, @Req() request: Request) {
    const { cookie, origin, 'x-csrf-token': csrfToken } = request.headers
    return this.admin.withSession({ cookie, origin, csrfToken }, async (tx, account) => {
      await this.authorize(tx, account, params.communityId)
      const [fee] = await tx.select().from(communityMembershipFees).where(eq(communityMembershipFees.communityId, params.communityId)).limit(1)
      if (fee?.mode !== 'paid') fail('MEMBERSHIP_FEE_REQUIRED', '请先保存收费设置')
      const bytes = Buffer.from(input.base64, 'base64')
      if (bytes.length > 2 * 1024 * 1024) fail('INVALID_IMAGE', '二维码图片不能超过2MB')
      const format = input.mimeType === 'image/png' ? 'png' : 'jpeg'
      const image = sharp(bytes, { limitInputPixels: 16_000_000 })
      const normalized = await (async () => {
        try {
          if ((await image.metadata()).format !== format) return null
          return await image.rotate().toFormat(format).toBuffer()
        } catch { return null }
      })()
      if (!normalized) fail('INVALID_IMAGE', '请上传有效的 PNG 或 JPG 图片')
      const file = `${randomUUID()}.${format === 'png' ? 'png' : 'jpg'}`
      const directory = paymentQrDirectory()
      await mkdir(directory, { recursive: true })
      await writeFile(resolve(directory, file), normalized, { flag: 'wx' })
      await tx.update(communityMembershipFees).set({ paymentQrFile: file, updatedBy: account.id, updatedByMember:null, updatedAt: new Date() }).where(eq(communityMembershipFees.communityId, params.communityId))
      return { paymentQrUrl: `/api/v1/admin/communities/${params.communityId}/membership/payment-qr` }
    }, { write: true })
  }
  @Get('payment-qr') @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  async image(@Param() params: CommunityRouteParams, @Req() request: Request) {
    return this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => {
      await this.authorize(tx, account, params.communityId)
      const [fee] = await tx.select().from(communityMembershipFees).where(eq(communityMembershipFees.communityId, params.communityId)).limit(1)
      const image = fee?.mode === 'paid' ? await readPaymentQr(fee.paymentQrFile) : null
      if (!image) fail('NOT_FOUND', '组织收款二维码不可用', 404)
      return new StreamableFile(image.bytes, { type: image.type, disposition: 'inline', length: image.bytes.length })
    })
  }
}

@ApiTags('admin-membership') @ApiCookieAuth('admin_session')
@Controller('admin/membership-fees/organizations')
export class MembershipOrganizationDirectoryController {
  constructor(private readonly admin: AdminService) {}
  @Get() @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ schema: { type: 'object', required: ['items'], properties: { items: { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string' }, name: { type: 'string' } } } } } } })
  async list(@Req() request: Request) {
    return this.admin.withSession({ cookie: request.headers.cookie }, async (tx, account) => {
      const rows = account.role === 'super_admin'
        ? await tx.select({ id: communities.id, name: communities.name }).from(communities).orderBy(communities.id)
        : await tx.select({ id: communities.id, name: communities.name }).from(communityAdminGrants)
          .innerJoin(communities, eq(communities.id, communityAdminGrants.communityId))
          .where(and(eq(communityAdminGrants.adminAccountId, account.id), eq(communityAdminGrants.canManageMembership, true))).orderBy(communities.id)
      return { items: rows }
    })
  }
}
