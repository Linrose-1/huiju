import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Query, Req } from '@nestjs/common'
import { ApiBearerAuth, ApiCookieAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { AdminService } from '../admin/service.js'
import { OkDto } from '../flow/dto.js'
import { PageQuery } from '../flow/pagination.js'
import { context, type AdminRequest } from './common.js'
import { HandoverService } from './handover.js'
import { AssistedDecision, AssistedInput, ChairInput, ChairsDto, HandoverReply, HandoversDto } from './handover-dto.js'

@ApiTags('office') @ApiBearerAuth()
@Controller('office')
export class HandoverController {
  constructor(private readonly service: HandoverService) {}
  @Get('communities/:id/chairs') @Header('Cache-Control','no-store') @ApiOkResponse({ type: ChairsDto })
  chairs(@Param('id') id: string, @Query() page: PageQuery, @Headers('authorization') header?: string) {
    return this.service.chairs(id, page, header)
  }
  @Post('communities/:id/chairs') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  change(@Param('id') id: string, @Body() input: ChairInput, @Headers('authorization') header?: string) {
    return this.service.change(id, input, header)
  }
  @Get('handovers') @Header('Cache-Control','no-store') @ApiOkResponse({ type: HandoversDto })
  inbox(@Query() page: PageQuery, @Headers('authorization') header?: string) { return this.service.inbox(page, header) }
  @Post('communities/:id/handovers') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  reply(@Param('id') id: string, @Body() input: HandoverReply, @Headers('authorization') header?: string) {
    return this.service.reply(id, input, header)
  }
}

@ApiTags('office-assistance') @ApiCookieAuth('admin_session')
@Controller('admin/handovers')
export class AssistanceController {
  constructor(private readonly admin: AdminService, private readonly service: HandoverService) {}
  @Get() @Header('Cache-Control','no-store') @ApiOkResponse({ type: HandoversDto })
  list(@Query() query: PageQuery, @Req() req: AdminRequest) {
    return this.admin.withSession(context(req), tx => this.service.history(tx,query), { superOnly: true })
  }
  @Post() @HttpCode(200) @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OkDto })
  intake(@Body() input: AssistedInput, @Req() req: AdminRequest) {
    return this.admin.withSession(context(req), (tx, actor) => this.service.assisted(tx,actor.id,input), { superOnly: true, write: true })
  }
  @Post('review') @HttpCode(200) @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OkDto })
  review(@Body() input: AssistedDecision, @Req() req: AdminRequest) {
    return this.admin.withSession(context(req), (tx, actor) => this.service.decide(tx,actor.id,input), { superOnly: true, write: true })
  }
}
