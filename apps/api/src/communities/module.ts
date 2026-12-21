import { Module } from '@nestjs/common'
import { AdminModule } from '../admin/admin.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { IdentityModule } from '../flow/identity.module.js'
import { AdminOpeningController, OpeningController } from './controller.js'
import { OfficeAccount } from './account.js'
import { BindingController, OfficeController } from './account-controller.js'
import { OpeningService } from './opening.js'

@Module({
  imports: [DatabaseModule, IdentityModule, AdminModule],
  controllers: [OpeningController, AdminOpeningController, OfficeController, BindingController],
  providers: [OpeningService, OfficeAccount],
})
export class CommunitiesModule {}
