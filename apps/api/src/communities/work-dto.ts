import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize,ArrayUnique,IsArray,IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator'
import { PageQuery } from '../flow/pagination.js'
import { AvatarInput } from '../flow/dto.js'
export const sections = ["members.stats","members.active","members.list","members.profile","members.rank","members.links","members.actions","members.free","members.register","members.revoke","members.remove","activity.stats","activity.list","activity.roster","activity.moderate","activity.feedback","reviews","circle.stats","circle.list","circle.review","circle.moderate","fees.follow","fees.review","fees.ledger","fees.settings","registrations"] as const
export class WorkInput extends PageQuery {
  @ApiProperty({enum:sections}) @IsIn(sections) section!:typeof sections[number]
  @ApiPropertyOptional() @IsOptional() @IsUUID() activity?:string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() download?:boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() upcoming?:boolean
  @ApiPropertyOptional({enum:['all','active','cancelled']}) @IsOptional() @IsIn(['all','active','cancelled']) status?:'all'|'active'|'cancelled'
  @ApiPropertyOptional({enum:['excel','image']}) @IsOptional() @IsIn(['excel','image']) format?:'excel'|'image'
  @ApiPropertyOptional({type:[Number]}) @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsInt({each:true}) @Min(0,{each:true}) fields?:number[]
  @ApiPropertyOptional({type:[String]}) @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({each:true}) expected?:string[]
}
export class ProofInput {
  @ApiProperty() @IsUUID() target!:string
}
const operations = ['register','revoke','remove','free','paid','unpublish','restore','hideComment','hideReview','removePost','restorePost'] as const
export class WorkAction extends ProofInput {
  @ApiProperty({enum:operations}) @IsIn(operations) action!:typeof operations[number]
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?:string
}
export class WorkRow {
  @ApiProperty() id!:string
  @ApiProperty({type:[String]}) cells!:string[]
  @ApiPropertyOptional({enum:[...operations,'open']}) action?:typeof operations[number]|'open'
}
export class WorkPage {
  @ApiPropertyOptional() file?:string
  @ApiProperty({type:[String]}) columns!:string[]
  @ApiProperty({type:[WorkRow]}) items!:WorkRow[]
  @ApiProperty() hasMore!:boolean
  @ApiPropertyOptional() note?:string
  @ApiPropertyOptional() qr?:string
}
export class WorkImage {
  @ApiProperty() image!:string
}
export class OfficeFeeInput {
  @ApiProperty({enum:['free','paid']}) @IsIn(['free','paid']) mode!:'free'|'paid'
  @ApiProperty() @IsInt() @Min(0) @Max(2147483647) amountCents!:number
  @ApiProperty() @IsString() @MaxLength(1000) instructions!:string
  @ApiProperty() @IsString() @MaxLength(30) version!:string
  @ApiPropertyOptional({type:AvatarInput}) @IsOptional() @ValidateNested() @Type(()=>AvatarInput) qr?:AvatarInput
}
