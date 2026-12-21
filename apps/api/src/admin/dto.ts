import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator'
import { adminRoles, assignableAdminRoles, openingAccessLevels } from '../database/schema/admin.js'

export type AssignableAdminRole = typeof assignableAdminRoles[number]

export class AdminLoginInput {
  @ApiProperty({ minLength: 3, maxLength: 64 })
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsString() @Matches(/^[a-z0-9][a-z0-9_.-]{2,63}$/) username!: string
  @ApiProperty({ maxLength: 128 }) @IsString() @MinLength(1) @MaxLength(128) password!: string
}
export class AdminTemporaryPasswordInput {
  @ApiProperty({ minLength: 12, maxLength: 128 }) @IsString() @MinLength(12) @MaxLength(128) temporaryPassword!: string
}
export class AdminCreateInput extends AdminTemporaryPasswordInput {
  @ApiProperty({ minLength: 3, maxLength: 64 })
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsString() @Matches(/^[a-z0-9][a-z0-9_.-]{2,63}$/) username!: string
  @ApiProperty({ maxLength: 100 })
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(100) displayName!: string
  @ApiPropertyOptional({ enum: assignableAdminRoles, default: 'operator' })
  @ValidateIf((_object, value) => value !== undefined) @IsIn(assignableAdminRoles) role?: AssignableAdminRole
}
export class AdminRoleInput {
  @ApiProperty({ enum: assignableAdminRoles }) @IsIn(assignableAdminRoles) role!: AssignableAdminRole
}
export class AdminPasswordInput {
  @ApiProperty({ maxLength: 128 }) @IsString() @MinLength(1) @MaxLength(128) currentPassword!: string
  @ApiProperty({ minLength: 12, maxLength: 128 }) @IsString() @MinLength(12) @MaxLength(128) newPassword!: string
}
export class AdminStatusInput {
  @ApiProperty() @IsBoolean() active!: boolean
}
export class AdminOpeningAccessInput {
  @ApiProperty({ enum: openingAccessLevels }) @IsIn(openingAccessLevels) access!: typeof openingAccessLevels[number]
  @ApiProperty({ enum: openingAccessLevels }) @IsIn(openingAccessLevels) expected!: typeof openingAccessLevels[number]
  @ApiProperty({ enum: assignableAdminRoles }) @IsIn(assignableAdminRoles) role!: AssignableAdminRole
}
export class AdminAccountDto {
  @ApiPropertyOptional({ enum: openingAccessLevels }) openingAccess?: typeof openingAccessLevels[number]
  @ApiProperty() id!: string
  @ApiProperty() username!: string
  @ApiProperty() displayName!: string
  @ApiProperty({ enum: adminRoles }) role!: typeof adminRoles[number]
  @ApiProperty() active!: boolean
  @ApiProperty() mustChangePassword!: boolean
  @ApiProperty() createdAt!: string
}
export class AdminSessionDto {
  @ApiProperty({ type: AdminAccountDto }) account!: AdminAccountDto
  @ApiProperty() csrfToken!: string
}
export class AdminAccountListDto {
  @ApiProperty({ type: [AdminAccountDto] }) items!: AdminAccountDto[]
  @ApiProperty() hasMore!: boolean
}
