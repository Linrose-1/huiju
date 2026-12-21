import { ShowTitles } from '../communities/title-presenter.js'
import { Body, Controller, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, StreamableFile } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import { PublicationReviewDto } from '../content-safety/publication-review-dto.js'
import { AvatarInput } from './dto.js'
import { ActivityCreateInput, ActivityQuestionHistoryDto, ActivityWriteInput, AttendanceDto, CancelActivityInput, CoverUploadDto, ManagedActivityDto, ManagedActivityListDto, OrganizerRosterDto, PublishActivityForReviewInput } from './organizer-dto.js'
import { OrganizerService } from './organizer.js'
import { MyActivityQuery, PageQuery, RosterQuery } from './pagination.js'

@ApiTags('organizer')
@ApiBearerAuth()
@Controller()
export class OrganizerController {
  constructor(private readonly organizer: OrganizerService) {}

  @Post('media/covers') @HttpCode(200) @ApiOkResponse({ type: CoverUploadDto })
  uploadCover(@Body() body: AvatarInput, @Headers('authorization') header?: string) { return this.organizer.uploadCover(body, header) }

  @Post('media/covers/for-review') @HttpCode(200) @ApiOkResponse({ type: CoverUploadDto })
  uploadCoverForReview(@Body() body: AvatarInput, @Headers('authorization') header?: string) { return this.organizer.uploadCover(body, header, true) }

  @Get('media/covers/for-review/:name') @Header('X-Content-Type-Options', 'nosniff') @Header('Cache-Control', 'private, no-store')
  async coverForReview(@Param('name') name: string, @Headers('authorization') header?: string) {
    const bytes = await this.organizer.ownCoverImage(name, header)
    return new StreamableFile(bytes, { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg', disposition: 'inline', length: bytes.length })
  }

  @ApiOperation({ security: [{}, { bearer: [] }] }) @Header('X-Content-Type-Options', 'nosniff')
  @Get('media/covers/:name') @Header('Cache-Control', 'private, no-store')
  async coverImage(@Param('name') name: string, @Headers('authorization') header?: string) {
    const bytes = await this.organizer.coverImage(name, header)
    return new StreamableFile(bytes, { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg', disposition: 'inline', length: bytes.length })
  }

  @Post('activities') @HttpCode(200) @ApiOkResponse({ type: ManagedActivityDto })
  create(@Body() body: ActivityCreateInput, @Headers('authorization') header?: string) { return this.organizer.create(body, header) }

  @Post('activities/:id/edit') @HttpCode(200) @ApiOkResponse({ type: ManagedActivityDto })
  edit(@Param('id', ParseUUIDPipe) id: string, @Body() body: ActivityWriteInput, @Headers('authorization') header?: string) { return this.organizer.edit(id, body, header) }

  @Post('activities/:id/publish') @HttpCode(200) @ApiOkResponse({ type: ManagedActivityDto })
  publish(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') header?: string) { return this.organizer.publish(id, header) }

  @Post('activities/:id/publish-for-review') @HttpCode(200) @Header('Cache-Control', 'private, no-store') @ApiOkResponse({ type: PublicationReviewDto })
  submitForReview(@Param('id', ParseUUIDPipe) id: string, @Body() body: PublishActivityForReviewInput, @Headers('authorization') header?: string) {
    return this.organizer.submitForReview(id, body.requestKey ?? id, header)
  }

  @Get('members/me/activities') @ApiOkResponse({ type: ManagedActivityListDto })
  @ShowTitles('activities')
  list(@Query() query: MyActivityQuery, @Headers('authorization') header?: string) { return this.organizer.list(header, query) }

  @Get('members/me/activity-question-history') @ApiOkResponse({ type: ActivityQuestionHistoryDto })
  questionHistory(@Query() query: PageQuery, @Headers('authorization') header?: string) { return this.organizer.questionHistory(header, query) }

  @Get('activities/:id/manage') @ApiOkResponse({ type: ManagedActivityDto })
  @ShowTitles('activities')
  detail(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') header?: string) { return this.organizer.detail(id, header) }

  @Get('activities/:id/registrations/manage') @ApiOkResponse({ type: OrganizerRosterDto })
  @ShowTitles('attendees')
  roster(@Param('id', ParseUUIDPipe) id: string, @Query() query: RosterQuery, @Headers('authorization') header?: string) { return this.organizer.roster(id, header, query) }

  @Post('activities/:id/registrations/:registrationId/attendance') @HttpCode(200) @ApiOkResponse({ type: AttendanceDto })
  markAttendance(@Param('id', ParseUUIDPipe) id: string, @Param('registrationId', ParseUUIDPipe) registrationId: string, @Headers('authorization') header?: string) { return this.organizer.markAttendance(id, registrationId, header) }

  @Post('activities/:id/cancel') @HttpCode(200) @ApiOkResponse({ type: ManagedActivityDto })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: CancelActivityInput, @Headers('authorization') header?: string) { return this.organizer.cancel(id, body.reason, header) }

}
