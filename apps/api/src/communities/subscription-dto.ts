import { ApiProperty as P,ApiPropertyOptional as Opt } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize,ArrayMinSize,IsArray,IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Length,Matches,Max,MaxLength,Min,ValidateNested } from 'class-validator'
import { PageQuery } from '../flow/pagination.js'

export class PlanPrice {
  @P() @IsInt() @Min(0) @Max(1000000000) price!:number
  @P() @IsInt() @Min(0) @Max(1000000000) discount!:number
  @P() @IsInt() @Min(0) @Max(1000000000) unit!:number
}
export class PlanTier {
  @P() @IsString() @Length(1,32) @Matches(/\S/) name!:string
  @P() @IsInt() @Min(0) @Max(10000000) base!:number
  @P({type:[PlanPrice]}) @IsArray() @ArrayMinSize(3) @ArrayMaxSize(3) @ValidateNested({each:true}) @Type(()=>PlanPrice)
  prices!:PlanPrice[]
}
const channels=['manual','bank','wechat'] as const
export class BillingPolicy {
  @P() @IsBoolean() manual!:boolean
  @P() @IsBoolean() bank!:boolean
  @P() @IsBoolean() wechat!:boolean
  @P() @IsString() @MaxLength(200) account!:string
  @P() @IsInt() @Min(1) @Max(3650) retention!:number
  @P({enum:['manual','auto','conditional']}) @IsIn(['manual','auto','conditional']) review!:'manual'|'auto'|'conditional'
  @Opt() @IsOptional() @IsInt() @Min(0) @Max(2000000000) threshold?:number
}
export class PlanCatalog {
  @Opt({type:BillingPolicy}) @IsOptional() @ValidateNested() @Type(()=>BillingPolicy) billing?:BillingPolicy
  @P() @IsInt() @Min(0) version!:number
  @P() @IsBoolean() trial!:boolean
  @P() @IsBoolean() self!:boolean
  @P() @IsInt() @Min(0) @Max(2) trialTier!:number
  @P() @IsInt() @Min(1) @Max(3650) days!:number
  @P() @IsInt() @Min(0) @Max(10000000) seats!:number
  @P() @IsInt() @Min(0) @Max(365) grace!:number
  @P({type:[PlanTier]}) @IsArray() @ArrayMinSize(3) @ArrayMaxSize(3) @Type(()=>PlanTier) @ValidateNested({each:true})
  tiers!:PlanTier[]
}
const actions=['trial','extend','buy','renew','add','next'] as const
const commands=['view','preview','submit','confirm','close','reconcile','proof','returnProof','pay','query','refundPreview','request','supplement','withdraw','approve','deny','restore','settle','failed','retry','alternative','verify','voucher','returnPayment','cover'] as const
export class PlanRequest extends PageQuery {
  @Opt() @IsOptional() @IsUUID('4') proofRevision?:string
  @Opt({enum:channels}) @IsOptional() @IsIn(channels) channel?:typeof channels[number]
  @Opt({enum:['whole','future']}) @IsOptional() @IsIn(['whole','future']) kind?:'whole'|'future'
  @Opt() @IsOptional() @IsString() @MaxLength(128) payer?:string
  @Opt() @IsOptional() @IsString() @MaxLength(4000000) proof?:string
  @Opt() @IsOptional() @Matches(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d$/) paidAt?:string
  @Opt() @IsOptional() @IsBoolean() disputed?:boolean
  @P({enum:commands}) @IsIn(commands) command!:typeof commands[number]
  @Opt({enum:actions}) @IsOptional() @IsIn(actions) action?:typeof actions[number]
  @Opt() @IsOptional() @IsInt() @Min(0) @Max(2) tier?:number
  @Opt() @IsOptional() @IsIn([1,3,12]) months?:number
  @Opt() @IsOptional() @IsInt() @Min(0) @Max(10000000) extra?:number
  @Opt() @IsOptional() @IsInt() @Min(1) @Max(3650) days?:number
  @Opt() @IsOptional() @IsString() @MaxLength(200) reason?:string
  @Opt() @IsOptional() @IsUUID('4') id?:string
  @Opt() @IsOptional() @Matches(/^[a-f0-9]{64}$/) fingerprint?:string
  @Opt() @IsOptional() @IsInt() @Min(0) @Max(2000000000) received?:number
  @Opt() @IsOptional() @Matches(/^[a-zA-Z0-9_.-]{1,80}$/) receipt?:string
  @Opt() @IsOptional() @Matches(/^[A-Z]{2}$/) prefix?:string
}
export class PlanTerm {
  @P() id!:string
  @P() tier!:number
  @P() name!:string
  @P() months!:number
  @P() base!:number
  @P() extra!:number
  @P() start!:string
  @P({type:String,nullable:true}) paidEnd!:string|null
  @P() end!:string
}
export class PlanQuote extends PlanTerm {
  @P({enum:actions}) action!:typeof actions[number]
  @P() version!:number
  @P() fingerprint!:string
  @P() gift!:number
  @P() price!:number
  @P() discount!:number
  @P() unit!:number
  @P() seatsFee!:number
  @P() total!:number
  @P() quantity!:number
  @P() duration!:number
  @P() billed!:number
}
export class RefundPart {
  @P() order!:string
  @P() paid!:number
  @P() returned!:number
  @P() remaining!:number
  @P() duration!:number
  @P() amount!:number
  @P() explanation!:string
  @P() channel!:string
}
export class RefundLine extends RefundPart {
  @P() id!:string
  @P() state!:string
  @Opt() payer?:string
  @Opt() original?:string
  @Opt() receipt?:string
  @Opt() paidAt?:string
  @Opt() note?:string
  @Opt() alternative?:string
  @Opt() verified?:boolean
}
export class RefundPreview {
  @P() fingerprint!:string
  @P() kind!:string
  @P() total!:number
  @P({type:[RefundPart]}) parts!:RefundPart[]
}
export class ReviewView {
  @P() id!:string
  @P() kind!:string
  @P() requested!:string
  @P() state!:string
  @P() reason!:string
  @Opt() decision?:string
  @P() total!:number
  @P() returned!:number
  @P({type:[RefundLine]}) lines!:RefundLine[]
}
export class PaymentParams {
  @P() timeStamp!:string
  @P() nonceStr!:string
  @P() package!:string
  @P() paySign!:string
}
export class PlanOrder {
  @Opt() proofRevision?:string
  @Opt() correction?:string
  @P() channel!:string
  @Opt() issue?:string
  @Opt() payer?:string
  @Opt() receipt?:string
  @Opt() proof?:boolean
  @P({type:PlanQuote}) quote!:PlanQuote
  @P({enum:['pending','closed','paid','free']}) state!:'pending'|'closed'|'paid'|'free'
  @P({type:Number,nullable:true}) received!:number|null
  @P() created!:string
  @P() service!:string
}
export class Subscription {
  @Opt() owner?:boolean
  @Opt() until?:string
  @Opt() recovery?:string
  @Opt() pendingChannel?:string
  @Opt() bankAccount?:string
  @Opt() image?:string
  @Opt({type:PaymentParams}) payment?:PaymentParams
  @Opt({type:RefundPreview}) refund?:RefundPreview
  @Opt({type:[ReviewView]}) reviews?:ReviewView[]
  @Opt() moreReviews?:boolean
  @P() name!:string
  @P() today!:string
  @P() used!:number
  @P() status!:string
  @P() trialAvailable!:boolean
  @P({type:PlanCatalog}) catalog!:PlanCatalog
  @Opt({type:PlanTerm}) current?:PlanTerm
  @Opt({type:PlanTerm}) next?:PlanTerm
  @P({type:[String]}) alerts!:string[]
  @P({type:[PlanOrder]}) orders!:PlanOrder[]
  @P() hasMore!:boolean
  @Opt({type:PlanQuote}) preview?:PlanQuote
  @Opt({type:PlanQuote}) pending?:PlanQuote
}
