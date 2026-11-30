import type { CardSettings, Member, MemberCard, ProfileDetails } from './api/types'

export const cardFields = [
  { key: 'wechatId', setting: 'showWechatId', label: '微信号', icon: 'chat' },
  { key: 'wechatQrUrl', setting: 'showWechatQr', label: '微信二维码', icon: 'scan' },
  { key: 'personalTag', setting: 'showPersonalTag', label: '个性标注', icon: 'compose' },
  { key: 'realName', setting: 'showRealName', label: '真实姓名', icon: 'person' },
  { key: 'email', setting: 'showEmail', label: '邮箱', icon: 'email' },
  { key: 'boundPhone', setting: 'showBoundPhone', label: '绑定手机号', icon: 'phone' },
  { key: 'hometown', setting: 'showHometown', label: '家乡', icon: 'location' },
  { key: 'bio', setting: 'showBio', label: '个人简介', icon: 'compose' },
  { key: 'resources', setting: 'showResources', label: '我有资源', icon: 'wallet' },
  { key: 'needs', setting: 'showNeeds', label: '我需资源', icon: 'heart' }
] as const

export const friendCardFields = [
  ...cardFields.map(field => ({ ...field, permission: field.key === 'wechatQrUrl' ? 'wechatQr' as const : field.key })),
  { key: 'industry', permission: 'industry', label: '行业', icon: 'flag' },
  { key: 'schools', permission: 'schools', label: '毕业学校', icon: 'flag' },
] as const
export type FriendCardField = typeof friendCardFields[number]['permission']
const fullOnly = new Set(['boundPhone', 'wechatId', 'wechatQrUrl'])

export function emptySettings(): CardSettings {
  return { showWechatId: false, showWechatQr: false, showPersonalTag: false, showRealName: false, showEmail: false, showBoundPhone: false, showHometown: false, showBio: false, showResources: false, showNeeds: false }
}

// Preview stays in page memory and uses the same field whitelist as the public card.
export function previewCard(member: Member, details: ProfileDetails, settings: CardSettings, mode?: 'simple' | 'full', friendFields: FriendCardField[] = []): MemberCard {
  const result: MemberCard = { avatarUrl: member.profileComplete ? member.avatarUrl : null, displayName: member.profileComplete ? member.displayName! : '游客' }
  if (mode === 'full') {
    for (const field of friendCardFields) {
      if (!friendFields.includes(field.permission)) continue
      if (field.key === 'industry') result.industry = details.industry
      else if (field.key === 'schools') result.schools = details.schools
      else result[field.key] = field.key === 'boundPhone' ? member.boundPhone : details[field.key]
    }
    return result
  }
  for (const field of cardFields) {
    if (mode === 'simple' && fullOnly.has(field.key)) continue
    if (settings[field.setting] === true) result[field.key] = field.key === 'boundPhone' ? member.boundPhone : details[field.key]
  }
  return result
}
