import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { IdentityService } from './identity.js'
import { WechatModule } from './wechat.module.js'
import { MemberCardController } from './member-card-controller.js'
import { MemberCardService } from './member-card.js'
import { IdentityController } from './identity-controller.js'
import { FellowsController } from './fellows-controller.js'
import { ApplicationOrganizationController, CommunityRosterController } from './community-roster-controller.js'
import { CommunityRosterService } from './community-roster.js'
import { FellowsService } from './fellows.js'
import { PaidMembershipController } from './paid-membership-controller.js'
import { PaidMembershipService } from './paid-membership.js'

@Module({ imports: [DatabaseModule, WechatModule], controllers: [IdentityController, MemberCardController, FellowsController, CommunityRosterController, ApplicationOrganizationController, PaidMembershipController],
  providers: [IdentityService, MemberCardService, FellowsService, CommunityRosterService, PaidMembershipService], exports: [IdentityService, MemberCardService, WechatModule, CommunityRosterService, PaidMembershipService] })
export class IdentityModule {}
