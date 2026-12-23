import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger'
import { Equals, IsIn, IsInt, Matches, Min } from 'class-validator'
import { and, desc, eq } from 'drizzle-orm'
import { communities, communityMembers } from '../database/schema/communities.js'
import { chairs, delegates, offices, joinChoices, inviteChoices } from '../database/schema/community-office.js'
import { groupLabels } from './title-display.js'
import { members } from '../database/schema/members.js'
import { authority } from './rights.js'
import { activities } from '../database/schema/activities.js'
import { circlePosts } from '../database/schema/circle.js'
import { fail, FlowDatabase } from '../flow/common.js'
import { PageQuery } from '../flow/pagination.js'
import { currentCommunityMember } from '../flow/community-scope.js'
import { OfficeAccount, requireChair } from './account.js'
import { record, type Tx } from './common.js'
import { lockOffice } from './handover.js'

export class PolicyDto {
  @ApiProperty() @IsInt() @Min(1) version!: number
  @ApiProperty({ enum:['private','open'] }) @IsIn(['private','open']) mode!: 'private'|'open'
  @ApiProperty({ enum:joinChoices }) @IsIn(joinChoices) join!: typeof joinChoices[number]
  @ApiProperty({ enum:inviteChoices }) @IsIn(inviteChoices) invite!: typeof inviteChoices[number]
  @ApiProperty() @Matches(/^(?:\p{Script=Han}{3}|[a-zA-Z]{1,6})?$/u) circleName!: string
}
export class PolicyInput extends PolicyDto {
  @ApiProperty() @Equals(true) confirmed!: boolean
}
export class SpaceMemberDto {
  @ApiProperty() number!: string
  @ApiProperty() name!: string
  @ApiProperty() registered!: boolean
  @ApiProperty({ type: [String] }) titles!: string[]
}
export class SpaceRosterDto {
  @ApiProperty({ type: [SpaceMemberDto] }) items!: SpaceMemberDto[]
  @ApiProperty() hasMore!: boolean
}
export class SpaceDto {
  @ApiProperty() id!: string
  @ApiProperty() name!: string
  @ApiProperty() registered!: boolean
  @ApiProperty({ type: [String], description: '本人在本群可展示的当前职务，主要在前' }) titles!: string[]
  @ApiProperty() canViewRoster!: boolean
  @ApiProperty() canInvite!: boolean
  @ApiProperty() circleName!: string
  @ApiProperty() version!: number
  @ApiProperty({ enum:['private','open'] }) mode!: 'private'|'open'
}
export class SpaceListDto {
  @ApiProperty({ type:[SpaceDto] }) items!: SpaceDto[]
  @ApiProperty() hasMore!: boolean
}
export function effective(mode: PolicyDto['mode'], settings: Pick<typeof offices.$inferSelect,'joinChoice'|'inviteChoice'>) {
  return {
    join: settings.joinChoice !== 'default' ? settings.joinChoice : mode === 'private' ? 'invitation' as const : 'free' as const,
    invite: settings.inviteChoice !== 'default' ? settings.inviteChoice : mode === 'private' ? 'registered' as const : 'members' as const,
  }
}
async function policy(tx: Tx, id: string, actor: string, write = false): Promise<PolicyDto> {
  if (write) await lockOffice(tx,id)
  await requireChair(tx,id,actor,true)
  const [data] = await tx.select({ version:offices.policyVersion, mode:communities.operatingMode, join:offices.joinChoice,
    invite:offices.inviteChoice, circleName:offices.circleName }).from(offices).innerJoin(communities,eq(communities.id,offices.communityId))
    .where(eq(offices.communityId,id)).for('share')
  return { ...data, circleName:data.circleName ?? '' }
}
export function mayInvite(choice: ReturnType<typeof effective>['invite'], manager: boolean, joined: boolean, registered: boolean) {
  return manager || (choice === 'members' && joined) || (choice === 'registered' && registered)
}

// Resolve only the caller's current memberships. Never return raw grants to the member UI.
async function readSpaces(tx: Tx, actor: string, page: Pick<PageQuery, 'offset' | 'limit'>, id?: string): Promise<SpaceListDto> {
  const rows = await tx.select({
    id: communities.id, name: communities.name, registered: communityMembers.isRegistered,
    circleName: offices.circleName, mode: communities.operatingMode, version: offices.policyVersion,
    joinChoice: offices.joinChoice, inviteChoice: offices.inviteChoice,
    chair: chairs.memberId, grants: delegates.permissions,
  }).from(communityMembers)
    .innerJoin(offices, eq(offices.communityId, communityMembers.communityId))
    .innerJoin(communities, eq(communities.id, offices.communityId))
    .leftJoin(chairs, and(eq(chairs.communityId, communities.id), eq(chairs.memberId, actor)))
    .leftJoin(delegates, and(eq(delegates.communityId, communities.id), eq(delegates.memberId, actor)))
    .where(and(eq(communityMembers.memberId, actor), currentCommunityMember,
      id !== undefined ? eq(communityMembers.communityId, id) : undefined))
    .orderBy(desc(communityMembers.joinConfirmedAt), communities.id).limit(page.limit + 1).offset(page.offset)
  const visible = rows.slice(0, page.limit)
  const titles = await groupLabels(tx, actor, [actor], visible.filter(r => r.registered).map(r => r.id))
  return {
    hasMore: rows.length > page.limit,
    items: visible.map(row => ({
      id: row.id, name: row.name, mode: row.mode, registered: row.registered, version: row.version,
      circleName: row.circleName || '', titles: titles.get(row.id + '/' + actor) ?? [],
      canViewRoster: !!row.chair || !!row.grants?.includes('members.list'),
      canInvite: mayInvite(effective(row.mode, row).invite, !!row.chair || !!row.grants?.length, true, row.registered),
    })),
  }
}

@ApiTags('office') @ApiBearerAuth()
@Controller('office')
export class PolicyController {
  constructor(private readonly db: FlowDatabase, private readonly account: OfficeAccount) {}
  @Get('communities/:id/policy') @Header('Cache-Control','no-store') @ApiOkResponse({ type: PolicyDto })
  async settings(@Param('id') id: string, @Headers('authorization') header?: string) {
    const actor = await this.account.actor(header)
    return this.db.db.transaction(tx => policy(tx,id,actor))
  }
  @Post('communities/:id/policy') @HttpCode(200) @ApiOkResponse({ type: PolicyDto })
  async save(@Param('id') id: string, @Body() input: PolicyInput, @Headers('authorization') header?: string) {
    const memberId = await this.account.actor(header)
    return this.db.db.transaction(async tx => {
      const before = await policy(tx,id,memberId,true)
      if (input.version !== before.version) fail('POLICY_CHANGED','设置已变化，请刷新后重新确认',409)
      const { mode, join, invite, circleName } = input
      const after = { mode, join, invite, circleName, version:before.version + 1 }
      await tx.update(offices).set({ policyVersion:after.version, circleName:circleName || null, joinChoice:join, inviteChoice:invite })
        .where(eq(offices.communityId,id))
      if (before.mode !== mode) {
        await tx.update(communities).set({ operatingMode:mode }).where(eq(communities.id,id))
        if (mode === 'private') {
          await tx.update(activities).set({ visibility:'members' }).where(and(eq(activities.communityId,id),eq(activities.visibility,'platform')))
          await tx.update(circlePosts).set({ visibility:'members' }).where(and(eq(circlePosts.communityId,id),eq(circlePosts.visibility,'platform')))
        }
      }
      await record(tx,{memberId},'policy.change',{before,after},id)
      return after
    })
  }
  @Get('spaces') @Header('Cache-Control','no-store') @ApiOkResponse({ type:SpaceListDto })
  async spaces(@Query() page: PageQuery, @Headers('authorization') header?: string): Promise<SpaceListDto> {
    const actor = await this.account.actor(header)
    return this.db.db.transaction(tx => readSpaces(tx, actor, page))
  }
  @Get('spaces/:id') @Header('Cache-Control','no-store') @ApiOkResponse({ type:SpaceDto })
  async space(@Param('id') id: string, @Headers('authorization') header?: string): Promise<SpaceDto> {
    const actor = await this.account.actor(header)
    const { items: [row] } = await this.db.db.transaction(tx => readSpaces(tx, actor, { offset: 0, limit: 1 }, id))
    if (!row || row.id !== id) fail('COMMUNITY_JOIN_REQUIRED','请先加入该社群',403)
    return row
  }
  @Get('spaces/:id/roster') @Header('Cache-Control','no-store') @ApiOkResponse({ type: SpaceRosterDto })
  async roster(@Param('id') id: string, @Query() page: PageQuery, @Headers('authorization') header?: string): Promise<SpaceRosterDto> {
    const actor = await this.account.actor(header)
    return this.db.db.transaction(async tx => {
      await authority(tx, id, actor, 'members.list')
      // Even managers must have a current membership to use the community homepage.
      const [self] = await tx.select({ member: communityMembers.memberId }).from(communityMembers)
        .where(and(eq(communityMembers.communityId, id), eq(communityMembers.memberId, actor), currentCommunityMember))
      if (!self) fail('COMMUNITY_JOIN_REQUIRED', '请先加入该社群', 403)
      const rows = await tx.select({
        member: members.id, name: members.displayName, number: communityMembers.userNumber,
        registered: communityMembers.isRegistered,
      }).from(communityMembers).innerJoin(members, eq(members.id, communityMembers.memberId))
        .where(and(eq(communityMembers.communityId, id), currentCommunityMember))
        .orderBy(communityMembers.sequenceNo).limit(page.limit + 1).offset(page.offset)
      const visible = rows.slice(0, page.limit)
      const titles = await groupLabels(tx, actor, visible.map(r => r.member), [id])
      return {
        hasMore: rows.length > page.limit,
        items: visible.map(r => ({
          number: r.number, name: r.name || '社群成员', registered: r.registered,
          titles: titles.get(id + '/' + r.member) ?? [],
        })),
      }
    })
  }
}
