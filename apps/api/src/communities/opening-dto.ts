import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Min } from 'class-validator'
import { openingStates } from '../database/schema/community-office.js'
import { PageQuery } from '../flow/pagination.js'

export class OpeningGateDto {
  @ApiProperty() @IsBoolean() enabled!: boolean
  @ApiProperty() @IsInt() @Min(0) version!: number
}
export class OpeningInput {
  @ApiProperty() @IsUUID('4') id!: string
  @ApiProperty() @IsInt() @Min(0) version!: number
  @ApiProperty() @IsString() @Length(2, 64) @Matches(/\S.*\S/) name!: string
  @ApiProperty() @Matches(/^\+?\d[0-9 -]{5,29}\d$/) contact!: string
}
export class PilotInput extends OpeningInput {
  @ApiProperty() @IsString() @Length(1, 32) memberNumber!: string
  @ApiProperty() @Matches(/^[A-Z]{2}$/) prefix!: string
}
export class OpeningDecision {
  @ApiProperty() @IsInt() @Min(1) version!: number
  @ApiProperty() @IsBoolean() approve!: boolean
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0,300) reason?: string
}
export class OpeningQuery extends PageQuery {
  @ApiPropertyOptional({ enum: openingStates }) @IsOptional() @IsIn(openingStates) state?: typeof openingStates[number]
}
export class PlatformOpeningQuery extends OpeningQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0,64) q?:string
  @ApiPropertyOptional({enum:['pilot','self']}) @IsOptional() @IsIn(['pilot','self']) channel?:'pilot'|'self'
  @ApiPropertyOptional({enum:['pending','payment','refund']}) @IsOptional() @IsIn(['pending','payment','refund']) billing?:'pending'|'payment'|'refund'
}
export class OpeningDto {
  @ApiPropertyOptional({description:'仅平台高级管理员可见的当前服务或收退款状态'}) subscriptionStatus?:string
  @ApiPropertyOptional({enum:['payment','refund','recovery']}) billingAction?:'payment'|'refund'|'recovery'
  @ApiProperty() id!: string
  @ApiProperty() version!: number
  @ApiProperty() name!: string
  @ApiProperty() contact!: string
  @ApiProperty() applicant!: string
  @ApiProperty() memberNumber!: string
  @ApiProperty({ enum: ['pilot', 'self'] }) channel!: 'pilot' | 'self'
  @ApiProperty({ enum: openingStates }) state!: typeof openingStates[number]
  @ApiProperty({ type: String, nullable: true }) reason!: string | null
  @ApiProperty({ type: String, nullable: true }) communityId!: string | null
  @ApiProperty() updatedAt!: string
}
export class OpeningListDto extends OpeningGateDto {
  @ApiProperty({ type: [OpeningDto] }) items!: OpeningDto[]
  @ApiProperty() hasMore!: boolean
}
