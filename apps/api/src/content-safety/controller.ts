import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Res, StreamableFile } from '@nestjs/common'
import { ApiExcludeController } from '@nestjs/swagger'
import { ContentSafetyService } from './service.js'
import { parseWechatContentCallback, verifyWechatContentHandshake } from './wechat-callback.js'

@ApiExcludeController()
@Controller('wechat/content')
export class ContentSafetyController {
  constructor(private readonly content: ContentSafetyService) {}

  @Get('callback')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  handshake(@Query() query: unknown) {
    return verifyWechatContentHandshake(query)
  }

  @Post('callback')
  @HttpCode(200)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  async callback(@Query() query: unknown, @Body() body: unknown) {
    const event = parseWechatContentCallback(query, body)
    if (event) await this.content.recordResult(event.traceId, event.result)
    return 'success'
  }

  @Get('media/:attempt')
  @Header('Cache-Control', 'no-store')
  async media(@Param('attempt') attempt: string, @Res({ passthrough: true }) res: { setHeader(name: string, value: string): void }) {
    const image = await this.content.media(attempt)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    return new StreamableFile(image.bytes, { type: image.mime })
  }
}
