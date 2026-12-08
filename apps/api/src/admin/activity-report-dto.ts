import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsString, Max, MaxLength, Min } from 'class-validator'

const registrationStatuses = ['all', 'active', 'cancelled'] as const
type RegistrationStatus = typeof registrationStatuses[number]
const maxExportColumns = 108 // 100 activity questions plus eight fixed fields.
export class ActivityReportDto {
  @ApiProperty() id!: string
  @ApiProperty() title!: string
  @ApiProperty() consultationContact!: string
  @ApiProperty() views!: number
  @ApiProperty() visitors!: number
  @ApiProperty() activeRegistrations!: number
  @ApiProperty() attendedMembers!: number
  @ApiProperty({ type: Number, nullable: true }) conversionRate!: number | null
  @ApiProperty() reviewCount!: number
  @ApiProperty({ type: Number, nullable: true }) averageScore!: number | null
}
export class ActivityRegistrationQuery {
  @ApiPropertyOptional({ type: Number, default: 0 }) @Type(()=>Number) @IsInt() @Min(0) @Max(1000000) offset: number = 0
  @ApiPropertyOptional({ enum: registrationStatuses, default: 'all' }) @IsIn(registrationStatuses) status: RegistrationStatus = 'all'
}

export class ActivityRegistrationExportInput {
  @ApiProperty({ enum: registrationStatuses }) @IsIn(registrationStatuses) status!: RegistrationStatus

  @ApiProperty({ type: [String], minItems: 1, maxItems: maxExportColumns, uniqueItems: true })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(maxExportColumns) @ArrayUnique() @IsString({ each: true }) @MaxLength(45, { each: true })
  columns!: string[]
}

export class ActivityRegistrationExportColumnDto {
  @ApiProperty() key!: string
  @ApiProperty() label!: string
}

export class ActivityRegistrationExportOptionsDto {
  @ApiProperty({ type: [ActivityRegistrationExportColumnDto] }) columns!: ActivityRegistrationExportColumnDto[]
  @ApiPropertyOptional({ description: '当前 API 支持报名名单图片导出。缺省视为未启用。' }) imageAvailable?: boolean
}

export class ActivityRegistrationExportImageDataDto {
  @ApiProperty() filenameStem!: string
  @ApiProperty({ type: [String] }) headers!: string[]
  @ApiProperty({ type: 'array', items: { type: 'array', items: { type: 'string', nullable: true } } })
  rows!: (string | null)[][]
}

export class ActivityRegistrationAnswerDto {
  @ApiProperty() questionId!: string
  @ApiProperty() prompt!: string
  @ApiProperty() type!: string
  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }) answer!: string | string[]
}
export class ActivityRegistrationDto {
  @ApiProperty() id!: string
  @ApiProperty() memberId!: string
  @ApiProperty() memberNumber!: string
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null
  @ApiProperty() status!: string
  @ApiProperty() contactPhone!: string
  @ApiProperty() registeredAt!: string
  @ApiProperty({ type: String, nullable: true }) cancelledAt!: string | null
  @ApiProperty() attended!: boolean
  @ApiProperty({ type: String, nullable: true }) attendedAt!: string | null
  @ApiProperty({ type: [ActivityRegistrationAnswerDto] }) answers!: ActivityRegistrationAnswerDto[]
}
export class ActivityRegistrationListDto {
  @ApiProperty({ type: [ActivityRegistrationDto] }) items!: ActivityRegistrationDto[]
  @ApiProperty() total!: number
  @ApiProperty() hasMore!: boolean
}
export class BasicActivitySummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string
  @ApiProperty() title!: string
  @ApiProperty({ enum: ['published', 'cancelled', 'removed'] }) status!: 'published' | 'cancelled' | 'removed'
  @ApiProperty({ format: 'date-time' }) startsAt!: string
  @ApiProperty({ format: 'date-time' }) endsAt!: string
  @ApiProperty() registrationCount!: number
  @ApiProperty() attendanceCount!: number
}

export class BasicActivitySummaryListDto {
  @ApiProperty({ type: [BasicActivitySummaryDto] }) items!: BasicActivitySummaryDto[]
  @ApiProperty() hasMore!: boolean
}
