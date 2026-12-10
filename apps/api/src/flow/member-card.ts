import { Injectable } from '@nestjs/common'
import { and, eq, inArray } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { members, memberVisibilities } from '../database/schema/members.js'
import { communityMembers } from '../database/schema/communities.js'
import { friendCardFields, memberFriendCardVisibilities, type FriendCardField } from '../database/schema/social.js'
import { areFriends } from '../social/service.js'
import { DEFAULT_COMMUNITY_ID } from './member-number.js'
import { fail, FlowDatabase } from './common.js'
import { complete, IdentityService, validAvatar, type Member } from './identity.js'
import { AvatarInput } from './dto.js'
import { cityCode, uniqueSchools } from './fellow-profile.js'
import { requireMemberConsent } from '../platform/legal.js'
import { ContentSafetyService } from '../content-safety/service.js'
import { CardSettingsDto, MemberCardDto, ProfileDetailsDto, ProfileDetailsInput, WechatQrDto, type CardMode } from './member-card-dto.js'

const fields = ['realName', 'email', 'hometown', 'bio', 'resources', 'needs', 'wechatId', 'personalTag'] as const
const descriptionFields = ['hometown', 'bio', 'resources', 'needs', 'personalTag', 'industry', 'schools'] as const
const visibilityFields = {
  showRealName: 'realName', showEmail: 'email', showBoundPhone: 'boundPhone',
  showHometown: 'hometown', showBio: 'bio', showResources: 'resources', showNeeds: 'needs',
  showWechatId: 'wechatId', showPersonalTag: 'personalTag',
} as const
const settingKeys = [...Object.keys(visibilityFields), 'showWechatQr'] as (keyof Omit<CardSettingsDto, 'friendFields'>)[]
const qrUrl = (member: Member) => member.wechatQrFile ? `/api/v1/members/${member.id}/wechat-qr` : null
const descriptionValues = (source: Partial<Member>, selected: readonly (typeof descriptionFields[number])[] = descriptionFields) =>
  selected.flatMap(field => field === 'schools' ? source.schools ?? [] : [source[field]])
const profileDetails = (member: Member): ProfileDetailsDto => ({
  ...Object.fromEntries(fields.map(field => [field, member[field] ?? null])), wechatQrUrl: qrUrl(member),
  industry: member.industry ?? null, schools: member.schools ?? [], hometownCityCode: member.hometownCityCode ?? null,
}) as ProfileDetailsDto

export function cardSettings(row?: Partial<CardSettingsDto>): CardSettingsDto {
  return Object.fromEntries(settingKeys.map(key => [key, row?.[key] === true])) as unknown as CardSettingsDto
}

export function publicCard(member: Member, settings: CardSettingsDto): MemberCardDto {
  const card: MemberCardDto = {
    avatarUrl: complete(member) ? member.avatarUrl : null,
    displayName: complete(member) ? member.displayName! : `游客${member.memberNumber}`,
  }
  for (const [setting, field] of Object.entries(visibilityFields)) {
    if (settings[setting as keyof Omit<CardSettingsDto, 'friendFields'>]) card[field] = member[field]
  }
  if (settings.showWechatQr) card.wechatQrUrl = qrUrl(member)
  return card
}

export function detailedCard(member: Member, allowed: readonly FriendCardField[]): MemberCardDto {
  const card = publicCard(member, cardSettings())
  for (const field of allowed) {
    if (field === 'wechatQr') card.wechatQrUrl = member.wechatQrFile ? `${qrUrl(member)}?mode=full` : null
    else if (field === 'schools') card.schools = member.schools ?? []
    else card[field] = member[field] ?? null
  }
  return card
}

@Injectable()
export class MemberCardService {
  constructor(private readonly database: FlowDatabase, private readonly identity: IdentityService,
    private readonly contentSafety?: ContentSafetyService) {}

  async profile(header?: string): Promise<ProfileDetailsDto> {
    const member = (await this.identity.require(header))!
    return profileDetails(member)
  }

  async saveProfile(input: ProfileDetailsInput, header?: string): Promise<ProfileDetailsDto> {
    const member = (await this.identity.require(header))!
    const values: Partial<Member> = Object.fromEntries(fields.filter(field => input[field] !== undefined).map(field => [field, input[field]!.trim() || null]))
    if (input.industry !== undefined) values.industry = input.industry.trim() || null
    if (input.schools !== undefined) values.schools = uniqueSchools(input.schools)
    if (input.hometownCityCode !== undefined) {
      const hometown = values.hometown === undefined ? member.hometown : values.hometown
      values.hometownCityCode = hometown ? cityCode(input.hometownCityCode) : null
    } else if (values.hometown !== undefined && values.hometown !== member.hometown) {
      // A previous client may replace the city text without sending its code.
      values.hometownCityCode = null
    }
    if (this.contentSafety) {
      await requireMemberConsent(this.database.db, member.id, false)
      // These descriptions can appear on cards and in member features. Contact identifiers are not sent for review.
      await this.contentSafety.checkText(member.id, 1, descriptionValues(values))
    }
    await this.database.db.transaction(async tx => {
      await requireMemberConsent(tx, member.id, true)
      await tx.update(members).set(values).where(eq(members.id, member.id))
    })
    return profileDetails({ ...member, ...values })
  }

  private async settingsFor(id: string) {
    const [settings] = await this.database.db.select().from(memberVisibilities).where(eq(memberVisibilities.memberId, id)).limit(1)
    return cardSettings(settings)
  }

  private async friendFields(id: string): Promise<FriendCardField[]> {
    const [row] = await this.database.db.select({ fields: memberFriendCardVisibilities.fields }).from(memberFriendCardVisibilities)
      .where(eq(memberFriendCardVisibilities.memberId, id)).limit(1)
    return friendCardFields.filter(field => row?.fields.includes(field))
  }

  async settings(header?: string, mode?: CardMode): Promise<CardSettingsDto> {
    const member = (await this.identity.require(header))!
    const settings = await this.settingsFor(member.id)
    return mode === 'full' ? { ...settings, friendFields: await this.friendFields(member.id) } : settings
  }

  async saveSettings(input: CardSettingsDto, header?: string): Promise<CardSettingsDto> {
    const member = (await this.identity.require(header))!
    // Old clients do not know the new switches; omission must not revoke them.
    const values = Object.fromEntries(settingKeys.filter(key => input[key] !== undefined).map(key => [key, input[key] === true]))
    const reviewFields = descriptionFields.filter(field => input.friendFields?.includes(field) ||
      Object.entries(visibilityFields).some(([setting, target]) => field === target && values[setting]))
    const approved = descriptionValues(member, reviewFields)
    if (this.contentSafety && approved.some(Boolean)) await this.contentSafety.checkText(member.id, 1, approved)
    await this.database.db.transaction(async tx => {
      if (this.contentSafety && reviewFields.length) {
        const [latest] = await tx.select().from(members).where(eq(members.id, member.id)).limit(1).for('update')
        if (!latest || JSON.stringify(descriptionValues(latest, reviewFields)) !== JSON.stringify(approved)) {
          fail('PROFILE_CHANGED', '资料已更新，请重新保存展示设置', 409)
        }
      }
      await tx.insert(memberVisibilities).values({ memberId: member.id, ...values }).onDuplicateKeyUpdate({ set: values })
      if (input.friendFields !== undefined) {
        const fields = input.friendFields
        await tx.insert(memberFriendCardVisibilities).values({ memberId: member.id, fields }).onDuplicateKeyUpdate({ set: { fields } })
      }
    })
    const settings = await this.settingsFor(member.id)
    return input.friendFields === undefined ? settings : { ...settings, friendFields: await this.friendFields(member.id) }
  }

  private async requireCardAccess(viewerId: string, ownerId: string) {
    if (viewerId === ownerId) return
    const registered = await this.database.db.select({ id: communityMembers.memberId }).from(communityMembers)
      .where(and(eq(communityMembers.communityId, DEFAULT_COMMUNITY_ID), eq(communityMembers.isRegistered, true),
        inArray(communityMembers.memberId, [viewerId, ownerId])))
    if (registered.some(row => row.id === ownerId) && !registered.some(row => row.id === viewerId)) {
      fail('COMMUNITY_CARD_RESTRICTED', '仅本社群在册会员可查看此名片', 403)
    }
  }

  async card(id: string, header?: string, mode?: CardMode): Promise<MemberCardDto> {
    const caller = (await this.identity.require(header))!
    if (!complete(caller)) fail('PROFILE_INCOMPLETE', '请先完善手机号、头像和用户名称', 403)
    const [member] = await this.database.db.select().from(members).where(and(eq(members.id, id), eq(members.kind, 'member'))).limit(1)
    if (!member) fail('NOT_FOUND', '会员名片不存在', 404)
    if (mode === 'full') {
      if (caller.id === member.id) return detailedCard(member, friendCardFields)
      if (!await areFriends(this.database.db, caller.id, member.id)) fail('FRIEND_REQUIRED', '成为好友后可以查看详版名片', 403)
      return detailedCard(member, await this.friendFields(member.id))
    }
    await this.requireCardAccess(caller.id, member.id)
    const settings = await this.settingsFor(member.id)
    if (mode === 'simple') {
      settings.showBoundPhone = false
      settings.showWechatId = false
      settings.showWechatQr = false
    }
    return publicCard(member, settings)
  }

  private qrDirectory() { return resolve(process.env.LOCAL_MEMBER_QR_DIRECTORY || '.local-uploads/member-wechat-qr') }

  async saveWechatQr(input: AvatarInput, header?: string): Promise<WechatQrDto> {
    const member = (await this.identity.require(header))!
    const bytes = await validAvatar(input)
    const file = `${randomUUID()}.${input.mimeType === 'image/png' ? 'png' : 'jpg'}`
    await mkdir(this.qrDirectory(), { recursive: true })
    await writeFile(resolve(this.qrDirectory(), file), bytes, { flag: 'wx' })
    await this.database.db.update(members).set({ wechatQrFile: file }).where(eq(members.id, member.id))
    return { wechatQrUrl: qrUrl({ ...member, wechatQrFile: file }) }
  }

  async removeWechatQr(header?: string): Promise<WechatQrDto> {
    const member = (await this.identity.require(header))!
    await this.database.db.update(members).set({ wechatQrFile: null }).where(eq(members.id, member.id))
    return { wechatQrUrl: null }
  }

  async wechatQr(id: string, header?: string, mode?: CardMode) {
    const caller = (await this.identity.require(header))!
    if (caller.id !== id && !complete(caller)) fail('PROFILE_INCOMPLETE', '请先完善手机号、头像和用户名称', 403)
    const [member] = await this.database.db.select().from(members).where(and(eq(members.id, id), eq(members.kind, 'member'))).limit(1)
    if (!member) fail('NOT_FOUND', '微信二维码不存在', 404)
    if (caller.id !== member.id) {
      if (mode === 'full') {
        if (!await areFriends(this.database.db, caller.id, member.id) || !(await this.friendFields(member.id)).includes('wechatQr')) {
          fail('NOT_FOUND', '微信二维码不存在', 404)
        }
      } else {
        await this.requireCardAccess(caller.id, member.id)
        if (mode === 'simple' || !(await this.settingsFor(member.id)).showWechatQr) fail('NOT_FOUND', '微信二维码不存在', 404)
      }
    }
    if (!member.wechatQrFile) fail('NOT_FOUND', '微信二维码不存在', 404)
    if (!/^[a-f0-9-]{36}\.(png|jpg)$/.test(member.wechatQrFile)) fail('NOT_FOUND', '微信二维码不存在', 404)
    try {
      return { bytes: await readFile(resolve(this.qrDirectory(), member.wechatQrFile)), type: member.wechatQrFile.endsWith('.png') ? 'image/png' : 'image/jpeg' }
    } catch { fail('NOT_FOUND', '微信二维码不存在', 404) }
  }
}
