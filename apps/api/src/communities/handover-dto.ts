import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Equals, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator'
import { handoverStates } from '../database/schema/office-handover.js'

export class ChairDto {
  @ApiProperty() number!: string
  @ApiProperty() name!: string
  @ApiProperty() owner!: boolean
  @ApiProperty() self!: boolean
}
export class ChairsDto {
  @ApiProperty() total!: number
  @ApiPropertyOptional({description:'仅负责人可见，尚未过期的主动交接接收人编号'}) pendingNumber?:string
  @ApiProperty({ type: [ChairDto] }) items!: ChairDto[]
  @ApiProperty() hasMore!: boolean
}
export class ChairInput {
  @ApiProperty() @Matches(/^[a-zA-Z0-9_-]{1,32}$/) number!: string
  @ApiProperty({ enum: ['appoint','remove','transfer'] }) @IsIn(['appoint','remove','transfer']) action!: 'appoint'|'remove'|'transfer'
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1,128) password?: string
}
export class HandoverReply {
  @ApiProperty() @IsUUID('4') id!: string
  @ApiProperty({ enum: ['accept','withdraw','decline'] }) @IsIn(['accept','withdraw','decline']) action!: 'accept'|'withdraw'|'decline'
}
export class AssistedInput {
  @ApiProperty() @Matches(/^c[a-f0-9]{24}$/) communityId!: string
  @ApiProperty() @Matches(/^[a-zA-Z0-9_-]{1,32}$/) number!: string
  @ApiProperty() @IsString() @Length(6,500) @Matches(/\S.{4,}\S/s) evidence!: string
  @ApiProperty() @Equals(true) authorizedApplicant!: boolean
}
export class AssistedDecision {
  @ApiProperty() @Matches(/^c[a-f0-9]{24}$/) communityId!: string
  @ApiProperty() @IsUUID('4') id!: string
  @ApiProperty() @IsBoolean() approve!: boolean
  @ApiProperty() @IsString() @Length(2,300) @Matches(/\S.*\S/s) contact!: string
  @ApiProperty() @IsString() @Length(2,300) @Matches(/\S.*\S/s) reason!: string
  @ApiProperty() @IsBoolean() verified!: boolean
}
export class HandoverDto {
  @ApiPropertyOptional({ description: '该社群已停服，暂时不能办理交接' }) servicePaused?: boolean
  @ApiProperty() id!: string
  @ApiProperty() communityId!: string
  @ApiProperty() community!: string
  @ApiProperty() previous!: string
  @ApiProperty() next!: string
  @ApiProperty({ enum: handoverStates }) state!: typeof handoverStates[number]
  @ApiProperty() manual!: boolean
  @ApiProperty() createdAt!: string
  @ApiProperty() expiresAt!: string
  @ApiProperty() recipient!: boolean
  @ApiPropertyOptional() decision?: string
  @ApiPropertyOptional() evidence?: string
}
export class HandoversDto {
  @ApiProperty({ type: [HandoverDto] }) items!: HandoverDto[]
  @ApiProperty() hasMore!: boolean
}
