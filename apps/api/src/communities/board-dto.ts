import { ApiProperty as P,ApiPropertyOptional as Opt } from '@nestjs/swagger'
import { ArrayMaxSize,ArrayUnique,IsArray,IsIn,IsInt,IsOptional,IsString,Matches,Max,MaxLength,Min } from 'class-validator'
import { PageQuery } from '../flow/pagination.js'
import { periods,type Period } from './board-period.js'
export const areas=['overview','growth','rank','active','activity','circle','fees','service','tasks'] as const
export type Area=typeof areas[number]
export class BoardInput extends PageQuery {
  @P({enum:['chair','ops']}) @IsIn(['chair','ops']) board!:'chair'|'ops'
  @P({enum:areas}) @IsIn(areas) area!:Area
  @P({enum:periods}) @IsIn(periods) period!:Period
  @Opt() @IsOptional() @Matches(/^\d{4}-\d\d-\d\d$/) from?:string
  @Opt() @IsOptional() @Matches(/^\d{4}-\d\d-\d\d$/) to?:string
  @Opt() @IsOptional() @IsInt() @Min(1) @Max(8640000000000000) asOf?:number
  @Opt() @IsOptional() @Matches(/^[a-zA-Z]{1,32}$/) detail?:string
  @Opt() @IsOptional() @IsString() @MaxLength(60) search?:string
  @Opt({enum:['pulse','full','rows','image','excel']}) @IsOptional() @IsIn(['pulse','full','rows','image','excel'])
  mode?:'pulse'|'full'|'rows'|'image'|'excel'
  @Opt({type:[Number]}) @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsInt({each:true}) @Min(0,{each:true}) fields?:number[]
}
export class BoardMetric {
  @P() label!:string
  @P() value!:string
  @Opt() previous?:string
  @Opt() annual?:string
  @Opt() detail?:string
  @Opt() area?:string
}
export class BoardLink {
  @P() key!:string
  @P() label!:string
}
export class BoardTask extends BoardLink { @P() count!:number }
export class BoardPoint {
  @P() label!:string
  @P() value!:number
}
export class BoardSeries {
  @P() label!:string
  @P({type:[BoardPoint]}) points!:BoardPoint[]
}
export class BoardDetail extends BoardLink { @P() downloadable!:boolean }
export class BoardRow { @P({type:[String]}) cells!:string[] }
export class BoardResult {
  @P() asOf!:number
  @P() updated!:string
  @P() range!:string
  @P({type:[BoardMetric]}) current!:BoardMetric[]
  @P({type:[BoardTask]}) tasks!:BoardTask[]
  @P({type:[BoardMetric]}) metrics!:BoardMetric[]
  @P({type:[BoardSeries]}) charts!:BoardSeries[]
  @P({type:[BoardDetail]}) details!:BoardDetail[]
  @P({type:[String]}) notes!:string[]
  @P({type:[String]}) columns!:string[]
  @P({type:[BoardRow]}) rows!:BoardRow[]
  @P() hasMore!:boolean
  @Opt() file?:string
}
