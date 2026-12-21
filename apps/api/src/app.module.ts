import { Module } from '@nestjs/common'
import { APP_FILTER, APP_PIPE } from '@nestjs/core'
import { ValidationPipe } from '@nestjs/common'
import { HealthController } from './health.controller.js'
import { SafeExceptionFilter } from './common/errors.js'
import { ActivitiesModule } from './flow/activities.module.js'
import { FeedbackModule } from './flow/feedback.module.js'
import { CommunitiesModule } from './communities/module.js'
import { AdminModule } from './admin/admin.module.js'
import { AiModule } from './ai/ai.module.js'
import { CircleModule } from './circle/circle.module.js'
import { PlatformModule } from './platform/platform.module.js'
import { AdvertisingModule } from './advertising/advertising.module.js'
import { SocialModule } from './social/module.js'
import { ContentSafetyModule } from './content-safety/module.js'
import { PublicationReviewHttpModule } from './content-safety/publication-review-controller.js'
@Module({
  imports: [ContentSafetyModule, ActivitiesModule, FeedbackModule, AdminModule, AiModule, CircleModule, PlatformModule, AdvertisingModule, SocialModule, PublicationReviewHttpModule, CommunitiesModule],
  controllers: [HealthController],
  providers: [{provide:APP_FILTER,useClass:SafeExceptionFilter},{provide:APP_PIPE,useValue:new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true})}],
})
export class AppModule {}
