import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { ArrayMaxSize, ArrayUnique, IsInt, Min, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator'
import { ReaderDto } from '../flow/reading-dto.js'
import { PageQuery } from '../flow/pagination.js'
export const categories = ['park', 'operation', 'service', 'store'] as const
export const subtypes = ['rent', 'sale', 'transfer', 'seek_rent', 'buy'] as const
export class CircleQuery extends PageQuery {
  @ApiPropertyOptional({ maxLength: 32, description: '指定社群，服务端重新核验可见范围' }) @IsOptional() @Matches(/^[A-Za-z0-9_-]{1,32}$/) communityId?: string
  @ApiPropertyOptional({ enum: ['all', ...categories], default: 'all' }) @IsOptional() @IsIn(['all', ...categories]) category: string = 'all'
}
export class CirclePublicQuery extends CircleQuery {
  @ApiPropertyOptional({ enum: ['true', 'false'] }) @IsOptional() @IsIn(['true', 'false']) following?: 'true' | 'false'
}
export class CircleWriteInput {
  @ApiPropertyOptional({enum:['members','registered','platform']}) @IsOptional() @IsIn(['members','registered','platform']) visibility?: 'members'|'registered'|'platform'
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) policyVersion?: number
  @ApiPropertyOptional({ maxLength: 32, description: '指定社群，服务端重新核验可见范围' }) @IsOptional() @Matches(/^[A-Za-z0-9_-]{1,32}$/) communityId?: string
  @ApiProperty() @IsUUID() requestId!: string
  @ApiProperty({ enum: categories }) @IsIn(categories) category!: typeof categories[number]
  @ApiPropertyOptional({ enum: subtypes, nullable: true }) @IsOptional() @IsIn(subtypes) subtype?: typeof subtypes[number] | null
  @ApiProperty() @IsString() @Length(1, 200) @Matches(/\S/) title!: string
  @ApiProperty() @IsString() @Length(1, 10000) @Matches(/\S/) body!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @Length(0, 500) location?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @Length(0, 100) area?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @Length(0, 200) price?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) validUntil?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @Length(0, 200) storeName?: string | null
  @ApiProperty({ type: [String], maxItems: 6 }) @IsArray() @ArrayMaxSize(6) @ArrayUnique() @IsUUID(undefined, { each: true }) imageIds!: string[]
}
export class CircleIntentInput {
  @ApiProperty() @IsUUID() requestId!: string
  @ApiProperty() @IsString() @Length(6, 32) @Matches(/^\+?[0-9][0-9 ()-]{4,30}[0-9]$/) phone!: string
}
export class CircleIntentQuery extends PageQuery {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() intentId?: string
}
export class CircleCommentQuery extends PageQuery {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() commentId?: string
}
export class CircleCommentInput {
  @ApiProperty() @IsString() @Length(1, 1000) @Matches(/\S/) body!: string
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() parentId?: string
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() requestId?: string
}
export class CircleCommentAuthorDto {
  @ApiProperty({required:false}) identityLabel?:string
  @ApiProperty() memberId!: string
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null
  @ApiProperty({ type: String, nullable: true }) avatarUrl!: string | null
}
export class CircleCommentDto {
  @ApiProperty() id!: string
  @ApiProperty() body!: string
  @ApiProperty({ type: String, nullable: true }) parentId!: string | null
  @ApiPropertyOptional({ type: String, description: '被回复评论作者的公开名称' }) replyToDisplayName?: string
  @ApiProperty({ type: CircleCommentAuthorDto }) author!: CircleCommentAuthorDto
  @ApiProperty({ format: 'date-time' }) createdAt!: string
}
export class CircleCommentListDto {
  @ApiProperty({ type: [CircleCommentDto] }) items!: CircleCommentDto[]
  @ApiProperty() hasMore!: boolean
  @ApiProperty() nextOffset!: number
}
export class CircleInboxItemDto {
  @ApiProperty() id!: string
  @ApiProperty({ enum: ['comment', 'reply', 'friend_request', 'intent'] }) kind!: 'comment' | 'reply' | 'friend_request' | 'intent'
  @ApiPropertyOptional({ format: 'uuid' }) postId?: string
  @ApiPropertyOptional({ format: 'uuid' }) commentId?: string
  @ApiPropertyOptional({ format: 'uuid' }) intentId?: string
  @ApiProperty() summary!: string
}
export class CircleInboxDto {
  @ApiProperty({ type: [CircleInboxItemDto] }) items!: CircleInboxItemDto[]
  @ApiProperty() total!: number
  @ApiProperty() hasMore!: boolean
}
export class CircleReasonInput {
  @ApiProperty() @IsString() @Length(1, 1000) @Matches(/\S/) reason!: string
}
export class CircleAuthorDto {
  @ApiProperty({required:false}) identityLabel?:string
  @ApiProperty() id!: string
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null
  @ApiProperty({ type: String, nullable: true }) avatarUrl!: string | null
}
export class CircleImageDto { @ApiProperty() id!: string; @ApiProperty() url!: string }
export class CircleRecordViewInput {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') eventId!: string
}
export class CircleReadSummaryDto {
  @ApiProperty() total!: number
  @ApiProperty({ type: [ReaderDto], maxItems: 2 }) recentReaders!: ReaderDto[]
}
export class CircleReaderDto extends ReaderDto {
  @ApiPropertyOptional() readCount?: number
  @ApiPropertyOptional({ type: String, format: 'date-time' }) lastReadAt?: string
}
export class CircleReadersListDto {
  @ApiProperty({ type: [CircleReaderDto] }) items!: CircleReaderDto[]
  @ApiProperty() total!: number
  @ApiProperty() hasMore!: boolean
}
export class CirclePostDto {
  @ApiProperty({ type: CircleReadSummaryDto }) readSummary!: CircleReadSummaryDto
  @ApiProperty() id!: string
  @ApiProperty({ enum: categories }) category!: string
  @ApiProperty({ type: String, nullable: true }) subtype!: string | null
  @ApiProperty() title!: string
  @ApiProperty() body!: string
  @ApiProperty({ type: String, nullable: true }) location!: string | null
  @ApiProperty({ type: String, nullable: true }) area!: string | null
  @ApiProperty({ type: String, nullable: true }) price!: string | null
  @ApiProperty({ type: String, nullable: true }) validUntil!: string | null
  @ApiProperty({ type: String, nullable: true }) storeName!: string | null
  @ApiProperty({ enum: ['open', 'ended', 'removed'] }) state!: string
  @ApiProperty() isOwner!: boolean
  @ApiProperty({ type: CircleAuthorDto, nullable: true }) author!: CircleAuthorDto | null
  @ApiProperty({ type: [CircleImageDto] }) images!: CircleImageDto[]
  @ApiProperty({ type: String, nullable: true }) removalReason!: string | null
  @ApiProperty() createdAt!: string
}
export class CircleListDto { @ApiProperty({ type: [CirclePostDto] }) items!: CirclePostDto[]; @ApiProperty() hasMore!: boolean }
export class CircleIntentDto {
  @ApiProperty() id!: string
  @ApiProperty({ type: CircleAuthorDto }) member!: CircleAuthorDto
  @ApiProperty() phone!: string
  @ApiProperty() createdAt!: string
}
export class CircleIntentListDto {
  @ApiProperty({ type: [CircleIntentDto] }) items!: CircleIntentDto[]
  @ApiProperty() hasMore!: boolean
  @ApiProperty() nextOffset!: number
}
export class CircleOperationDto {
  @ApiProperty() id!: string
  @ApiProperty() action!: string
  @ApiProperty() reason!: string
  @ApiProperty({ type: String, nullable: true }) actorName!: string | null
  @ApiProperty() createdAt!: string
}
export class CircleHistoryDto { @ApiProperty({ type: [CircleOperationDto] }) items!: CircleOperationDto[]; @ApiProperty() hasMore!: boolean }
