import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, type EffectScope } from 'vue'
import { OfficeError } from '../src/services/office'
import { useReviewQueue } from '../src/modules/communities/review-queue'

const calls = vi.hoisted(() => ({joinQueue:vi.fn(), decideJoin:vi.fn(), officeWork:vi.fn(), officeProof:vi.fn(), officeAct:vi.fn()}))
vi.mock('../src/services/admin', () => ({}))
vi.mock('../src/services/office', async importOriginal => ({
  ...await importOriginal<typeof import('../src/services/office')>(), officeApi:() => calls,
}))

const paid = 'fees.review', free = 'members.free', join = 'members.join'
const request = { id:'a', number:'A4', name:'薛晓', invited:true, createdAt:'2026-12-25T17:40:00.000Z' }
const item = { id:'b', cells:['B5','戴田','2026-12-26 01:42:31','待核对','1200.00'] }
const empty = { items:[], total:0, hasMore:false }
const membership = { items:[item], hasMore:false, total:1, defaultTitle:'会员' }
const scopes: EffectScope[] = []
beforeEach(() => { vi.resetAllMocks() })
afterEach(() => { scopes.splice(0).forEach(scope => scope.stop()) })

function setup(permissions:string[], initial?:string, target?:string) {
  const props = reactive({readOnly:false,group:'south', actor:'secretary', token:'session', permissions, initial, target})
  const scope = effectScope(), emit = vi.fn()
  scopes.push(scope)
  return { q:scope.run(() => useReviewQueue(props, emit))!, props, emit, scope }
}

describe('community application review desk', () => {
  it.each([join,free,paid])('keeps %s available for reading but refuses approval and rejection during retention',async section=>{
    calls.joinQueue.mockResolvedValue({...empty,items:[request]})
    calls.officeWork.mockResolvedValue(membership)
    const {q,props}=setup([section],section)
    await nextTick()
    expect(q.selected.value?.id).toBe(section===join?'a':'b')
    q.proofRead.value=true
    q.decide(true)
    const pending=q.confirm.value
    expect(pending).toBeDefined()
    props.readOnly=true
    await q.submit(pending!)
    expect(calls.officeAct).not.toHaveBeenCalled()
    expect(calls.decideJoin).not.toHaveBeenCalled()
    q.confirm.value=undefined
    q.decide(false)
    expect(q.confirm.value).toBeUndefined()
    expect(q.canApprove.value).toBe(false)
  })
  it.each([join,free,paid])('never offers a decision for a personal application in %s',async section=>{
    calls.joinQueue.mockResolvedValue({...empty,items:[{...request,ownApplication:true}]})
    calls.officeWork.mockResolvedValue({...membership,items:[{...item,ownApplication:true}]})
    const {q}=setup([section],section)
    await nextTick()
    expect(q.selected.value?.ownApplication).toBe(true)
    q.proofRead.value=true
    expect(q.canApprove.value).toBe(false)
    q.decide(true)
    q.decide(false)
    expect(q.confirm.value).toBeUndefined()
  })

  it('asks for no ungranted queue and does not turn a forbidden request into a different applicant', async () => {
    const { q, props } = setup([], paid, 'b')
    props.permissions = [join]
    await nextTick()
    expect(q.current.value).toBeUndefined()
    expect(calls.officeWork).not.toHaveBeenCalled()
    expect(calls.joinQueue).not.toHaveBeenCalled()
    calls.officeWork.mockResolvedValueOnce(membership)
    props.permissions = [paid]
    await nextTick()
    expect(calls.officeWork).toHaveBeenCalledWith('south', {section:paid, target:'b', offset:0, limit:1})
    expect(q.selected.value?.name).toBe('戴田')
    props.permissions = []
    await nextTick()
    expect(q.rows.value).toHaveLength(0)
    expect(q.selected.value).toBeUndefined()
    expect(q.current.value).toBeUndefined()
  })

  it('reports zero for an empty queue and retains the current selection and raw offset on retry', async () => {
    calls.joinQueue.mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({items:[request],total:2,hasMore:true})
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({items:[{...request,id:'c'}],total:2,hasMore:false})
    const { q, emit } = setup([join])
    await nextTick()
    expect(emit).toHaveBeenCalledWith('count', join, 0)
    expect(q.selected.value).toBeUndefined()
    await q.load()
    expect(q.selected.value?.time).toBe('2026-12-26 01:40')
    expect(q.selected.value?.source).toBe('受邀申请')
    await q.load(true)
    expect(q.error.value).toBeTruthy()
    expect(q.selected.value?.id).toBe('a')
    await q.load(true)
    expect(calls.joinQueue.mock.calls.map(args => args[1])).toEqual([0,0,1,1])
    expect(q.rows.value.map(r => r.id)).toEqual(['a','c'])
    expect(q.more.value).toBe(false)
    await q.load(true)
    expect(calls.joinQueue).toHaveBeenCalledTimes(4)
  })

  it('never substitutes the first row when the requested application has gone', async () => {
    calls.officeWork.mockResolvedValueOnce(membership)
    const { q } = setup([free], free, 'no-longer-pending')
    await nextTick()
    q.decide(true)
    expect(q.target.value).toBe('no-longer-pending')
    expect(q.selected.value).toBeUndefined()
    expect(q.confirm.value).toBeUndefined()
  })

  it('ignores a delayed response after changing queues and rechecks a new community', async () => {
    let done!: (value:unknown)=>void
    calls.joinQueue.mockReturnValueOnce(new Promise(r => { done = r })).mockResolvedValue(empty)
    calls.officeWork.mockResolvedValueOnce(membership)
    const { q, props } = setup([join,free])
    await q.choose(free)
    done({ items:[request], hasMore:false, total:1 })
    await nextTick()
    expect(q.selected.value?.id).toBe('b')
    expect(q.defaultTitle.value).toBe('会员')
    props.group = 'west'
    await nextTick()
    expect(q.rows.value).toHaveLength(0)
    expect(calls.joinQueue).toHaveBeenLastCalledWith('west',0,12,undefined)
  })

  it('blocks paid confirmation until proof has been viewed, resets on reselection and drops late evidence', async () => {
    calls.officeWork.mockResolvedValueOnce({...membership, items:[item,{ ...item, id:'c' }], total:2}).mockResolvedValueOnce(empty)
    let done!: (value:unknown)=>void
    calls.officeProof.mockReturnValueOnce(new Promise(r => { done = r })).mockResolvedValueOnce({image:'new'})
    const { q, emit } = setup([paid])
    await nextTick()
    expect(q.selected.value?.amount).toBe('1,200.00')
    q.decide(true)
    expect(q.confirm.value).toBeUndefined()
    const first = q.viewProof()
    q.select(q.rows.value[1])
    await q.viewProof()
    done({image:'old'})
    await first
    expect(q.proof.value).toBe('new')
    expect(q.canApprove.value).toBe(false)
    q.proof.value = ''
    q.proofRead.value = true
    q.decide(true)
    await q.submit(q.confirm.value!)
    expect(calls.officeAct).toHaveBeenCalledWith('south',{ target:'c', action:'paid' })
    expect(emit).toHaveBeenCalledWith('changed')
    expect(q.selected.value).toBeUndefined()
    expect(q.proofRead.value).toBe(false)
  })

  it.each([[paid,'rejectPaid'], [free,'rejectFree']])('rejects %s only with a valid reason and clears drafts only on success', async (kind, action) => {
    calls.officeWork.mockResolvedValueOnce(membership).mockResolvedValueOnce(empty)
    calls.officeAct.mockRejectedValueOnce(new OfficeError(400, '请修改原因')).mockResolvedValueOnce({ok:true})
    const { q } = setup([kind])
    const clear = vi.fn()
    await nextTick()
    q.decide(false)
    await q.submit(q.confirm.value!, '  ', clear)
    await q.submit(q.confirm.value!, '错'.repeat(501), clear)
    expect(calls.officeAct).not.toHaveBeenCalled()
    await q.submit(q.confirm.value!, '缺少信息', clear)
    expect(clear).not.toHaveBeenCalled()
    expect(q.problem.value).toBe('请修改原因')
    q.decide(false)
    await q.submit(q.confirm.value!, ' 请补充证明 ', clear)
    expect(calls.officeAct).toHaveBeenLastCalledWith('south', {target:'b',action,reason:'请补充证明'})
    expect(clear).toHaveBeenCalledOnce()
    expect(q.notice.value).toContain('原因已记录')
  })

  it('blocks approval at capacity, handles a last-seat race and allows ordinary join decisions just once', async () => {
    calls.officeWork.mockResolvedValueOnce({...membership,seatFull:true}).mockResolvedValueOnce(membership)
    calls.officeAct.mockRejectedValueOnce(new OfficeError(409,'已满','PLAN_FULL'))
    calls.joinQueue.mockResolvedValueOnce({ items:[request], hasMore:false, total:1 }).mockResolvedValueOnce(empty)
    const { q } = setup([free,join], free)
    await nextTick()
    q.decide(true)
    expect(q.confirm.value).toBeUndefined()
    await q.load()
    q.decide(true)
    await q.submit(q.confirm.value!)
    expect(q.full.value).toBe(true)
    expect(q.canApprove.value).toBe(false)
    expect(q.selected.value?.id).toBe('b')
    await q.choose(join)
    expect(q.canApprove.value).toBe(true)
    q.decide(true)
    const decision = q.confirm.value!
    await Promise.all([q.submit(decision), q.submit(decision)])
    expect(calls.decideJoin).toHaveBeenCalledExactlyOnceWith('south','a',true)
    expect(q.notice.value).toContain('普通成员')
  })

  it('does not use an extra seat for a legacy registered applicant and still requires their own proof', async () => {
    calls.officeWork.mockResolvedValueOnce({ ...membership,seatFull:true,total:2,
      items:[{ ...item,alreadyRegistered:true },{ ...item,id:'c' }] }).mockResolvedValueOnce(empty)
    const { q } = setup([paid])
    await nextTick()
    expect(q.full.value).toBe(false)
    expect(q.canApprove.value).toBe(false)
    q.decide(false)
    expect(q.confirm.value).toBeUndefined()
    q.select(q.rows.value[1])
    expect(q.full.value).toBe(true)
    q.select(q.rows.value[0])
    q.proofRead.value = true
    q.decide(true)
    await q.submit(q.confirm.value!)
    expect(calls.officeAct).toHaveBeenCalledWith('south',{target:'b',action:'paid'})
    expect(q.notice.value).toContain('保留原在册资格和职务')
  })

  it('requires refresh on uncertain submission and drops sensitive data on denial', async () => {
    calls.officeWork.mockResolvedValue(membership)
    calls.officeAct.mockRejectedValueOnce(new Error('timeout'))
    calls.officeProof.mockRejectedValueOnce(new OfficeError(403,'无权限'))
    const { q, emit } = setup([free,paid])
    await nextTick()
    q.decide(true)
    await q.submit(q.confirm.value!)
    expect(q.error.value).toContain('刷新')
    expect(q.rows.value).toHaveLength(0)
    await q.choose(paid)
    await q.viewProof()
    expect(emit).toHaveBeenCalledWith('denied',403)
    expect(q.selected.value).toBeUndefined()
    expect(q.rows.value).toHaveLength(0)
    expect(q.proof.value).toBe('')
  })
})
