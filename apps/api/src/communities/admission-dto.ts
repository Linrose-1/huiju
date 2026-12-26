import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Equals, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator'
import { PageQuery } from '../flow/pagination.js'
export class DiscoveryQuery extends PageQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) q?: string
}
export class DiscoveryItem {
  @ApiProperty() id!: string
  @ApiProperty() name!: string
  @ApiProperty({enum:['free','review','invitation']}) join!: 'free'|'review'|'invitation'
}
export class DiscoveryDto {
  @ApiProperty({type:[DiscoveryItem]}) items!: DiscoveryItem[]
  @ApiProperty() hasMore!: boolean
}
export class AdmissionDto extends DiscoveryItem {
  @ApiProperty() version!: number
  @ApiProperty() joined!: boolean
  @ApiProperty() registered!: boolean
  @ApiProperty() canInvite!: boolean
  @ApiProperty() canLeave!: boolean
  @ApiProperty() invitation!: boolean
  @ApiProperty() chair!: boolean
  @ApiProperty({enum:['none','pending','approved','rejected']}) state!: 'none'|'pending'|'approved'|'rejected'
}
export class ConfirmAdmission {
  @ApiProperty() @Equals(true) confirmed!: boolean
  @ApiProperty() @IsInt() @Min(1) version!: number
}
export class InvitationDto {
  @ApiProperty() scene!: string
  @ApiPropertyOptional() image?: string
}
export class JoinItem {
  @ApiPropertyOptional({description:'申请由当前审核人本人发起，不可自审'}) ownApplication?: boolean
  @ApiProperty() id!: string
  @ApiProperty() number!: string
  @ApiProperty() name!: string
  @ApiProperty() createdAt!: string
  @ApiProperty() invited!: boolean
}
export class JoinQueueQuery extends PageQuery {
  @ApiPropertyOptional({enum:['newest'],description:'传 newest 按申请时间倒序，默认先到先审'}) @IsOptional() @IsIn(['newest']) order?: 'newest'
  @ApiPropertyOptional({description:'仅查询当前社群的指定待审入群申请'}) @IsOptional() @IsUUID() target?: string
}
export class JoinQueueDto {
  @ApiProperty({type:[JoinItem]}) items!: JoinItem[]
  @ApiProperty() hasMore!: boolean
  @ApiPropertyOptional() total?: number
}
export class JoinDecision {
  @ApiProperty() @IsUUID('4') id!: string
  @ApiProperty() @IsBoolean() approve!: boolean
}
export class MyRequest {
  @ApiProperty() id!: string
  @ApiProperty() communityId!: string
  @ApiProperty() name!: string
  @ApiProperty({enum:['pending','approved','rejected']}) state!: 'pending'|'approved'|'rejected'
  @ApiProperty() createdAt!: string
}
export class MyRequestsDto {
  @ApiProperty({type:[MyRequest]}) items!: MyRequest[]
  @ApiProperty() hasMore!: boolean
}
