import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger'
import { IsIn, IsOptional, IsUUID, ValidateIf } from 'class-validator'
import { CommunityRouteParams } from './community-roster-dto.js'
import { AvatarInput } from './dto.js'
import { PageQuery } from './pagination.js'

export const paidApplicationStatuses = ['pending_review', 'approved'] as const
const membershipModes = ['free', 'paid'] as const
export type MembershipApplicationMode = typeof membershipModes[number]

export class MembershipApplicationInput extends PartialType(AvatarInput, { skipNullProperties: false }) {
  @ApiPropertyOptional({ format: 'uuid', description: '重新申请时填写上一轮未通过的申请编号' })
  @ValidateIf((_object, value) => value !== undefined) @IsUUID() reapplyAfterId?: string
}

export class MembershipReviewQuery extends PageQuery {
  @ApiPropertyOptional({ enum: membershipModes, default: 'paid' })
  @IsOptional() @IsIn(membershipModes) mode: MembershipApplicationMode = 'paid'
}

export class PaidMembershipApplicationDto {
  @ApiProperty({ format: 'uuid' }) id!: string
  @ApiProperty() communityId!: string
  @ApiProperty() communityName!: string
  @ApiProperty({ enum: paidApplicationStatuses }) status!: typeof paidApplicationStatuses[number]
  @ApiProperty({ description: '提交申请时的应缴金额（分），不代表实收' }) amountCents!: number
  @ApiProperty({ enum: membershipModes }) mode!: MembershipApplicationMode
}

export class MembershipRejectionDto {
  @ApiProperty({ format: 'uuid' }) id!: string
  @ApiProperty() communityId!: string
  @ApiProperty() reason!: string
}

export class PaidMembershipResultDto {
  @ApiProperty({ type: PaidMembershipApplicationDto, nullable: true }) application!: PaidMembershipApplicationDto | null
  @ApiPropertyOptional({ type: MembershipRejectionDto }) rejection?: MembershipRejectionDto
}

export class PaidMembershipSubmittedDto {
  @ApiProperty({ type: PaidMembershipApplicationDto }) application!: PaidMembershipApplicationDto
}

export class PaidApplicationParams extends CommunityRouteParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() applicationId!: string
}

export class PendingPaidApplicationDto {
  @ApiProperty({ format: 'uuid' }) id!: string
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null
  @ApiProperty({ description: '提交时的应缴金额，单位为分' }) amountCents!: number
  @ApiProperty({ format: 'date-time' }) createdAt!: string
}

export class PendingPaidApplicationsDto {
  @ApiProperty({ type: [PendingPaidApplicationDto] }) items!: PendingPaidApplicationDto[]
  @ApiProperty() hasMore!: boolean
}

export class ReviewOrganizationDto {
  @ApiProperty() id!: string
  @ApiProperty() name!: string
}

export class ReviewOrganizationsDto {
  @ApiProperty({ type: [ReviewOrganizationDto] }) items!: ReviewOrganizationDto[]
  @ApiProperty() hasMore!: boolean
}
