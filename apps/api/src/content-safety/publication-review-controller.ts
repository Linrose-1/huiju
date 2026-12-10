import { Body, Controller, Get, Header, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { IdentityModule } from '../flow/identity.module.js'
import { IdentityService } from '../flow/identity.js'
import { PageQuery } from '../flow/pagination.js'
import { PublicationReviewDto, PublicationReviewListDto, ReplacePublicationImageInput } from './publication-review-dto.js'
import { PublicationReviewService } from './publication-review.js'

@ApiTags('publication-reviews')
@ApiBearerAuth()
@Controller('publication-reviews')
export class PublicationReviewController {
  constructor(private readonly identity: IdentityService, private readonly reviews: PublicationReviewService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PublicationReviewListDto })
  async list(@Query() query: PageQuery, @Headers('authorization') header?: string) {
    const member = (await this.identity.require(header))!
    return this.reviews.list(member.id, query.offset, query.limit)
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PublicationReviewDto })
  async read(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') header?: string) {
    const member = (await this.identity.require(header))!
    return this.reviews.read(member.id, id)
  }

  @Post(':id/replace')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PublicationReviewDto })
  async replace(@Param('id', ParseUUIDPipe) id: string, @Body() input: ReplacePublicationImageInput,
    @Headers('authorization') header?: string) {
    const member = (await this.identity.require(header))!
    return this.reviews.replace(member.id, id, input.index, input.reference)
  }

  @Post(':id/retry')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PublicationReviewDto })
  async retry(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') header?: string) {
    const member = (await this.identity.require(header))!
    return this.reviews.retry(member.id, id)
  }
}

@Module({ imports: [IdentityModule], controllers: [PublicationReviewController] })
export class PublicationReviewHttpModule {}
