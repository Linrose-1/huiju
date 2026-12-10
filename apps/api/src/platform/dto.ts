import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator'

export class ContentInput {
  @ApiProperty() @IsString() @Length(1, 200) @Matches(/\S/) activityText!: string
  @ApiProperty() @IsString() @Length(1, 200) @Matches(/\S/) assistantText!: string
}
export class ContentDto extends ContentInput {
  @ApiProperty() canEdit!: boolean
}
export class EditorInput {
  @ApiProperty() @IsBoolean() enabled!: boolean
}
export class ConsentInput {
  @ApiProperty() @IsString() @Length(1, 64) termsVersion!: string
  @ApiProperty() @IsString() @Length(1, 64) privacyVersion!: string
}
export class LegalDocumentDto {
  @ApiProperty() version!: string
  @ApiProperty() title!: string
  @ApiProperty({ description: 'Readable plain-text body, including for clients without rich-text support.' }) body!: string
  @ApiPropertyOptional({ description: 'Optional structured body encoded as legal-rich-v1, a newline, and a JSON array of blocks.' }) richBody?: string
}
export class LegalDto {
  @ApiProperty() development!: boolean
  @ApiProperty({ type: LegalDocumentDto }) terms!: LegalDocumentDto
  @ApiProperty({ type: LegalDocumentDto }) privacy!: LegalDocumentDto
}
export class LegalDraftInput {
  @ApiProperty() @IsString() @Length(1, 64) baseVersion!: string
  @ApiProperty({ type: String, nullable: true }) @ValidateIf((_, v) => v !== null) @IsUUID('4') draftVersion!: string | null
  @ApiProperty({ maxLength: 20000 }) @IsString() @Length(1, 20000) @Matches(/\S/) termsBody!: string
  @ApiProperty({ maxLength: 20000 }) @IsString() @Length(1, 20000) @Matches(/\S/) privacyBody!: string
}
export class LegalPublishInput {
  @ApiProperty() @IsString() @Length(1, 64) baseVersion!: string
  @ApiProperty() @IsUUID('4') draftVersion!: string
}
export class LegalDraftDto {
  @ApiProperty() draftVersion!: string
  @ApiProperty() termsBody!: string
  @ApiProperty() privacyBody!: string
  @ApiProperty() editorName!: string
  @ApiProperty() editedAt!: string
}
export class AdminLegalDto extends LegalDto {
  @ApiProperty({ type: LegalDraftDto, nullable: true }) draft!: LegalDraftDto | null
}
export class LegalHistoryItemDto {
  @ApiProperty() version!: string
  @ApiProperty() termsBody!: string
  @ApiProperty() privacyBody!: string
  @ApiProperty() editorName!: string
  @ApiProperty() publisherName!: string
  @ApiProperty() publishedAt!: string
}
export class LegalHistoryDto {
  @ApiProperty({ type: [LegalHistoryItemDto] }) items!: LegalHistoryItemDto[]
  @ApiProperty() hasMore!: boolean
}
export class AuditDto {
  @ApiProperty() id!: string
  @ApiProperty({ enum: ['admin', 'member'] }) actorType!: string
  @ApiProperty() actorId!: string
  @ApiProperty() actorName!: string
  @ApiProperty({ enum: ['content', 'editor'] }) action!: string
  @ApiProperty({ type: String, nullable: true }) targetMemberId!: string | null
  @ApiProperty({ type: String, nullable: true }) targetMemberNumber!: string | null
  @ApiProperty({ type: Object }) before!: Record<string, string | boolean>
  @ApiProperty({ type: Object }) after!: Record<string, string | boolean>
  @ApiProperty() createdAt!: string
}
export class AuditListDto {
  @ApiProperty({ type: [AuditDto] }) items!: AuditDto[]
  @ApiProperty() hasMore!: boolean
}
export class EditorDto {
  @ApiProperty() memberId!: string
  @ApiProperty() memberNumber!: string
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null
  @ApiProperty() enabled!: boolean
}
export class EditorListDto {
  @ApiProperty({ type: [EditorDto] }) items!: EditorDto[]
  @ApiProperty() hasMore!: boolean
}
