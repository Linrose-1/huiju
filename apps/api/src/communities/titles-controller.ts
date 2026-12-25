import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { PageQuery } from '../flow/pagination.js'
import { OkDto } from '../flow/dto.js'

import { TitlesService } from './titles.js'
import { TitlePage, TitleEdit, TitleSettings, TitleMembersPage, TitleMembersQuery, Appointment, TitleHistoryPage } from './titles-dto.js'

@ApiTags('office') @ApiBearerAuth()
@Controller('office/communities/:id')
export class TitlesController {
  constructor(private readonly service:TitlesService) {}
  @Get('titles') @Header('Cache-Control','no-store') @ApiOkResponse({ type:TitlePage })
  catalog(@Param('id') id:string, @Query() input:PageQuery, @Headers('authorization') header?:string) {
    return this.service.catalog(id,input,header)
  }
  @Post('titles') @HttpCode(200) @ApiOkResponse({ type:OkDto })
  edit(@Param('id') id:string, @Body() input:TitleEdit, @Headers('authorization') header?:string) {
    return this.service.edit(id,input,header)
  }
  @Post('title-settings') @HttpCode(200) @ApiOkResponse({ type:OkDto })
  settings(@Param('id') id:string, @Body() input:TitleSettings, @Headers('authorization') header?:string) {
    return this.service.settings(id,input,header)
  }
  @Get('title-members') @Header('Cache-Control','no-store') @ApiOkResponse({ type:TitleMembersPage })
  roster(@Param('id') id:string, @Query() input:TitleMembersQuery, @Headers('authorization') header?:string) {
    return this.service.roster(id,input,header)
  }
  @Post('title-members') @HttpCode(200) @ApiOkResponse({ type:OkDto })
  assign(@Param('id') id:string, @Body() input:Appointment, @Headers('authorization') header?:string) {
    return this.service.assign(id,input,header)
  }
  @Get('title-history') @Header('Cache-Control','no-store') @ApiOkResponse({ type:TitleHistoryPage })
  history(@Param('id') id:string, @Query() input:PageQuery, @Headers('authorization') header?:string) {
    return this.service.history(id,input,header)
  }
}
