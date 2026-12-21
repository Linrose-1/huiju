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
import { AdmissionController } from './admission-controller.js'
import { AdmissionService } from './admission.js'

import { DelegationController } from './delegation-controller.js'
import { DelegationService } from './delegation.js'

@Module({
  imports: [DatabaseModule, IdentityModule, AdminModule],
  controllers: [DelegationController, OpeningController, AdminOpeningController, OfficeController, BindingController, HandoverController, AssistanceController, PolicyController, AdmissionController],
  providers: [DelegationService, OpeningService, OfficeAccount, HandoverService, AdmissionService],
})
export class CommunitiesModule {}
