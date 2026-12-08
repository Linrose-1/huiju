import { Body, Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { CommunityRouteParams } from './community-roster-dto.js'
import { MembershipApplicationInput, PaidMembershipResultDto, PaidMembershipSubmittedDto } from './paid-membership-dto.js'
import { PaidMembershipService } from './paid-membership.js'

type Request = { headers: { authorization?: string } }

@ApiTags('communities') @ApiBearerAuth()
@Controller('membership-application/organizations/:communityId/application')
export class PaidMembershipController {
  constructor(private readonly service: PaidMembershipService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PaidMembershipResultDto })
  status(@Param() params: CommunityRouteParams, @Req() request: Request) {
    return this.service.status(params.communityId, request.headers.authorization)
  }

  @Post() @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PaidMembershipSubmittedDto })
  submit(@Param() params: CommunityRouteParams, @Body() input: MembershipApplicationInput, @Req() request: Request) {
    return this.service.submit(params.communityId, input, request.headers.authorization)
  }
}
