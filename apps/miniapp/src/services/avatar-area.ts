import { provide, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { useSessionStore } from '@/stores/session'

export interface AvatarTarget {
  memberId: string
  displayName?: string | null
  avatarUrl?: string | null
}

export const openMemberAvatar = Symbol('open-member-avatar')

export function useAvatarArea() {
  const session = useSessionStore()
  const avatarTarget = ref<AvatarTarget | null>(null)
  const avatarRevision = ref(0)
  const avatarVisible = ref(true)
  function openAvatar(person?: (Omit<AvatarTarget, 'memberId'> & { memberId?: string | null }) | null) {
    if (person?.memberId) {
      avatarTarget.value = { memberId: person.memberId, displayName: person.displayName, avatarUrl: person.avatarUrl }
      avatarRevision.value++
    }
  }
  function closeAvatar() { avatarTarget.value = null }
  provide(openMemberAvatar, openAvatar)
  watch(() => [session.epoch, session.member?.id], ([epoch, memberId], [previousEpoch, previousId]) => {
    if (epoch !== previousEpoch || previousId && memberId !== previousId) closeAvatar()
  })
  onHide(() => { avatarVisible.value = false })
  onShow(() => { avatarVisible.value = true; avatarRevision.value++ })
  return { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar }
}
