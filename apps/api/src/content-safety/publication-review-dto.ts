import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsString, Length, Max, Min } from 'class-validator'

export class ReplacePublicationImageInput {
  @ApiProperty({ minimum: 0, maximum: 9 })
  @IsInt()
  @Min(0)
  @Max(9)
  index!: number

  @ApiProperty()
  @IsString()
  @Length(1, 200)
  reference!: string
}

export class PublicationReviewDto {
  @ApiProperty({ format: 'uuid' }) id!: string
  @ApiProperty({ enum: ['activity', 'circle'] }) kind!: 'activity' | 'circle'
  @ApiProperty({ format: 'uuid' }) targetId!: string
  @ApiProperty() title!: string
  @ApiProperty({ enum: ['pending', 'published', 'needs_replacement', 'failed'] })
  state!: 'pending' | 'published' | 'needs_replacement' | 'failed'
  @ApiProperty({ type: [Number] }) rejectedIndices!: number[]
  @ApiProperty({ type: [String] }) references!: string[]
  @ApiProperty() referenceCount!: number
  @ApiPropertyOptional({ type: String, nullable: true }) message?: string | null
}

export class PublicationReviewListDto {
  @ApiProperty({ type: [PublicationReviewDto] }) items!: PublicationReviewDto[]
  @ApiProperty() hasMore!: boolean
}
