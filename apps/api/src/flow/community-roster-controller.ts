import { ShowTitles } from '../communities/title-presenter.js'
import { Controller, Get, Header, Headers, Query, Body, Put, Param, StreamableFile } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { CommunityAccessDto, CommunityMemberRouteParams, CommunityRecognitionInput, CommunityRosterDto, CommunityRosterMemberDto, CommunityRouteParams } from './community-roster-dto.js'
import { CommunityRosterService } from './community-roster.js'
import { PageQuery } from './pagination.js'
import { ApplicationOrganizationDetailDto, ApplicationOrganizationListDto } from './community-roster-dto.js'

@ApiTags('communities') @ApiBearerAuth()
@Controller('membership-application/organizations')
export class ApplicationOrganizationController {
  constructor(private readonly roster: CommunityRosterService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ApplicationOrganizationListDto })
  list(@Query() query: PageQuery, @Headers('authorization') header?: string) {
    return this.roster.applicationOrganizations(query, header)
  }

  @Get(':communityId') @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ApplicationOrganizationDetailDto })
  detail(@Param() params: CommunityRouteParams, @Headers('authorization') header?: string) {
    return this.roster.applicationOrganization(params.communityId, header)
  }

  @Get(':communityId/payment-qr')
  @Header('X-Content-Type-Options', 'nosniff')
  async paymentQr(@Param() params: CommunityRouteParams, @Headers('authorization') header?: string) {
    const image = await this.roster.applicationPaymentQr(params.communityId, header)
    return new StreamableFile(image.bytes, { type: image.type, disposition: 'inline', length: image.bytes.length })
  }
}

@ApiTags('communities') @ApiBearerAuth()
@Controller('communities/:communityId')
export class CommunityRosterController {
  constructor(private readonly roster: CommunityRosterService) {}

  @Get('me') @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: CommunityAccessDto })
  me(@Param() params: CommunityRouteParams, @Headers('authorization') header?: string) { return this.roster.access(header, params.communityId) }

  @Get('members') @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: CommunityRosterDto })
  @ShowTitles('members')
  list(@Param() params: CommunityRouteParams, @Query() query: PageQuery, @Headers('authorization') header?: string) {
    return this.roster.list(query, header, params.communityId)
  }

  @Put('members/:memberId') @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: CommunityRosterMemberDto })
  @ShowTitles('members')
  recognize(@Param() params: CommunityMemberRouteParams, @Body() input: CommunityRecognitionInput, @Headers('authorization') header?: string) {
    return this.roster.recognize(params.memberId, input.isRegistered, header, params.communityId)
  }
}
