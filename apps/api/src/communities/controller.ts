import { Body, Controller, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common'
import { ApiBearerAuth, ApiCookieAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { AdminService } from '../admin/service.js'
import { OkDto } from '../flow/dto.js'
import { context, type AdminRequest } from './common.js'
import { OpeningService } from './opening.js'
import { OpeningDecision, OpeningGateDto, OpeningInput, OpeningListDto, OpeningQuery, PilotInput } from './opening-dto.js'

@ApiTags('community-openings') @ApiBearerAuth()
@Controller('community-openings')
export class OpeningController {
  constructor(private readonly openings: OpeningService) {}
  @Get() @Header('Cache-Control', 'private, no-store') @ApiOkResponse({ type: OpeningListDto })
  mine(@Query() page: OpeningQuery, @Headers('authorization') header?: string) {
    return this.openings.mine(page, header)
  }
  @Post() @HttpCode(200) @ApiOkResponse({ type: OkDto })
  submit(@Body() input: OpeningInput, @Headers('authorization') header?: string) {
    return this.openings.submit(input, header)
  }
}

@ApiTags('admin-community-openings') @ApiCookieAuth('admin_session')
@Controller('admin/community-openings')
export class AdminOpeningController {
  constructor(private readonly admin: AdminService, private readonly openings: OpeningService) {}
  @Get() @Header('Cache-Control', 'private, no-store') @ApiOkResponse({ type: OpeningListDto })
  list(@Query() page: OpeningQuery, @Req() req: AdminRequest) {
    return this.admin.withSession(context(req), tx => this.openings.list(tx, page), { superOnly: true })
  }
  @Put('settings') @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OpeningGateDto })
  settings(@Body() input: OpeningGateDto, @Req() req: AdminRequest) {
    return this.admin.withSession(context(req), (tx, actor) => this.openings.settings(tx, actor.id, input), { superOnly: true, write: true })
  }
  @Post('pilot') @HttpCode(200) @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OkDto })
  pilot(@Body() input: PilotInput, @Req() req: AdminRequest) {
    return this.admin.withSession(context(req), (tx, actor) => this.openings.pilot(tx, actor.id, input), { superOnly: true, write: true })
  }
  @Post(':id/review') @HttpCode(200) @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OkDto })
  review(@Param('id', ParseUUIDPipe) id: string, @Body() input: OpeningDecision, @Req() req: AdminRequest) {
    return this.admin.withSession(context(req), (tx, actor) => this.openings.decide(tx, actor.id, id, input), { superOnly: true, write: true })
  }
}
