import { ShowTitles } from '../communities/title-presenter.js'
import { Body, Controller, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, StreamableFile } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import { AvatarInput, ErrorDto, OkDto } from '../flow/dto.js'
import { PageQuery } from '../flow/pagination.js'
import { PublicationReviewDto } from '../content-safety/publication-review-dto.js'
import { CircleService } from './service.js'
import { CircleCommentDto, CircleCommentInput, CircleCommentListDto, CircleCommentQuery, CircleInboxDto, CircleRecordViewInput, CircleReadersListDto, CircleImageDto, CircleIntentInput, CircleIntentListDto, CircleIntentQuery, CircleListDto, CirclePostDto, CirclePublicQuery, CircleQuery, CircleWriteInput } from './dto.js'
@ApiTags('circle') @ApiBearerAuth()
@ApiResponse({ status: 400, type: ErrorDto }) @ApiResponse({ status: 401, type: ErrorDto })
@ApiResponse({ status: 403, type: ErrorDto }) @ApiResponse({ status: 404, type: ErrorDto }) @ApiResponse({ status: 409, type: ErrorDto })
@Controller('circle')
export class CircleController {
  constructor(private readonly circle: CircleService) {}
  @Get('posts') @Header('Cache-Control', 'no-store') @ApiOperation({ security: [{}, { bearer: [] }] }) @ApiOkResponse({ type: CircleListDto })
  @ShowTitles('circle')
  list(@Query() q: CirclePublicQuery, @Headers('authorization') h?: string) { return this.circle.list(q, h) }
  @Get('inbox') @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: CircleInboxDto })
  inbox(@Query() q: PageQuery, @Headers('authorization') h?: string) { return this.circle.inbox(q, h) }
  @Post('inbox/:id/read') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  readInbox(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') h?: string) { return this.circle.readInbox(id, h) }
  @Get('mine') @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: CircleListDto })
  @ShowTitles('circle')
  mine(@Query() q: CircleQuery, @Headers('authorization') h?: string) { return this.circle.list(q, h, true) }
  @Post('posts') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: CirclePostDto })
  create(@Body() body: CircleWriteInput, @Headers('authorization') h?: string) { return this.circle.save(body, h) }
  @Post('posts/publish-for-review') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: PublicationReviewDto })
  submitForReview(@Body() body: CircleWriteInput, @Headers('authorization') h?: string) { return this.circle.submitForReview(body, h) }
  @Get('posts/:id') @Header('Cache-Control', 'no-store') @ApiOperation({ security: [{}, { bearer: [] }] }) @ApiOkResponse({ type: CirclePostDto })
  @ShowTitles('circle')
  detail(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') h?: string) { return this.circle.detail(id, h) }
  @Post('posts/:id/views') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOperation({ security: [{}, { bearer: [] }] }) @ApiOkResponse({ type: OkDto })
  recordView(@Param('id', ParseUUIDPipe) id: string, @Body() body: CircleRecordViewInput, @Headers('authorization') h?: string) { return this.circle.recordView(id, body, h) }
  @Get('posts/:id/readers') @Header('Cache-Control', 'no-store') @ApiOperation({ security: [{}, { bearer: [] }] }) @ApiOkResponse({ type: CircleReadersListDto })
  readers(@Param('id', ParseUUIDPipe) id: string, @Query() q: PageQuery, @Headers('authorization') h?: string) { return this.circle.readers(id, q, h) }
  @Get('posts/:id/comments') @Header('Cache-Control', 'no-store') @ApiOperation({ security: [{}, { bearer: [] }] }) @ApiOkResponse({ type: CircleCommentListDto })
  @ShowTitles('circle')
  comments(@Param('id', ParseUUIDPipe) id: string, @Query() q: CircleCommentQuery, @Headers('authorization') h?: string) { return h ? this.circle.comments(id, q, h) : this.circle.comments(id, q) }
  @Post('posts/:id/comments') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: CircleCommentDto })
  @ShowTitles('circle')
  comment(@Param('id', ParseUUIDPipe) id: string, @Body() body: CircleCommentInput, @Headers('authorization') h?: string) { return this.circle.comment(id, body, h) }
  @Get('posts/:id/manage') @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: CirclePostDto })
  @ShowTitles('circle')
  manage(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') h?: string) { return this.circle.detail(id, h, true) }
  @Post('posts/:id/edit') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: CirclePostDto })
  edit(@Param('id', ParseUUIDPipe) id: string, @Body() body: CircleWriteInput, @Headers('authorization') h?: string) { return this.circle.save(body, h, id) }
  @Post('posts/:id/end') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  end(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') h?: string) { return this.circle.end(id, h) }
  @Post('posts/:id/intents') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  intent(@Param('id', ParseUUIDPipe) id: string, @Body() body: CircleIntentInput, @Headers('authorization') h?: string) { return this.circle.intent(id, body, h) }
  @Get('posts/:id/intents') @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: CircleIntentListDto })
  intents(@Param('id', ParseUUIDPipe) id: string, @Query() q: CircleIntentQuery, @Headers('authorization') h?: string) { return this.circle.intents(id, q, h) }
  @Post('images') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: CircleImageDto })
  upload(@Body() body: AvatarInput, @Headers('authorization') h?: string) { return this.circle.upload(body, h) }
  @Post('images/for-review') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: CircleImageDto })
  uploadForReview(@Body() body: AvatarInput, @Headers('authorization') h?: string) { return this.circle.upload(body, h, true) }
  @Get('images/:id') @Header('Cache-Control', 'private, no-store') @Header('Cache-Control', 'no-store') @ApiOperation({ security: [{}, { bearer: [] }] }) @Header('X-Content-Type-Options', 'nosniff')
  async image(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') h?: string) {
    const image = await this.circle.image(id, h)
    return new StreamableFile(image.bytes, { type: image.type, disposition: 'inline', length: image.bytes.length })
  }
}
