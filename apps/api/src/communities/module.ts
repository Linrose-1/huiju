import { SubscriptionController, AdminSubscriptionController } from './subscription-controller.js'
import { SettlementWorker } from './settlement-worker.js'
import { WechatPay } from './wechat-pay.js'
import { SubscriptionService } from './subscription.js'
import { BoardController } from './board.js'
import { BoardRollup } from './board-daily.js'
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

import { WorkController } from './work-controller.js'
import { WorkService } from './work.js'
import { ActivitiesModule } from '../flow/activities.module.js'
import { CircleModule } from '../circle/circle.module.js'
import { FeedbackModule } from '../flow/feedback.module.js'

import { TitlesController } from './titles-controller.js'
import { TitlesService } from './titles.js'

import { APP_INTERCEPTOR } from '@nestjs/core'
import { TitlePresenter } from './title-presenter.js'
import { PersonalTitlesController } from './personal-titles.js'

@Module({
  imports: [ActivitiesModule, CircleModule, FeedbackModule, DatabaseModule, IdentityModule, AdminModule],
  controllers: [SubscriptionController, AdminSubscriptionController, BoardController, PersonalTitlesController, TitlesController, WorkController, DelegationController, OpeningController, AdminOpeningController, OfficeController, BindingController, HandoverController, AssistanceController, PolicyController, AdmissionController],
  providers: [WechatPay, SettlementWorker, SubscriptionService, BoardRollup, {provide:APP_INTERCEPTOR,useClass:TitlePresenter}, TitlesService, WorkService, DelegationService, OpeningService, OfficeAccount, HandoverService, AdmissionService],
})
export class CommunitiesModule {}
