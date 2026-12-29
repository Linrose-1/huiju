import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { OkDto } from '../flow/dto.js'
import { PageQuery } from '../flow/pagination.js'
import { OfficeRightsDto } from './account-dto.js'
import { DelegationService } from './delegation.js'
import { DelegateDto, DelegateNumber, DelegatePage, DelegateChange, GrantHistory, DelegateCandidatesPage, DelegateCandidatesQuery, DelegateListQuery } from './delegation-dto.js'

@ApiTags('office') @ApiBearerAuth()
@Controller('office/communities/:id')
export class DelegationController {
  constructor(private readonly service:DelegationService) {}
  @Get('access') @Header('Cache-Control','no-store') @ApiOkResponse({ type:OfficeRightsDto })
  access(@Param('id') id:string, @Headers('authorization') header?:string) {
    return this.service.access(id,header)
  }
  @Get('candidate') @Header('Cache-Control','no-store') @ApiOkResponse({ type:DelegateDto })
  candidate(@Param('id') id:string, @Query() input:DelegateNumber, @Headers('authorization') header?:string) {
    return this.service.candidate(id,input.number,header)
  }
  @Get('candidates') @Header('Cache-Control','no-store') @ApiOkResponse({ type:DelegateCandidatesPage })
  candidates(@Param('id') id:string, @Query() input:DelegateCandidatesQuery, @Headers('authorization') header?:string) {
    return this.service.candidates(id,input,header)
  }
  @Get('delegates') @Header('Cache-Control','no-store') @ApiOkResponse({ type:DelegatePage })
  list(@Param('id') id:string, @Query() input:DelegateListQuery, @Headers('authorization') header?:string) {
    return this.service.list(id,input,header)
  }
  @Post('delegates') @HttpCode(200) @ApiOkResponse({ type:OkDto })
  change(@Param('id') id:string, @Body() input:DelegateChange, @Headers('authorization') header?:string) {
    return this.service.change(id,input,header)
  }
  @Get('history') @Header('Cache-Control','no-store') @ApiOkResponse({ type:GrantHistory })
  history(@Param('id') id:string, @Query() input:PageQuery, @Headers('authorization') header?:string) {
    return this.service.history(id,input,header)
  }
}
