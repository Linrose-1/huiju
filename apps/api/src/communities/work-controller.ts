import { Body, Controller, Header, Headers, HttpCode, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { OkDto } from '../flow/dto.js'

import { WorkService } from './work.js'
import { WorkPage, WorkInput, WorkAction, WorkImage, ProofInput, OfficeFeeInput } from './work-dto.js'

@ApiTags('office') @ApiBearerAuth()
@Controller('office/communities/:id')
export class WorkController {
  constructor(private readonly service:WorkService) {}
  @Post('work') @HttpCode(200) @Header('Cache-Control','no-store') @ApiOkResponse({ type:WorkPage })
  page(@Param('id') id:string, @Body() input:WorkInput, @Headers('authorization') header?:string) {
    return this.service.page(id,input,header)
  }
  @Post('act') @HttpCode(200) @Header('Cache-Control','no-store') @ApiOkResponse({ type:OkDto })
  act(@Param('id') id:string, @Body() input:WorkAction, @Headers('authorization') header?:string) {
    return this.service.act(id,input,header)
  }
  @Post('proof') @HttpCode(200) @Header('Cache-Control','no-store') @ApiOkResponse({ type:WorkImage })
  proof(@Param('id') id:string, @Body() input:ProofInput, @Headers('authorization') header?:string) {
    return this.service.proof(id,input,header)
  }
  @Post('fee') @HttpCode(200) @Header('Cache-Control','no-store') @ApiOkResponse({ type:OkDto })
  fee(@Param('id') id:string, @Body() input:OfficeFeeInput, @Headers('authorization') header?:string) {
    return this.service.fee(id,input,header)
  }
}
