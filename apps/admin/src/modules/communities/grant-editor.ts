import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { officeApi, officeError, OfficeError, type OfficeTypes } from '../../services/office'
import { useOfficeDraft } from './office-draft'

type Row = OfficeTypes['DelegateDto']
type Permission = OfficeTypes['OfficePermissionDto']
type Change = OfficeTypes['DelegateChange']
type Form = Pick<Change, 'role' | 'permissions'>
type Preview = { request: Change; added: string[]; removed: string[]; sensitive: Permission[] }
export type GrantProps = {
  readOnly?: boolean
  actor: string; group: string; token: string; name: string; target: Row; catalog: Permission[]
}
export const grantRoles = { operator: '运营管理员', assistant: '助理管理员' } as const

export function useGrantEditor(props: GrantProps, saved: () => void, denied: (status:number) => void) {
  const { group, actor, token } = props
  const target = { ...props.target, permissions:[...props.target.permissions] }
  const catalog = props.catalog.map(item => ({ ...item }))
  const editing = !!target.revision
  const preset = catalog.filter(item => item.preset && !item.sensitive).map(item => item.key)
  const initial:Form = editing
    ? { role:target.role, permissions:[...target.permissions] }
    : { role:'operator', permissions:preset }
  const form = ref<Form>(initial)
  const draftKey = JSON.stringify(['grant', target.number, target.revision])
  const { ready, warning, clear } = useOfficeDraft(props, draftKey, form, props.name+' · '+target.name+'的管理权限')
  const busy = ref(false), error = ref(''), needsReload = ref(false)
  const preview = shallowRef<Preview>(), confirmingRisk = ref(false)
  const keys = new Set(catalog.map(item => item.key))
  const modules = [...new Set(catalog.map(item => item.group))].map(name => {
    const items = catalog.filter(item => item.group === name)
    return { name, items, regular:items.filter(item => !item.sensitive), sensitive:items.filter(item => item.sensitive) }
  })
  const expanded = ref(modules.find(m => m.name === '会员与入会')?.name ?? modules[0]?.name)
  const counts = computed(() => {
    const selected = catalog.filter(item => form.value.permissions.includes(item.key))
    const sensitive = selected.filter(item => item.sensitive).length
    return { sensitive, regular:selected.length-sensitive }
  })
  const client = officeApi(token)
  let active = true
  onScopeDispose(() => { active = false })
  const current = () => active && props.group === group && props.actor === actor && props.token === token
    && target.number === props.target.number && target.revision === props.target.revision
  function valid(values: string[]) {
    return Array.isArray(values) && values.every(k => keys.has(k)) && values.length === new Set(values).size
  }
  if (!keys.size || !valid(target.permissions)) {
    needsReload.value = true
    error.value = '权限目录与管理员资料不一致，请刷新后重新选择。'
  }
  watch(ready, loaded => {
    if (!loaded) return
    const draft = form.value
    if (!draft || !['operator','assistant'].includes(draft.role) || !valid(draft.permissions)) {
      form.value = initial
      warning.value = '草稿与当前权限目录不一致，已恢复到编辑前。'
    }
  }, { immediate:true, flush:'sync' })
  const locked = computed(() => !!props.readOnly || !ready.value || busy.value || needsReload.value || !!preview.value)

  function select(role:Row['role']) {
    if (locked.value || form.value.role === role) return
    form.value = { role, permissions:role === 'operator' && !editing ? preset : [] }
  }
  function update(items:Permission[], include:boolean) {
    if (locked.value) return
    const next = new Set(form.value.permissions)
    for (const item of items) {
      if (include) next.add(item.key)
      else next.delete(item.key)
    }
    form.value = { role:form.value.role, permissions:catalog.filter(item => next.has(item.key)).map(item => item.key) }
  }
  function toggle(item:Permission) {
    update([item], !form.value.permissions.includes(item.key))
  }
  function batch(group:string, include:boolean) {
    update(modules.find(m => m.name === group)?.regular ?? [], include)
  }
  function ask(action:Change['action']) {
    if (locked.value || !current() || editing === (action === 'appoint')) return
    const drop = action === 'clear' || action === 'remove'
    const role = drop ? target.role : form.value.role
    const permissions = drop ? [] : [...form.value.permissions]
    const granted = catalog.filter(r => permissions.includes(r.key))
    const added = granted.filter(r => !target.permissions.includes(r.key))
    const removed = catalog.filter(r => target.permissions.includes(r.key) && !permissions.includes(r.key))
    const sensitive = granted.filter(r => r.sensitive && (role !== target.role || !target.permissions.includes(r.key)))
    error.value = ''
    confirmingRisk.value = false
    preview.value = {
      request: { number:target.number, action, revision:target.revision, role, permissions, confirmed:sensitive.map(r => r.key) },
      added:added.map(r => r.label), removed:removed.map(r => r.label), sensitive,
    }
  }
  function cancel() {
    if (busy.value) return
    preview.value = undefined
    confirmingRisk.value = false
  }
  async function submit(sensitiveConfirmed = false) {
    const decision = preview.value
    if (props.readOnly || !current() || !decision || busy.value || needsReload.value) return
    if (decision.sensitive.length) {
      if (!confirmingRisk.value) {
        confirmingRisk.value = true
        return
      }
      // A repeated first-step action must never double as sensitive consent.
      if (!sensitiveConfirmed) return
    }
    busy.value = true
    try {
      await client.changeDelegate(group, decision.request)
    } catch (e) {
      if (!current()) return
      busy.value = false
      cancel()
      if (e instanceof OfficeError && [401,403].includes(e.status)) {
        needsReload.value = true
        denied(e.status)
        return
      }
      const unknown = !(e instanceof OfficeError) || e.status >= 500 || e.status === 408
      needsReload.value = unknown || e.status === 409 || e.code === 'DELEGATE_TARGET'
      error.value = unknown ? '暂时无法确认保存结果，请刷新名单核对当前权限。' : officeError(e)
      return
    }
    if (!current()) return
    clear()
    saved()
  }
  return { form, editing, modules, expanded, preset, ready, warning, counts, busy, error, needsReload, locked,
    preview, confirmingRisk, select, toggle, batch, ask, cancel, submit }
}
