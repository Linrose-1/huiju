import { ApiExcludeEndpoint } from '@nestjs/swagger'
import { WechatPay } from './wechat-pay.js'
import { SettlementWorker } from './settlement-worker.js'
import { Body,Controller,Get,Header,Headers,HttpCode,Param,ParseUUIDPipe,Post,Put,Req } from '@nestjs/common'
import { ApiBearerAuth,ApiCookieAuth,ApiHeader,ApiOkResponse,ApiTags } from '@nestjs/swagger'
import { AdminService } from '../admin/service.js'
import { context,type AdminRequest } from './common.js'
import { PlanCatalog,PlanRequest,Subscription } from './subscription-dto.js'
import { SubscriptionService } from './subscription.js'
import { catalog } from './subscription-state.js'

@ApiTags('office') @ApiBearerAuth()
@Controller('office/communities/:id/subscription')
export class SubscriptionController {
  constructor(private readonly subscriptions:SubscriptionService) {}
  @Post() @HttpCode(200) @Header('Cache-Control','private, no-store') @ApiOkResponse({type:Subscription})
  read(@Param('id') id:string,@Body() input:PlanRequest,@Headers('authorization') token?:string) {
    return this.subscriptions.chair(id,input,token)
  }
}

@ApiTags('admin-community-openings') @ApiCookieAuth('admin_session')
@Controller('admin/subscriptions')
export class AdminSubscriptionController {
  constructor(private readonly subscriptions:SubscriptionService,private readonly admin:AdminService,
    private readonly pay:WechatPay,private readonly worker:SettlementWorker) {}
  @ApiExcludeEndpoint() @Post('wechat/notify') @HttpCode(204)
  async notification(@Req() req:{rawBody?:Buffer;headers:Record<string,string>}) {
    const signal=this.pay.notification(req.rawBody?.toString()??'',req.headers)
    if(signal.refund) await this.worker.refundNotice(signal.id)
    else await this.worker.query(signal.id)
  }
  @Get() @Header('Cache-Control','private, no-store') @ApiOkResponse({type:PlanCatalog})
  get(@Req() req:AdminRequest) {
    return this.admin.withSession(context(req),tx=>catalog(tx),{superOnly:true})
  }
  @Put() @ApiHeader({name:'X-CSRF-Token',required:true}) @ApiOkResponse({type:PlanCatalog})
  save(@Req() req:AdminRequest,@Body() input:PlanCatalog) {
    return this.admin.withSession(context(req),(tx,actor)=>this.subscriptions.configure(tx,actor.id,input),{superOnly:true,write:true})
  }
  @Post(':openingId') @HttpCode(200) @Header('Cache-Control','private, no-store')
  @ApiHeader({name:'X-CSRF-Token',required:true}) @ApiOkResponse({type:Subscription})
  open(@Req() req:AdminRequest,@Param('openingId',ParseUUIDPipe) id:string,@Body() input:PlanRequest) {
    return this.admin.withSession(context(req),(tx,actor)=>this.subscriptions.platform(tx,id,actor.id,input),{superOnly:true,write:true})
  }
}
