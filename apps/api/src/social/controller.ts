import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { OkDto } from '../flow/dto.js'
import { FollowInput, FriendRequestListDto, FriendRequestQuery, FriendRequestResponseInput, SocialStateDto } from './dto.js'
import { SocialService } from './service.js'

@ApiTags('商友关系')
@ApiBearerAuth()
@Controller('members')
export class SocialController {
  constructor(private readonly social: SocialService) {}

  @Get(':id/social') @ApiOkResponse({ type: SocialStateDto })
  state(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') header?: string) {
    return this.social.state(id, header)
  }

  @Post(':id/follow') @HttpCode(200) @ApiOkResponse({ type: SocialStateDto })
  follow(@Param('id', ParseUUIDPipe) id: string, @Body() body: FollowInput, @Headers('authorization') header?: string) {
    return this.social.follow(id, body.following, header)
  }

  @Post(':id/friend-request') @HttpCode(200) @ApiOkResponse({ type: SocialStateDto })
  request(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') header?: string) {
    return this.social.request(id, header)
  }

  @Get('me/friend-requests') @ApiOkResponse({ type: FriendRequestListDto })
  inbox(@Query() query: FriendRequestQuery, @Headers('authorization') header?: string) {
    return this.social.inbox(query, header)
  }

  @Post('me/friend-requests/:id/read') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  read(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') header?: string) {
    return this.social.read(id, header)
  }

  @Post('me/friend-requests/:id/respond') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  respond(@Param('id', ParseUUIDPipe) id: string, @Body() body: FriendRequestResponseInput, @Headers('authorization') header?: string) {
    return this.social.respond(id, body.accept, header)
  }
}
