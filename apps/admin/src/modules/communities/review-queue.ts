import { computed, onScopeDispose, ref, watch } from 'vue'
import { officeApi, OfficeError, officeError, type OfficeTypes } from '../../services/office'

const types = [
  { key: 'members.join', label: '普通入群' },
  { key: 'members.free', label: '免费在册' },
  { key: 'fees.review', label: '收费在册' },
] as const
type Kind = (typeof types)[number]['key']
export type Applicant = {
  id: string; number: string; name: string; time: string
  ownApplication?: boolean; source?: string; amount?: string; alreadyRegistered?: boolean
}
export type Decision = {
  applicant: Applicant; kind: Kind; label: string; approve: boolean
}
type Scope = {
  readOnly?: boolean
  group: string; token: string; permissions: string[]; actor: string; initial?: string; target?: string
}
type Events = {
  (event: 'denied', status: number): void
  (event: 'count', key: string, value: number): void
  (event: 'changed'): void
}

function joinApplication(item: OfficeTypes['JoinItem']): Applicant {
  // The admission queue returns UTC, whereas office work already uses Beijing time.
  const time = new Date(Date.parse(item.createdAt) + 8 * 3600000).toISOString().slice(0,16).replace('T',' ')
  return { id:item.id, ownApplication:item.ownApplication, number:item.number, name:item.name, time, source:item.invited ? '受邀申请' : '自主申请' }
}
function registration(item: OfficeTypes['WorkRow']): Applicant {
  const [number, name, at, , amount] = item.cells
  return { id:item.id, ownApplication:item.ownApplication, number:number || '—', name:name || '会员', time:at?.slice(0,16) || '—',
    alreadyRegistered:item.alreadyRegistered,
    amount:amount?.replace(/\B(?=(\d{3})+\b)/g, ',') }
}

export function useReviewQueue(props: Scope, emit: Events) {
  const allowed = computed(() => types.filter(t => props.permissions.includes(t.key)))
  const kind = ref<Kind>()
  const current = computed(() => allowed.value.find(t => t.key === kind.value))
  const joined = computed(() => kind.value === 'members.join')
  const paid = computed(() => kind.value === 'fees.review')
  const rows = ref<Applicant[]>([]), selected = ref<Applicant>()
  const more = ref(false), loading = ref(false), saving = ref(false), target = ref<string>()
  const error = ref(''), notice = ref(''), problem = ref('')
  const seatsFull = ref(false), defaultTitle = ref<string>()
  const full = computed(() => seatsFull.value && !selected.value?.alreadyRegistered)
  const proof = ref(''), proofBusy = ref(false), proofRead = ref(false)
  const confirm = ref<Decision>()
  const canApprove = computed(() => !props.readOnly && !!selected.value && !selected.value.ownApplication && !full.value && (!paid.value || proofRead.value))
  let generation = 0, offset = 0, proofRequest = 0
  onScopeDispose(() => { generation++; proofRequest++ })

  function select(row?: Applicant) {
    if (saving.value || (row && !rows.value.includes(row))) return
    proofRequest++
    selected.value = row
    confirm.value = undefined
    problem.value = proof.value = ''
    proofRead.value = proofBusy.value = false
  }

  function handleFailure(e: unknown) {
    if (e instanceof OfficeError && (e.status === 403 || e.status === 401)) {
      generation++
      rows.value = []
      loading.value = saving.value = more.value = false
      select()
      error.value = officeError(e)
      emit('denied', e.status)
      return true
    }
    return false
  }

  async function load(append = false) {
    if (saving.value || (append && (loading.value || !more.value))) return
    const section = current.value?.key
    const id = ++generation
    error.value = ''
    if (!append) {
      offset = 0
      rows.value = []
      more.value = seatsFull.value = loading.value = false
      defaultTitle.value = undefined
      select()
    }
    if (!section) return
    const api = officeApi(props.token)
    const limit = target.value ? 1 : 12
    loading.value = true
    try {
      let items: Applicant[], hasMore: boolean, total: number | undefined
      if (section === 'members.join') {
        const result = await api.joinQueue(props.group, offset, limit, target.value)
        if (id !== generation) return
        items = result.items.map(joinApplication)
        hasMore = result.hasMore
        total = result.total
      } else {
        const result = await api.officeWork(props.group, { section, offset, limit, target:target.value })
        if (id !== generation) return
        items = result.items.map(registration)
        hasMore = result.hasMore
        total = result.total
        seatsFull.value = result.seatFull === true
        defaultTitle.value = result.defaultTitle
      }
      if (hasMore && !items.length) throw new Error('无效的申请分页')
      offset += items.length
      // Deep links must never fall back to a different applicant if the target has gone.
      if (target.value) items = items.filter(r => r.id === target.value)
      rows.value.push(...items.filter(r => !rows.value.some(old => old.id === r.id)))
      more.value = hasMore && !target.value
      if (!append) select(rows.value[0])
      if (!target.value && total != null) emit('count', section, total)
    } catch (e) {
      if (id === generation && !handleFailure(e)) error.value = officeError(e)
    } finally { if (id === generation) loading.value = false }
  }

  function choose(key: Kind, specific?: string) {
    if (saving.value || !allowed.value.some(t => t.key === key)) return
    kind.value = key
    notice.value = ''
    target.value = specific
    return load()
  }
  watch([() => props.group, () => props.actor, () => props.token, () => props.initial, () => props.target,
    () => allowed.value.map(t => t.key).join(',')], () => {
    saving.value = false
    notice.value = ''
    const preferred = allowed.value.find(t => t.key === props.initial)
    kind.value = (props.target && props.initial ? preferred : preferred ?? allowed.value[0])?.key
    target.value = preferred || !props.initial ? props.target : undefined
    void load()
  }, { immediate:true })

  async function viewProof() {
    const row = selected.value
    if (!row || !current.value || !paid.value || proofBusy.value || saving.value || confirm.value) return
    const request = ++proofRequest
    proofBusy.value = true
    proofRead.value = false
    problem.value = ''
    try {
      const result = await officeApi(props.token).officeProof(props.group, { target:row.id })
      if (request === proofRequest && row === selected.value) {
        if (!result.image) problem.value = '未找到缴费凭证，请刷新申请核对。'
        else proof.value = result.image
      }
    } catch (e) {
      if (request === proofRequest && row === selected.value && !handleFailure(e)) problem.value = officeError(e)
    } finally { if (request === proofRequest) proofBusy.value = false }
  }

  function decide(approve: boolean) {
    if (props.readOnly || !current.value || !selected.value || selected.value.ownApplication || saving.value || proofBusy.value || proof.value || confirm.value ||
      (approve ? !canApprove.value : selected.value.alreadyRegistered)) return
    problem.value = notice.value = ''
    confirm.value = { applicant:selected.value, kind:current.value.key, label:current.value.label, approve }
  }

  async function submit(decision: Decision, reason = '', clear?: () => void) {
    if (props.readOnly || saving.value || confirm.value !== decision || decision.kind !== current.value?.key ||
        selected.value !== decision.applicant || decision.applicant.ownApplication || (decision.approve && !canApprove.value)) return
    const { applicant, approve } = decision
    const rejection = !approve && !joined.value
    if (rejection && (!reason.trim() || Array.from(reason.trim()).length > 500)) return
    const id = generation
    const api = officeApi(props.token)
    saving.value = true
    try {
      if (joined.value) await api.decideJoin(props.group, applicant.id, approve)
      else await api.officeAct(props.group, {
        action:approve ? (paid.value ? 'paid' : 'free') : (paid.value ? 'rejectPaid' : 'rejectFree'),
        target:applicant.id, ...rejection ? {reason:reason.trim()} : {},
      })
      if (id !== generation) return
      clear?.()
      notice.value = applicant.name + (approve ?
        (joined.value ? ' 已加入本群，资格为普通成员' :
          applicant.alreadyRegistered ? ' 的申请已核准，保留原在册资格和职务' : ' 已成为正式在册会员') :
        (joined.value ? ' 的入群申请已拒绝' : ' 的在册申请未通过，原因已记录'))
      target.value = undefined
      emit('changed')
    } catch (e) {
      if (id !== generation || handleFailure(e)) return
      if (e instanceof OfficeError && e.code === 'PLAN_FULL' && !applicant.alreadyRegistered) seatsFull.value = true
      else if (!(e instanceof OfficeError) || e.status >= 500 || e.status === 409 || e.status === 404) {
        // Unknown result or changed application: re-read the queue before allowing another decision.
        selectAfterError(e)
        return
      } else problem.value = officeError(e)
      confirm.value = undefined
      return
    } finally { if (id === generation) saving.value = false }
    await load()
  }

  function selectAfterError(e: unknown) {
    saving.value = false
    generation++
    loading.value = more.value = false
    rows.value = []
    select()
    error.value = (e instanceof OfficeError ? officeError(e) : '提交结果暂未确认') + '，请刷新申请核对。'
  }
  return { allowed, current, joined, paid, rows, selected, more, loading, saving, target, error, notice, problem,
    full, defaultTitle, proof, proofBusy, proofRead, confirm, canApprove, load, choose, select, viewProof, decide, submit }
}
