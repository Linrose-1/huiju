import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator'

export class OfficePasswordInput {
  @ApiProperty() @IsString() @Length(12,128) password!: string
}
export class OfficeLoginInput {
  @ApiProperty() @Matches(/^[A-Za-z0-9_.-]{1,64}$/) username!: string
  @ApiProperty() @IsString() @Length(1,128) password!: string
  @ApiProperty({ enum: ['personal', 'linked'] }) @IsIn(['personal', 'linked']) method!: 'personal' | 'linked'
}
export class OfficeLoginDto {
  @ApiProperty() token!: string
  @ApiProperty() displayName!: string
}
export class OfficeCodeDto {
  @ApiProperty() image!: string
  @ApiProperty() secret!: string
  @ApiProperty() expiresAt!: string
}
export class OfficeScene {
  @ApiProperty() @Matches(/^s[a-f0-9]{24}$/) scene!: string
}
export class OfficeChallengeDto {
  @ApiProperty() binding!: boolean
  @ApiProperty() account!: string
  @ApiProperty() member!: string
  @ApiProperty() expiresAt!: string
}
export class OfficeConfirm extends OfficeScene {
  @ApiProperty() @IsBoolean() accept!: boolean
}
export class OfficePoll {
  @ApiProperty() @Matches(/^[a-f0-9]{64}$/) secret!: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() accept?: boolean
}
export class OfficePollDto {
  @ApiProperty({ enum: ['waiting','confirm','done'] }) status!: 'waiting' | 'confirm' | 'done'
  @ApiPropertyOptional() displayName?: string
  @ApiPropertyOptional() token?: string
}
export class OfficeRightsDto {
  @ApiProperty({enum:['chair','operator','assistant']}) role!: 'chair'|'operator'|'assistant'
  @ApiProperty({type:[String]}) permissions!: string[]
  @ApiProperty() revision!: string
  @ApiProperty() owner!: boolean
}
export class OfficeSummaryDto extends OfficeRightsDto {
  @ApiProperty() communityId!: string
  @ApiProperty() name!: string
  @ApiProperty({ enum: ['private', 'open'] }) operatingMode!: 'private' | 'open'
  @ApiProperty() joined!: boolean
  @ApiProperty() registered!: boolean
}
export class OfficeListDto {
  @ApiPropertyOptional({description:'当前电脑端操作者的会员 ID，用于隔离本地草稿'}) actorId?: string
  @ApiProperty({ type: [OfficeSummaryDto] }) items!: OfficeSummaryDto[]
  @ApiProperty() hasMore!: boolean
}
