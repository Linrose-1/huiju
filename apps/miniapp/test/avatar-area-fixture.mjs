import { ref } from 'vue'

export function useAvatarArea() {
  const avatarTarget = ref(null)
  return {
    avatarTarget, avatarRevision: ref(0), avatarVisible: ref(true),
    openAvatar(person) { if (person?.memberId) avatarTarget.value = person },
    closeAvatar() { avatarTarget.value = null },
  }
}
