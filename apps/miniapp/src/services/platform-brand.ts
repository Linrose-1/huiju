import { computed, ref } from 'vue'
import { activeSpace, selectSpace } from './space-context'
import { onShow } from '@dcloudio/uni-app'
import { api, ApiError } from '@/services/api'
import type { PlatformAppearance } from '@/services/api/types'

const defaultTabNames = { circle: '商友圈', activity: '友聚会', assistant: 'i 助手', mine: '我世界' }
export const defaultBrandName = '有聚点'
export const platformBrand = ref<PlatformAppearance>({
  displayName: defaultBrandName, visible: true, logoUrl: null, tabNames: defaultTabNames, partners: [],
})
let refreshing: Promise<void> | null = null

export function refreshPlatformBrand(): Promise<void> {
  if (refreshing) return refreshing
  refreshing = (async () => {
    try {
      const value = await api.platformAppearance()
      platformBrand.value = {
        ...value,
        tabNames: {
          circle: value.tabNames.circle || defaultTabNames.circle,
          activity: value.tabNames.activity || defaultTabNames.activity,
          assistant: value.tabNames.assistant || defaultTabNames.assistant,
          mine: value.tabNames.mine || defaultTabNames.mine,
        },
      }
    } catch (error) {
      platformBrand.value = { ...platformBrand.value, partners: [] }
      if (!(error instanceof ApiError) || error.status !== 404) throw error
      const legacy = await api.platformBrand()
      platformBrand.value = { ...legacy, logoUrl: null, tabNames: defaultTabNames, partners: [] }
    }
  })().finally(() => { refreshing = null })
  return refreshing
}

const appliedNames = Object.values(defaultTabNames)
function applyTabNames() {
  const { circle, activity, assistant, mine } = scopedBrand.value.tabNames
  const names = [circle, activity, assistant, mine]
  names.forEach((text, index) => {
    if (appliedNames[index] === text || typeof uni.setTabBarItem !== 'function') return
    uni.setTabBarItem({ index, text, success: () => { appliedNames[index] = text }, fail: () => undefined })
  })
}

const scopedBrand = computed(() => {
  const base = platformBrand.value, name = activeSpace.value?.circleName
  return name ? { ...base, tabNames:{ ...base.tabNames,circle:name } } : base
})
let spaceRevision = 0
export async function refreshActiveSpace() {
  const previous = activeSpace.value
  if (!previous) return
  const revision = ++spaceRevision
  const current = () => revision === spaceRevision && previous === activeSpace.value
  try {
    const latest = await api.space(previous.id)
    if (!current()) return
    selectSpace(latest)
  } catch (e) {
    if (!current()) return
    if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
      selectSpace()
      uni.showToast({ title: '当前社群已无法访问，已返回平台', icon: 'none' })
    } else {
      // 弱网时保留浏览对象，待权限复核成功后再开放名单及邀请。
      selectSpace({ ...previous, canInvite: false, canViewRoster: false })
      uni.showToast({ title: '社群信息暂未更新，请稍后重试', icon: 'none' })
    }
  }
  applyTabNames()
}
export function usePlatformBrand() {
  onShow(async () => {
    applyTabNames()
    if (activeSpace.value) await refreshActiveSpace()
    await refreshPlatformBrand().catch(() => undefined)
    applyTabNames()
  })
  return scopedBrand
}
