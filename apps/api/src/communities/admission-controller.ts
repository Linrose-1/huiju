import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { PageQuery } from '../flow/pagination.js'
import { OkDto } from '../flow/dto.js'
import { AdmissionService } from './admission.js'
import { AdmissionDto, ConfirmAdmission, DiscoveryDto, DiscoveryQuery, InvitationDto, JoinDecision, JoinQueueDto, JoinQueueQuery, MyRequestsDto } from './admission-dto.js'

@ApiTags('admissions')
@Controller('admissions')
export class AdmissionController {
  constructor(private readonly service: AdmissionService) {}
  @Get('discover') @Header('Cache-Control','no-store') @ApiOkResponse({type:DiscoveryDto})
  discover(@Query() page:DiscoveryQuery) { return this.service.discover(page) }
  @Get('mine') @ApiBearerAuth() @Header('Cache-Control','no-store') @ApiOkResponse({type:MyRequestsDto})
  mine(@Query() page:PageQuery,@Headers('authorization') header?:string) { return this.service.mine(page,header) }
  @Get('preview/:ref') @ApiBearerAuth() @Header('Cache-Control','no-store') @ApiOkResponse({type:AdmissionDto})
  preview(@Param('ref') ref:string,@Headers('authorization') header?:string) { return this.service.enter(ref,undefined,header) }
  @Post('confirm/:ref') @ApiBearerAuth() @HttpCode(200) @ApiOkResponse({type:AdmissionDto})
  confirm(@Param('ref') ref:string,@Body() body:ConfirmAdmission,@Headers('authorization') header?:string) { return this.service.enter(ref,body,header) }
  @Post(':id/invite') @ApiBearerAuth() @HttpCode(200) @ApiOkResponse({type:InvitationDto})
  invite(@Param('id') id:string,@Headers('authorization') header?:string) { return this.service.invite(id,false,header) }
  @Post(':id/code') @ApiBearerAuth() @HttpCode(200) @ApiOkResponse({type:InvitationDto})
  code(@Param('id') id:string,@Headers('authorization') header?:string) { return this.service.invite(id,true,header) }
  @Post(':id/leave') @ApiBearerAuth() @HttpCode(200) @ApiOkResponse({type:OkDto})
  leave(@Param('id') id:string,@Body() input:ConfirmAdmission,@Headers('authorization') header?:string) { return this.service.leave(id,input,header) }
  @Get(':id/queue') @ApiBearerAuth() @Header('Cache-Control','no-store') @ApiOkResponse({type:JoinQueueDto})
  queue(@Param('id') id:string,@Query() page:JoinQueueQuery,@Headers('authorization') header?:string) { return this.service.queue(id,page,header) }
  @Post(':id/queue') @ApiBearerAuth() @HttpCode(200) @ApiOkResponse({type:OkDto})
  decide(@Param('id') id:string,@Body() input:JoinDecision,@Headers('authorization') header?:string) { return this.service.decide(id,input,header) }
}
