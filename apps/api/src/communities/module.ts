import { Module } from '@nestjs/common'
import { AdminModule } from '../admin/admin.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { IdentityModule } from '../flow/identity.module.js'
import { AdminOpeningController, OpeningController } from './controller.js'
import { OfficeAccount } from './account.js'
import { BindingController, OfficeController } from './account-controller.js'
import { OpeningService } from './opening.js'

import { AssistanceController, HandoverController } from './handover-controller.js'
import { HandoverService } from './handover.js'

import { PolicyController } from './policy.js'
@Module({
  imports: [DatabaseModule, IdentityModule, AdminModule],
  controllers: [OpeningController, AdminOpeningController, OfficeController, BindingController, HandoverController, AssistanceController, PolicyController],
  providers: [OpeningService, OfficeAccount, HandoverService],
})
export class CommunitiesModule {}
