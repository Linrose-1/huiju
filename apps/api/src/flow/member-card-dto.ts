import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEmail, IsIn, IsNotEmpty, IsString, Matches, MaxLength, ValidateIf } from 'class-validator'
import { friendCardFields, type FriendCardField } from '../database/schema/social.js'

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value

export class ProfileDetailsInput {
  @ApiProperty({ maxLength: 100 }) @Transform(trim) @IsString() @MaxLength(100)
  realName!: string

  @ApiProperty({ maxLength: 320 }) @Transform(trim) @IsString() @MaxLength(320)
  @ValidateIf((_object, value) => value !== '') @IsEmail()
  email!: string

  @ApiProperty({ maxLength: 100 }) @Transform(trim) @IsString() @MaxLength(100)
  hometown!: string

  @ApiPropertyOptional({ maxLength: 100 }) @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim) @IsString() @MaxLength(100) industry?: string

  @ApiPropertyOptional({ description: '家乡地级市行政区划代码，空字符串清除' })
  @ValidateIf((_object, value) => value !== undefined) @IsString() @Matches(/^(?:[1-9]\d{5})?$/)
  hometownCityCode?: string

  @ApiPropertyOptional({ type: [String], maxItems: 20 }) @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => Array.isArray(value) ? value.map(item => typeof item === 'string' ? item.trim() : item) : value)
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @IsNotEmpty({ each: true }) @MaxLength(100, { each: true })
  schools?: string[]

  @ApiProperty({ maxLength: 2000 }) @Transform(trim) @IsString() @MaxLength(2000)
  bio!: string

  @ApiProperty({ maxLength: 2000 }) @Transform(trim) @IsString() @MaxLength(2000)
  resources!: string

  @ApiProperty({ maxLength: 2000 }) @Transform(trim) @IsString() @MaxLength(2000)
  needs!: string

  @ApiPropertyOptional({ maxLength: 100 }) @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim) @IsString() @MaxLength(100) wechatId?: string

  @ApiPropertyOptional({ maxLength: 50 }) @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim) @IsString() @MaxLength(50) personalTag?: string
}

export class ProfileDetailsDto {
  @ApiProperty({ type: String, nullable: true }) industry!: string | null
  @ApiProperty({ type: String, nullable: true }) hometownCityCode!: string | null
  @ApiProperty({ type: [String] }) schools!: string[]
  @ApiProperty({ type: String, nullable: true }) realName!: string | null
  @ApiProperty({ type: String, nullable: true }) email!: string | null
  @ApiProperty({ type: String, nullable: true }) hometown!: string | null
  @ApiProperty({ type: String, nullable: true }) bio!: string | null
  @ApiProperty({ type: String, nullable: true }) resources!: string | null
  @ApiProperty({ type: String, nullable: true }) needs!: string | null
  @ApiProperty({ type: String, nullable: true }) wechatId!: string | null
  @ApiProperty({ type: String, nullable: true }) personalTag!: string | null
  @ApiProperty({ type: String, nullable: true }) wechatQrUrl!: string | null
}

export class CardSettingsDto {
  @ApiProperty() @IsBoolean() showRealName!: boolean
  @ApiProperty() @IsBoolean() showEmail!: boolean
  @ApiProperty() @IsBoolean() showBoundPhone!: boolean
  @ApiProperty() @IsBoolean() showHometown!: boolean
  @ApiProperty() @IsBoolean() showBio!: boolean
  @ApiProperty() @IsBoolean() showResources!: boolean
  @ApiProperty() @IsBoolean() showNeeds!: boolean
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsBoolean() showWechatId?: boolean
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsBoolean() showWechatQr?: boolean
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsBoolean() showPersonalTag?: boolean
  @ApiPropertyOptional({ enum: friendCardFields, isArray: true })
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayUnique() @ArrayMaxSize(friendCardFields.length) @IsIn(friendCardFields, { each: true })
  friendFields?: FriendCardField[]
}

const cardModes = ['simple', 'full'] as const
export type CardMode = typeof cardModes[number]
export class CardModeQuery {
  @ApiPropertyOptional({ enum: cardModes })
  @ValidateIf((_object, value) => value !== undefined) @IsIn(cardModes)
  mode?: CardMode
}

export class MemberCardDto {
  @ApiProperty({ type: String, nullable: true }) avatarUrl!: string | null
  @ApiProperty() displayName!: string
  @ApiPropertyOptional({ type: String, nullable: true }) realName?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) email?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) boundPhone?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) hometown?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) bio?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) resources?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) needs?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) wechatId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) personalTag?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) wechatQrUrl?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) industry?: string | null
  @ApiPropertyOptional({ type: [String] }) schools?: string[]
}

export class WechatQrDto {
  @ApiProperty({ type: String, nullable: true }) wechatQrUrl!: string | null
}
