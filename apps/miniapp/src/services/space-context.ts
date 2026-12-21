import { computed, ref } from 'vue'
import type { Space } from './api/types'
import { useSessionStore } from '@/stores/session'

// Per-device selection only. Membership and access are rechecked by the API.
const selection = ref<{ epoch: number; memberId: string; group: Space }>()
export const activeSpace = computed(() => {
  const session = useSessionStore(), current = selection.value
  return current && session.token && current.epoch === session.epoch && current.memberId === session.member?.id ? current.group : undefined
})
export function selectSpace(group?: Space) {
  const session = useSessionStore()
  selection.value = group && session.member ? { group, epoch:session.epoch, memberId:session.member.id } : undefined
}
export function usePublication() {
  const group = ref<Space>()
  const scope = ref<'members'|'registered'|'platform'>('members')
  const choices = computed(() => [
    { value:'members' as const, label:'社群全部成员' },
    ...(group.value?.registered ? [{ value:'registered' as const, label:'仅正式在册会员' }] : []),
    ...(group.value?.mode === 'open' ? [{ value:'platform' as const, label:'平台公开' }] : []),
  ])
  function choose(e: {detail:{value:string|number}}) {
    scope.value = choices.value[Number(e.detail.value)]?.value || 'members'
  }
  function setGroup(value?: Space) {
    group.value = value
    if (!choices.value.some(item=>item.value===scope.value)) scope.value = 'members'
  }
  function publication() {
    return group.value ? { communityId:group.value.id, policyVersion:group.value.version, visibility:scope.value } : {}
  }
  const selectedIndex = computed(()=>choices.value.findIndex(item=>item.value===scope.value))
  return { group, choices, selectedIndex, choose, setGroup, publication }
}
