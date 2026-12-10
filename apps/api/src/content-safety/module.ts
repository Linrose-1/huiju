import { Global, Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { WechatModule } from '../flow/wechat.module.js'
import { ContentSafetyController } from './controller.js'
import { ContentSafetyService } from './service.js'

@Global()
@Module({
  imports: [DatabaseModule, WechatModule],
  controllers: [ContentSafetyController],
  providers: [ContentSafetyService],
  exports: [ContentSafetyService],
})
export class ContentSafetyModule {}
