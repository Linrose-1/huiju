import { ApiProperty } from '@nestjs/swagger'
import { IsBoolean, IsString, IsUUID, Length } from 'class-validator'

export class CommunityRouteParams {
  @ApiProperty({ minLength: 1, maxLength: 32 }) @IsString() @Length(1, 32) communityId!: string
}

export class CommunityMemberRouteParams extends CommunityRouteParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() memberId!: string
}

export class CommunityPermissionsInput {
  @ApiProperty() @IsBoolean() canViewRoster!: boolean
  @ApiProperty() @IsBoolean() canRecognizeMembers!: boolean
}

export class CommunityPermissionDto extends CommunityPermissionsInput {
  @ApiProperty() communityId!: string
  @ApiProperty() communityName!: string
}

export class CommunityPermissionListDto {
  @ApiProperty({ type: [CommunityPermissionDto] }) items!: CommunityPermissionDto[]
  @ApiProperty() total!: number
  @ApiProperty() hasMore!: boolean
}

export class CommunityAccessDto {
  @ApiProperty() isAdmin!: boolean
  @ApiProperty() canViewRoster!: boolean
  @ApiProperty() canRecognizeMembers!: boolean
  @ApiProperty() isRegistered!: boolean
}

export class ApplicationOrganizationDto {
  @ApiProperty() communityId!: string
  @ApiProperty() communityName!: string
}

export class ApplicationOrganizationListDto {
  @ApiProperty({ type: [ApplicationOrganizationDto] }) items!: ApplicationOrganizationDto[]
  @ApiProperty() hasMore!: boolean
}

export class MembershipFeeDto {
  @ApiProperty({ enum: ['free', 'paid'] }) mode!: 'free' | 'paid'
  @ApiProperty({ description: '人民币分，免费时为 0' }) amountCents!: number
  @ApiProperty({ type: String, nullable: true, description: '收费时展示的线下缴费说明' })
  offlineInstructions!: string | null
  @ApiProperty({ type: String, nullable: true, description: '当前目标组织的收款二维码图片路径。免费或未配置收款码时为 null' })
  paymentQrUrl!: string | null
}

export class ApplicationOrganizationDetailDto extends ApplicationOrganizationDto {
  @ApiProperty({ type: MembershipFeeDto, nullable: true, description: 'null 表示尚无入会费用配置' })
  fee!: MembershipFeeDto | null
}

export class CommunityRosterMemberDto {
  @ApiProperty({required:false,type:[String]}) identityLabels?:string[]
  @ApiProperty() memberId!: string
  @ApiProperty() userNumber!: string
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null
  @ApiProperty({ type: String, nullable: true }) avatarUrl!: string | null
  @ApiProperty() isRegistered!: boolean
}

export class CommunityRosterDto {
  @ApiProperty() canRecognizeMembers!: boolean
  @ApiProperty({ type: [CommunityRosterMemberDto] }) items!: CommunityRosterMemberDto[]
  @ApiProperty() total!: number
}

export class CommunityRecognitionInput {
  @ApiProperty() @IsBoolean() isRegistered!: boolean
}
