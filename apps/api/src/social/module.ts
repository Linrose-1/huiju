import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { IdentityModule } from '../flow/identity.module.js'
import { SocialController } from './controller.js'
import { SocialService } from './service.js'

@Module({
  imports: [DatabaseModule, IdentityModule],
  controllers: [SocialController],
  providers: [SocialService],
})
export class SocialModule {}
