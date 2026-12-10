import { Global, Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { WechatModule } from '../flow/wechat.module.js'
import { ContentSafetyController } from './controller.js'
import { ContentSafetyService } from './service.js'
import { PublicationReviewService } from './publication-review.js'

@Global()
@Module({
  imports: [DatabaseModule, WechatModule],
  controllers: [ContentSafetyController],
  providers: [ContentSafetyService, PublicationReviewService],
  exports: [ContentSafetyService, PublicationReviewService],
})
export class ContentSafetyModule {}
