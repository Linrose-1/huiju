import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator'
import { PageQuery } from '../flow/pagination.js'
import { permissionKeys } from './rights.js'

export class OfficePermissionDto {
  @ApiProperty() key!:string
  @ApiProperty() group!:string
  @ApiProperty() label!:string
  @ApiProperty() preset!:boolean
  @ApiProperty() sensitive!:boolean
}
export class DelegateNumber {
  @ApiProperty() @Matches(/^[a-zA-Z0-9_-]{1,32}$/) number!:string
}
export class DelegateCandidatesQuery extends PageQuery {
  @ApiPropertyOptional({maxLength:100,description:'成员名称、社群会员编号或平台用户编号'})
  @IsOptional() @IsString() @MaxLength(100)
  search?:string
}
export class DelegateCandidateDto extends DelegateNumber {
  @ApiProperty() name!:string
  @ApiProperty() communityNumber!:string
}
export class DelegateCandidatesPage {
  @ApiProperty() total!:number
  @ApiProperty({type:[DelegateCandidateDto]}) items!:DelegateCandidateDto[]
  @ApiProperty() hasMore!:boolean
}
export class DelegateChange extends DelegateNumber {
  @ApiProperty({enum:['appoint','edit','clear','remove']}) @IsIn(['appoint','edit','clear','remove']) action!:'appoint'|'edit'|'clear'|'remove'
  @ApiProperty({enum:['operator','assistant']}) @IsIn(['operator','assistant']) role!:'operator'|'assistant'
  @ApiProperty() @IsString() @Matches(/^(?:[0-9a-f-]{36})?$/) revision!:string
  @ApiProperty({type:[String]}) @IsArray() @ArrayUnique() @ArrayMaxSize(50) @IsIn(permissionKeys,{each:true}) permissions!:string[]
  @ApiProperty({type:[String]}) @IsArray() @ArrayUnique() @ArrayMaxSize(50) @IsIn(permissionKeys,{each:true}) confirmed!:string[]
}
export class DelegateDto extends DelegateNumber {
  @ApiProperty() name!:string
  @ApiProperty({enum:['operator','assistant']}) role!:'operator'|'assistant'
  @ApiProperty({type:[String]}) permissions!:string[]
  @ApiProperty() revision!:string
}
export class DelegateListQuery extends PageQuery {
  @ApiPropertyOptional({maxLength:100,description:'管理员姓名或平台用户编号'})
  @IsOptional() @IsString() @MaxLength(100) search?:string
  @ApiPropertyOptional({enum:['operator','assistant']})
  @IsOptional() @IsIn(['operator','assistant']) role?:'operator'|'assistant'
}
export class DelegatePage {
  @ApiProperty({description:'搜索匹配的管理员总数，未按角色过滤'}) total!:number
  @ApiProperty({description:'搜索匹配的运营管理员人数'}) operators!:number
  @ApiProperty({type:[DelegateDto]}) items!:DelegateDto[]
  @ApiProperty({type:[OfficePermissionDto]}) catalog!:OfficePermissionDto[]
  @ApiProperty() hasMore!:boolean
}
export class GrantEvent {
  @ApiPropertyOptional() beforeCount?:number
  @ApiPropertyOptional() afterCount?:number
  @ApiProperty() id!:string
  @ApiProperty() actor!:string
  @ApiProperty() target!:string
  @ApiProperty() action!:string
  @ApiProperty() before!:string
  @ApiProperty() after!:string
  @ApiProperty() time!:string
}
export class GrantHistory {
  @ApiProperty() total!:number
  @ApiProperty({type:[GrantEvent]}) items!:GrantEvent[]
  @ApiProperty() hasMore!:boolean
}
