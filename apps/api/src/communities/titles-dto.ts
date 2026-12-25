import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,ValidateNested } from 'class-validator'
import { titleScopes } from '../database/schema/titles.js'
import { PageQuery } from '../flow/pagination.js'

class Version {
  @ApiProperty() @IsInt() @Min(1) version!:number
}
export class TitleSettings extends Version {
  @ApiProperty() @IsString() @MaxLength(32) shortName!:string
  @ApiProperty() @IsBoolean() automatic!:boolean
  @ApiProperty() @Matches(/^(?:[a-f0-9-]{36})?$/) defaultId!:string
  @ApiProperty({enum:titleScopes}) @IsIn(titleScopes) scope!:typeof titleScopes[number]
  @ApiProperty() @IsBoolean() circle!:boolean
}
export class TitleEdit extends Version {
  @ApiProperty() @Matches(/^(?:[a-f0-9-]{36})?$/) id!:string
  @ApiProperty() @IsString() @MaxLength(48) @Matches(/\S/) name!:string
  @ApiProperty() @IsInt() @Min(0) @Max(999999) sort!:number
  @ApiProperty() @IsBoolean() active!:boolean
}
export class TitleName {
  @ApiProperty() id!:string
  @ApiProperty() name!:string
}
export class TitleItem extends TitleName {
  @ApiProperty() sort!:number
  @ApiProperty() active!:boolean
}
export class TitlePage {
  @ApiProperty({type:[TitleItem]}) items!:TitleItem[]
  @ApiProperty() hasMore!:boolean
  @ApiProperty({type:TitleSettings}) settings!:TitleSettings
  @ApiProperty() defaultName!:string
}
export class TitleTarget {
  @ApiProperty() @IsUUID() memberId!:string
  @ApiProperty() @Matches(/^(?:[a-f0-9-]{36})?$/) revision!:string
}
export class Appointment extends Version {
  @ApiProperty({type:[TitleTarget]}) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100)
  @ValidateNested({each:true}) @Type(()=>TitleTarget) targets!:TitleTarget[]
  @ApiProperty({type:[String]}) @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all',{each:true}) ids!:string[]
}
export class TitleMember extends TitleTarget {
  @ApiProperty() number!:string
  @ApiProperty() name!:string
  @ApiProperty({type:[TitleName]}) titles!:TitleName[]
}
export class TitleMembersQuery extends PageQuery {
  @ApiPropertyOptional() @IsOptional() @IsUUID() memberId?:string
}
export class TitleMembersPage extends Version {
  @ApiPropertyOptional() shortName?:string
  @ApiProperty({type:[TitleMember]}) items!:TitleMember[]
  @ApiProperty() hasMore!:boolean
}
export class TitleEvent {
  @ApiProperty() id!:string
  @ApiProperty() name!:string
  @ApiProperty() action!:string
  @ApiProperty() before!:string
  @ApiProperty() after!:string
  @ApiProperty() time!:string
}
export class TitleHistoryPage {
  @ApiProperty({type:[TitleEvent]}) items!:TitleEvent[]
  @ApiProperty() hasMore!:boolean
}
