import { Body, Controller, Get, Header, Headers, HttpCode, Post, Query, Req } from '@nestjs/common'
import { ApiBearerAuth, ApiCookieAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { adminLoginSource } from '../admin/security.js'
import { OkDto } from '../flow/dto.js'
import { PageQuery } from '../flow/pagination.js'
import type { AdminRequest } from './common.js'
import { OfficeAccount } from './account.js'
import { OfficeChallengeDto, OfficeCodeDto, OfficeConfirm, OfficeListDto, OfficeLoginDto, OfficeLoginInput,
  OfficePasswordInput, OfficePoll, OfficePollDto, OfficeScene } from './account-dto.js'

type Request = AdminRequest & { socket: { remoteAddress?: string }; headers: { 'x-forwarded-for'?: string } }
const source = (req: Request) => adminLoginSource(req.socket.remoteAddress, req.headers['x-forwarded-for'])

@ApiTags('community-office')
@Controller('office')
export class OfficeController {
  constructor(private readonly account: OfficeAccount) {}
  @Post('login') @HttpCode(200) @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: OfficeLoginDto })
  login(@Body() input: OfficeLoginInput, @Req() req: Request) {
    return this.account.login(input, req.headers.origin, source(req))
  }
  @Post('logout') @HttpCode(200) @ApiBearerAuth() @ApiOkResponse({ type: OkDto })
  logout(@Headers('authorization') header?: string) { return this.account.logout(header) }
  @Post('password') @HttpCode(200) @ApiBearerAuth() @ApiOkResponse({ type: OkDto })
  password(@Body() input: OfficePasswordInput, @Headers('authorization') header?: string) {
    return this.account.password(input.password, header)
  }
  @Post('code') @HttpCode(200) @Header('Cache-Control','no-store') @ApiOkResponse({ type: OfficeCodeDto })
  code(@Req() req: Request) { return this.account.code(source(req), req.headers.origin) }
  @Post('poll') @HttpCode(200) @Header('Cache-Control','no-store') @ApiOkResponse({ type: OfficePollDto })
  poll(@Body() input: OfficePoll, @Req() req: Request) { return this.account.poll(input, req.headers.origin) }
  @Post('preview') @HttpCode(200) @Header('Cache-Control','no-store') @ApiBearerAuth() @ApiOkResponse({ type: OfficeChallengeDto })
  preview(@Body() input: OfficeScene, @Headers('authorization') header?: string) { return this.account.preview(input.scene, header) }
  @Post('confirm') @HttpCode(200) @ApiBearerAuth() @ApiOkResponse({ type: OkDto })
  confirm(@Body() input: OfficeConfirm, @Headers('authorization') header?: string) { return this.account.confirm(input, header) }
  @Get('communities') @Header('Cache-Control','no-store') @ApiBearerAuth() @ApiOkResponse({ type: OfficeListDto })
  list(@Query() page: PageQuery, @Headers('authorization') header?: string) { return this.account.list(page, header) }
}

@ApiTags('office-binding') @ApiCookieAuth('admin_session')
@Controller('admin/office-binding')
export class BindingController {
  constructor(private readonly account: OfficeAccount) {}
  @Post('code') @HttpCode(200) @Header('Cache-Control','no-store') @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OfficeCodeDto })
  code(@Req() req: Request) { return this.account.code(source(req), req.headers.origin, req) }
  @Post('poll') @HttpCode(200) @Header('Cache-Control','no-store') @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiOkResponse({ type: OfficePollDto })
  poll(@Body() input: OfficePoll, @Req() req: Request) { return this.account.poll(input, req.headers.origin, req) }
}
