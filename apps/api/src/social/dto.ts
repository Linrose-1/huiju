import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsOptional, IsUUID } from 'class-validator'
import { PageQuery } from '../flow/pagination.js'

export const friendshipStates = ['none', 'outgoing', 'incoming', 'friends'] as const
export type FriendshipState = typeof friendshipStates[number]

export class SocialStateDto {
  @ApiProperty() following!: boolean
  @ApiProperty({ enum: friendshipStates }) friendship!: FriendshipState
}

export class FollowInput {
  @ApiProperty() @IsBoolean() following!: boolean
}

export class FriendRequestResponseInput {
  @ApiProperty() @IsBoolean() accept!: boolean
}

export class FriendRequestQuery extends PageQuery {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() requestId?: string
}

export class FriendRequestDto {
  @ApiProperty({ format: 'uuid' }) id!: string
  @ApiProperty({ format: 'uuid' }) memberId!: string
  @ApiProperty() displayName!: string
  @ApiProperty({ type: String, nullable: true }) avatarUrl!: string | null
  @ApiProperty() isRead!: boolean
}

export class FriendRequestListDto {
  @ApiProperty({ type: [FriendRequestDto] }) items!: FriendRequestDto[]
  @ApiProperty() hasMore!: boolean
}
