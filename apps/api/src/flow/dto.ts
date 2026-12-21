import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import type { DescriptionDelta } from './activity-description.js'
import { DescriptionDeltaDto } from './activity-description-dto.js'
import { audienceTypes, registrationCommonFields, registrationScopes, type ActivityAudienceType, type RegistrationCommonField, type RegistrationScope } from '../database/schema/activities.js'
import {
  Allow,
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested
} from 'class-validator'

export class WechatIdentityInput {
  @ApiProperty()
  @IsString()
  @Length(1, 512)
  code!: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 32)
  inviteCode?: string
}

export class LoginInput extends WechatIdentityInput {
  @ApiProperty() @IsString() @Length(1, 64) termsVersion!: string
  @ApiProperty() @IsString() @Length(1, 64) privacyVersion!: string
}

export class PhoneInput {
  @ApiProperty()
  @IsString()
  @Length(1, 512)
  code!: string
}

export class ProfileInput {
  @ApiProperty()
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  displayName!: string
}

export class AvatarInput {
  @ApiProperty({ enum: ['image/png', 'image/jpeg'] })
  @IsIn(['image/png', 'image/jpeg'])
  mimeType!: string

  @ApiProperty()
  @IsString()
  @MaxLength(2800000)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/)
  base64!: string
}

export class MemberDto {
  @ApiProperty()
  id!: string

  @ApiProperty()
  memberNumber!: string

  @ApiProperty()
  inviteCode!: string

  @ApiProperty({
    nullable: true,
    type: String
  })
  displayName!: string | null

  @ApiProperty({
    nullable: true,
    type: String
  })
  avatarUrl!: string | null

  @ApiProperty({
    nullable: true,
    type: String
  })
  boundPhone!: string | null

  @ApiProperty()
  profileComplete!: boolean
}

export class SessionDto {
  @ApiProperty()
  token!: string

  @ApiProperty()
  expiresAt!: string

  @ApiProperty({ type: MemberDto })
  member!: MemberDto
}

export class AnswerInput {
  @ApiProperty()
  @IsUUID()
  questionId!: string

  @ApiProperty({
    oneOf: [{ type: 'string' }, {
      type: 'array',
      items: { type: 'string' }
    }]
  })
  @Allow()
  value!: string | string[]
}

export class RegistrationInput {
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
  @IsString() @Matches(/^[A-HJ-NP-Z2-9]{12}$/) specialInviteCode?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 256)
  recommendationToken?: string

  @ApiProperty()
  @IsString()
  @MaxLength(20)
  contactPhone!: string

  @ApiProperty({ type: [AnswerInput] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AnswerInput)
  answers!: AnswerInput[]
}

export class AnswersInput {
  @ApiProperty({ type: [AnswerInput] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AnswerInput)
  answers!: AnswerInput[]
}

export class QuestionDto {
  @ApiProperty() publicToParticipants!: boolean
  @ApiPropertyOptional({ enum: registrationCommonFields, nullable: true })
  commonField?: RegistrationCommonField | null
  @ApiProperty()
  id!: string

  @ApiProperty({ enum: ['short_text', 'long_text', 'single', 'multiple'] })
  type!: string

  @ApiProperty()
  prompt!: string

  @ApiProperty()
  required!: boolean

  @ApiProperty({
    type: [String],
    nullable: true
  })
  options!: string[] | null
}

export class PublicMemberDto {
  @ApiProperty({required:false}) identityLabel?:string
  @ApiProperty({ format: 'uuid' })
  memberId!: string

  @ApiProperty({
    nullable: true,
    type: String
  })
  avatarUrl!: string | null

  @ApiProperty({
    nullable: true,
    type: String
  })
  displayName!: string | null
}

export class ActivityDto {
  @ApiProperty({ type: String, nullable: true }) hostOrganization!: string | null
  @ApiProperty({ enum: [...registrationScopes] }) registrationScope!: RegistrationScope
  @ApiPropertyOptional({ type: Boolean, description: '已识别的当前用户是否符合本活动的社群报名范围' }) registrationScopeEligible?: boolean
  @ApiProperty({ enum: [...audienceTypes], isArray: true }) audienceTypes!: ActivityAudienceType[]
  @ApiProperty({ type: String, nullable: true }) audienceOther!: string | null
  @ApiProperty({ type: String, nullable: true }) organizingOrganization!: string | null
  @ApiProperty({ type: String, nullable: true }) sponsorOrganization!: string | null
  @ApiProperty({
    type: PublicMemberDto,
    nullable: true
  })
  organizer!: PublicMemberDto | null

  @ApiPropertyOptional({ type: [PublicMemberDto] })
  registeredMembers?: PublicMemberDto[]

  @ApiProperty()
  id!: string

  @ApiProperty()
  title!: string

  @ApiProperty()
  description!: string
  @ApiPropertyOptional({ type: DescriptionDeltaDto, nullable: true }) descriptionDelta?: DescriptionDelta | null
  @ApiPropertyOptional({ type: String, nullable: true }) registrationNotice?: string | null

  @ApiProperty({
    nullable: true,
    type: String
  })
  coverUrl!: string | null
  @ApiProperty({ type: [String], maxItems: 3 }) imageUrls!: string[]

  @ApiProperty()
  location!: string

  @ApiPropertyOptional({ type: Number, nullable: true, description: '微信地图 GCJ-02 纬度，旧活动可为空' }) locationLatitude?: number | null
  @ApiPropertyOptional({ type: Number, nullable: true, description: '微信地图 GCJ-02 经度，旧活动可为空' }) locationLongitude?: number | null

  @ApiProperty()
  startsAt!: string

  @ApiProperty()
  endsAt!: string

  @ApiProperty()
  registrationDeadline!: string

  @ApiProperty({
    nullable: true,
    type: Number
  })
  capacity!: number | null

  @ApiProperty()
  activeRegistrationCount!: number

  @ApiProperty({
    nullable: true,
    type: Number
  })
  cancellationRegistrationCount!: number | null

  @ApiProperty({ enum: ['free', 'paid'] })
  feeType!: string

  @ApiProperty({
    nullable: true,
    type: Number
  })
  feeAmountCents!: number | null

  @ApiProperty({ enum: ['open', 'closed', 'full', 'cancelled', 'removed'] })
  registrationState!: string

  @ApiProperty({
    nullable: true,
    type: String
  })
  cancellationReason!: string | null

  @ApiPropertyOptional()
  consultationContact?: string

  @ApiProperty({ type: [QuestionDto] })
  questions!: QuestionDto[]
}

export class ActivityListItemDto extends ActivityDto {
  @ApiProperty({ minimum: 0, description: '公开读者名单的去重人数' })
  readerCount!: number
}

export class ActivityListDto {
  @ApiProperty({ type: [ActivityListItemDto] })
  items!: ActivityListItemDto[]

  @ApiProperty()
  hasMore!: boolean
}

export class NextRegisteredActivityDto {
  @ApiProperty() id!: string
  @ApiProperty() title!: string
  @ApiProperty() location!: string
  @ApiProperty({ format: 'date-time' }) startsAt!: string
}

export class LatestOrganizedActivityDto {
  @ApiProperty() id!: string
  @ApiProperty() title!: string
  @ApiProperty() activeRegistrationCount!: number
  @ApiProperty({ type: Number, nullable: true }) capacity!: number | null
}

export class MyActivitySummaryDto {
  @ApiProperty() registeredCount!: number
  @ApiProperty() organizedCount!: number
  @ApiProperty({ type: NextRegisteredActivityDto, nullable: true }) nextRegistration!: NextRegisteredActivityDto | null
  @ApiProperty({ type: LatestOrganizedActivityDto, nullable: true }) latestOrganized!: LatestOrganizedActivityDto | null
}

export class RegistrationPrefillDto {
  @ApiProperty({ description: '本人最近成功提交的报名联系手机号，首次报名使用当前绑定手机号' })
  contactPhone!: string

  @ApiProperty({ type: [AnswerInput], description: '本场可复用字段的预填值。无稳定字段标识的普通题目不会返回。' })
  answers!: AnswerInput[]
}

export class RegistrationDto {
  @ApiProperty({ enum: ['ordinary', 'invited_free'] }) feeQualification!: 'ordinary' | 'invited_free'
  @ApiProperty()
  id!: string

  @ApiProperty()
  activityId!: string

  @ApiProperty({ enum: ['active', 'cancelled'] })
  status!: string

  @ApiProperty()
  contactPhone!: string

  @ApiProperty({ type: [AnswerInput] })
  answers!: AnswerInput[]

  @ApiProperty()
  currentRegisteredAt!: string

  @ApiProperty({
    nullable: true,
    type: String
  })
  cancelledAt!: string | null
}

export class MyRegistrationDto extends RegistrationDto {
  @ApiProperty({ type: ActivityDto })
  activity!: ActivityDto
}

export class ActivityCountsDto {
  @ApiProperty() all!: number
  @ApiProperty() ongoing!: number
  @ApiProperty() upcoming!: number
  @ApiProperty() ended!: number
  @ApiProperty() cancelled!: number
  @ApiProperty() draft!: number
  @ApiProperty() removed!: number
}

export class RegistrationListDto {
  @ApiProperty() hasMore!: boolean
  @ApiProperty() total!: number
  @ApiProperty() activeCount!: number
  @ApiProperty({ type: () => ActivityCountsDto }) counts!: ActivityCountsDto
  @ApiProperty({ type: [MyRegistrationDto] })
  items!: MyRegistrationDto[]
}

export class PublicRegistrationAnswerDto extends AnswerInput {
  @ApiProperty() prompt!: string
}

export class PublicRosterMemberDto extends PublicMemberDto {
  @ApiProperty({ type: [PublicRegistrationAnswerDto] }) publicAnswers!: PublicRegistrationAnswerDto[]
}

export class PublicRosterDto {
  @ApiProperty() hasMore!: boolean
  @ApiProperty() total!: number
  @ApiProperty({ type: [PublicRosterMemberDto] })
  items!: PublicRosterMemberDto[]
}



export class OkDto {
  @ApiProperty()
  ok!: boolean
}

export class ErrorDto {
  @ApiProperty()
  code!: string

  @ApiProperty()
  message!: string

  @ApiProperty()
  requestId!: string
}
