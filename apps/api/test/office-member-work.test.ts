import 'reflect-metadata'
import { ValidationPipe } from '@nestjs/common'
import type { SQL } from 'drizzle-orm'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import { expect, it, vi } from 'vitest'
import type { FlowDatabase } from '../src/flow/common.js'
import { CircleService } from '../src/circle/service.js'
import { OfficeAccount } from '../src/communities/account.js'
import { AdmissionService } from '../src/communities/admission.js'
import { JoinQueueQuery } from '../src/communities/admission-dto.js'
import { TitlesService } from '../src/communities/titles.js'
import { Appointment, TitleMembersQuery } from '../src/communities/titles-dto.js'
import { WorkService } from '../src/communities/work.js'
import { identityLines } from '../src/communities/title-display.js'
import { currentCommunityMember } from '../src/flow/community-scope.js'
import { WorkInput } from '../src/communities/work-dto.js'
import { setOfficeFees } from '../src/flow/office-membership.js'

const group = 'office-a', actor = 'operator'
const target = '89f9e7b8-585b-4b25-9999-a22b2813eed7'
const other = '94b62cc2-0e8c-4e71-99d1-0763d4d2365c'
const page = { limit: 1, offset: 0 }
const office = [{ communityId: group }]
const grant = (...permissions: string[]) => [[], office, [], [{ permissions }]]
const stale = { status: 409, response: { code: 'TITLE_CHANGED' } }
const desktop = 'Bearer desk.' + '5'.repeat(64)

// Script the reads in order and inspect the actual Drizzle predicates. No database or sessions are opened.
function fixture(results: unknown[][]) {
  const dialect = new MySqlDialect()
  const conditions: ReturnType<MySqlDialect['sqlToQuery']>[] = []
  const joins: string[] = []
  const query: Record<string, unknown> = {}
  for (const method of ['from', 'innerJoin', 'for', 'orderBy', 'limit', 'offset']) query[method] = () => query
  query.leftJoin = (_table:unknown, on:SQL) => { joins.push(dialect.sqlToQuery(on).sql); return query }
  query.where = (condition: SQL) => { conditions.push(dialect.sqlToQuery(condition)); return query }
  query.then = (resolve: (rows: unknown[]) => unknown) => {
    const rows = results.shift()
    if (!rows) throw new Error('unexpected query')
    return Promise.resolve(rows).then(resolve)
  }
  const insert = vi.fn(() => ({ onDuplicateKeyUpdate: vi.fn() }))
  const select = vi.fn<(fields?:Record<string,SQL>)=>typeof query>(() => query)
  const tx = { select, insert: () => ({ values: insert }) }
  const database = { db: { ...tx, transaction: (fn: (arg: typeof tx) => unknown) => fn(tx) } } as unknown as FlowDatabase
  const account = new OfficeAccount(database, {} as never, {} as never, {} as never)
  vi.spyOn(account,'actor').mockResolvedValue(actor)
  const membership={approve:vi.fn(),proof:vi.fn(),reject:vi.fn()}
  const work = new WorkService(database, account, membership as never, {} as never, {} as never, {} as never)
  const admission = new AdmissionService(database, account, {} as never)
  const titles = new TitlesService(database, account)
  return { conditions, joins, select, insert, account, work, admission, titles, membership, tx, database }
}

it('attributes platform and community post moderation to the acting account, not the post author',async()=>{
  const f=fixture([[{id:target}],[]])
  const circle=new CircleService(f.database,{} as never)
  await circle.history(f.tx as never,target,page)
  expect(f.joins).toEqual([expect.stringContaining('admin_id'),expect.stringContaining('office_member_id')])
  const name=f.select.mock.calls.at(-1)?.[0]?.actorName
  expect(new MySqlDialect().sqlToQuery(name!).sql).toMatch(/coalesce.*admin_accounts.*display_name.*members.*display_name/i)
  expect(f.conditions.at(-1)?.params).toEqual([target])
})

it.each(['activity.list','activity.moderate','activity.roster'] as const)('scopes a direct %s lookup before pagination',async section=>{
  const f=fixture([...grant(section),[]])
  const result=await f.work.page(group,{...page,section,activity:target})
  expect(f.conditions.at(-1)?.params).toEqual([group,'draft',target])
  expect(result.items).toEqual([])
  expect(result.columns.includes('地点')).toBe(section==='activity.list')
  await expect(fixture(grant('activity.stats')).work.page(group,{...page,section,activity:target})).rejects.toMatchObject({status:403})
})

it('requires a proof read by this reviewer for this exact application before confirming any paid admission',async()=>{
  const rows=()=>[office,[],...grant('fees.review'),[{applicant:other}]]
  const unseen=fixture([...rows(),[]])
  await expect(unseen.work.act(group,{target,action:'paid'})).rejects.toMatchObject({status:409,response:{code:'PAYMENT_PROOF_REQUIRED'}})
  expect(unseen.conditions.at(-1)?.params).toEqual([group,actor,'proof.view',target])
  expect(unseen.membership.approve).not.toHaveBeenCalled()
  const missing=fixture([...rows(),[{id:'viewed'}]])
  missing.membership.proof.mockRejectedValueOnce(new Error('proof unavailable'))
  await expect(missing.work.act(group,{target,action:'paid'})).rejects.toThrow('proof unavailable')
  expect(missing.membership.approve).not.toHaveBeenCalled()
  const ok=fixture([...rows(),[{id:'viewed'}]])
  await ok.work.act(group,{target,action:'paid'})
  expect(ok.membership.approve).toHaveBeenCalledExactlyOnceWith(expect.anything(),group,target,{memberId:actor})
  const self=fixture([office,[],...grant('fees.review'),[{applicant:actor}]])
  await expect(self.work.act(group,{target,action:'paid'})).rejects.toMatchObject({status:403})
  expect(self.membership.proof).not.toHaveBeenCalled()
})

it('does not expose stale attendance after a cancelled signup or cancelled event',async()=>{
  for(const cancelled of ['event','signup','neither']){
    const f=fixture([...grant('activity.roster','activity.export'),[{title:'读书会',state:cancelled==='event'?'cancelled':'published'}],
      [{id:other,name:'小王',number:'B3',attended:true,attendedAt:new Date('2026-12-27T20:30:00Z'),registered:new Date('2026-12-26T20:30:00Z'),status:cancelled==='signup'?'cancelled':'active'}]])
    const result=await f.work.page(group,{...page,section:'registrations',activity:target,status:'all',download:true})
    expect(result.items[0]?.cells.at(-1)).toBe(cancelled==='neither'?'2026-12-28 04:30:00':'')
    expect(result.columns).not.toContain('主要身份')
    expect(result.columns).not.toContain('报名电话')
  }
})

it.each([['paid','paid','active.png'],['free','paid',null],['paid','free',null]] as const)('only retains a known receiving code when staying paid, %s to %s',async(previous,mode,expected)=>{
    const version=new Date('2026-12-29T01:01:02.000Z')
    const read={from:()=>read,where:()=>read,for:()=>[{updatedAt:version,mode:previous,paymentQrFile:'active.png'}]}
    const set=vi.fn(()=>({where:vi.fn()}))
    const tx={select:()=>read,update:()=>({set})} as unknown as Parameters<typeof setOfficeFees>[0]
    await setOfficeFees(tx,group,actor,{version:version.toISOString(),mode,amountCents:mode==='paid'?60000:0,instructions:''})
    expect(set).toHaveBeenCalledWith(expect.objectContaining({paymentQrFile:expected}))
  })

it('validates literal search, qualification, scoped detail ids and the batch size', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })
  const input = { type: 'body' as const, metatype: WorkInput }
  const valid = { section: 'members.list', search: '许%_', qualification: 'ordinary', target }
  await expect(pipe.transform(valid, input)).resolves.toMatchObject(valid)
  for (const value of [{ target: 'id' }, { search: '字'.repeat(61) }, { qualification: 'chair' }]) {
    await expect(pipe.transform({ ...valid, ...value }, input)).rejects.toMatchObject({ status: 400 })
  }
  await expect(pipe.transform({ target: 'bad' }, { type: 'query', metatype: JoinQueueQuery })).rejects.toMatchObject({ status: 400 })
  await expect(pipe.transform({ memberId: 'bad' }, { type: 'query', metatype: TitleMembersQuery })).rejects.toMatchObject({ status: 400 })
  await expect(pipe.transform({ search:'字'.repeat(61) }, { type:'query',metatype:TitleMembersQuery })).rejects.toMatchObject({ status:400 })
  await expect(pipe.transform({ order:'newest' }, { type:'query',metatype:JoinQueueQuery })).resolves.toMatchObject({order:'newest'})
  await expect(pipe.transform({ order:'desc' }, { type:'query',metatype:JoinQueueQuery })).rejects.toMatchObject({status:400})
  const many = { ids: [], targets: Array(101).fill({ memberId: target, revision: '' }), version: 1 }
  await expect(pipe.transform(many, { type: 'body', metatype: Appointment })).rejects.toMatchObject({ status: 400 })
})

it('保留期内授权后台可读本社群历史名单和职务，普通成员入口仍受停服限制', async () => {
  const row = { id: target, name: '陈晓', number: 'A01', registered: true }
  const f = fixture([...grant('members.list'), [{ total: 1, registered: 1 }], [row], []])
  await f.work.page(group, { ...page, section: 'members.list' })
  for (const where of f.conditions.slice(4, 7)) {
    expect(where.params).toContain(group)
    expect(where.sql).not.toContain('plan_suspended')
    expect(where.sql).toContain('is_registered')
  }
  expect(f.conditions[4]?.sql).toContain('join_confirmed_at')
  expect(f.conditions[6]?.sql).toContain('scope')
  const stats = fixture([...grant('members.stats'), [{ total: 1, registered: 1 }]])
  await stats.work.page(group, { ...page, section: 'members.stats' })
  expect(stats.conditions[4]?.sql).toEqual(f.conditions[4]?.sql)
  await expect(fixture(grant('members.stats')).work.page(group, { ...page, section: 'members.list' }))
    .rejects.toMatchObject({ status: 403 })
  const publicView = fixture([[]])
  await identityLines(publicView.tx as unknown as Parameters<typeof identityLines>[0], actor, [target], [group])
  expect(publicView.conditions[0]?.sql).toContain('plan_suspended')
  expect(new MySqlDialect().sqlToQuery(currentCommunityMember!).sql).toContain('plan_suspended')
})

it('uses the same community and literal search before pagination and applies qualification only to rows', async () => {
  const row = { id: target, name: '陈晓', number: 'A%_10', registered: true }
  const f = fixture([...grant('members.list'), [{ total: 5, registered: 3 }], [row, { ...row, id: other }],
    [{ memberId: target, group, ids: ['a','b'], short: '南湾', full: '商会' }],
    [{ id: 'b', group, name: '理事' }, { id: 'a', group, name: '秘书长' }]])
  const result = await f.work.page(group, { ...page, section: 'members.list', search: '  %_ ', qualification: 'registered' })
  expect(result).toMatchObject({ total: 5, registered: 3, hasMore: true, items: [
    { id: target, titleNames:['秘书长','理事'], titles: ['南湾·秘书长','南湾·理事'], cells: ['A%_10','陈晓','正式在册','南湾·秘书长、南湾·理事'] },
  ] })
  const count = f.conditions[4]!, rows = f.conditions[5]!
  expect(count.sql).toContain('LOCATE(')
  expect(count.params).toContain(group)
  expect(count.params.slice(-2)).toEqual(['%_', '%_'])
  expect(rows.params.slice(0,-1)).toEqual(count.params)
  expect(rows.params.at(-1)).toBe(true)
  expect(result.columns).not.toContain('绑定电话')
  expect(result.columns).not.toContain('用户编号')
})

it('keeps member targeting within the granted section without leaking titles into exports or actions', async () => {
  const item = { id: target, name: '陈晓', number: 'A10', registered: false }
  const f = fixture([...grant('members.list'), [item], []])
  const one = await f.work.page(group, { ...page, section: 'members.list', target })
  expect(one.items[0]?.titles).toEqual([])
  expect(one.total).toBeUndefined()
  expect(f.conditions[4]!.params.at(-1)).toBe(target)
  const restricted = fixture(grant('members.list'))
  await expect(restricted.work.page(group, { ...page, section: 'members.profile', target })).rejects.toMatchObject({ status: 403 })
  const register = fixture([...grant('members.register'), [item], []])
  const action = await register.work.page(group, { ...page, section: 'members.register', target })
  expect(action.items[0]?.titles).toBeUndefined()
  expect(action.items[0]?.titleNames).toBeUndefined()
  expect(action.items[0]?.pending).toBe(false)
  expect(register.conditions[4]!.params.slice(-2)).toEqual([target, false])
  const exported = fixture([...grant('members.list', 'members.export'), [item]])
  const table = await exported.work.page(group, { ...page, section: 'members.list', download: true })
  expect(table.items[0]?.titles).toBeUndefined()
  expect(table.items[0]?.titleNames).toBeUndefined()
  expect(table.total).toBeUndefined()
})

it('identifies the authenticated desktop member even with no visible groups, keeping the mobile response unchanged',async()=>{
  const f=fixture([[],[]])
  await expect(f.account.list(page,desktop)).resolves.toEqual({actorId:actor,items:[],hasMore:false})
  await expect(f.account.list(page)).resolves.toEqual({items:[],hasMore:false})
})

it.each(['members.profile','members.register','members.remove','members.revoke'] as const)(
  'limits %s totals to the same permitted population as its list',async section=>{
    const f=fixture([...grant(section),[{total:2,registered:section==='members.revoke'?2:0}],[]])
    const result=await f.work.page(group,{...page,section,search:' %_ '})
    expect(result.total).toBe(2)
    const scope=f.conditions[4]!
    expect(scope.params).toContain(group)
    expect(scope.params.slice(-3)).toContain('%_')
    if (section!=='members.profile') expect(scope.params.at(-1)).toBe(section==='members.revoke')
    expect(f.conditions[5]?.params).toEqual(scope.params)
  })

it('links only to an authorized current in-community application on a single-member request',async()=>{
  const item={id:target,registered:false}
  const paid={id:other,mode:'paid'}
  const lookup={...page,section:'members.list' as const,target}
  const limited=fixture([...grant('members.list','members.remove','members.free'),[item],[],[paid]])
  const blocked=(await limited.work.page(group,lookup)).items[0]!
  expect(blocked.pending).toBe(true)
  expect(blocked.pendingSection).toBeUndefined()
  expect(blocked.pendingId).toBeUndefined()
  expect(limited.conditions.at(-1)?.params).toEqual([group,target,true,'pending_review'])
  const wrongType=fixture([...grant('members.list','members.free'),[item],[],[paid]])
  expect((await wrongType.work.page(group,lookup)).items[0]?.pending).toBeUndefined()
  const reviewer=fixture([...grant('members.list','fees.review'),[item],[],[paid]])
  expect((await reviewer.work.page(group,lookup)).items[0]).toMatchObject({pending:true,pendingId:other,pendingSection:'fees.review'})
  const otherCommunity=fixture([...grant('members.list','fees.review'),[]])
  expect((await otherCommunity.work.page(group,lookup)).items).toEqual([])
})

it('exposes only the admission preview, distinguishing capacity, missing subscription, and automatic title disabled',async()=>{
  const term={id:'term',start:'2000-01-01',end:'2099-12-31',months:1,base:10,extra:1}
  const input={...page,section:'members.free' as const,target}
  const request={id:target,amount:0}
  for(const used of [10,11,12]){
    const f=fixture([[{id:term.id}],[{used}],[term],[],office,[],[{permissions:[input.section]}],[request],[{automatic:true,name:'理事'}]])
    const result=await f.work.page(group,input)
    expect(result).toMatchObject({seatFull:used>=11,defaultTitle:'理事'})
    expect(result).not.toHaveProperty('current')
    expect(result).not.toHaveProperty('used')
  }
  const legacy=fixture([...grant(input.section),[request],[{automatic:false,name:'理事'}]])
  const result=await legacy.work.page(group,input)
  expect(result.seatFull).toBeUndefined()
  expect(result.defaultTitle).toBe('')
  const existing=fixture([...grant(input.section),[{...request,registered:true}],[{automatic:true,name:'会员'}]])
  expect((await existing.work.page(group,input)).items[0]?.alreadyRegistered).toBe(true)
})

it('shows only the catalog revision to assignment clients and reserves settings for desktop chairs',async()=>{
  const rule={version:6,shortName:'南湾',automatic:true,defaultId:other,scope:'private',circle:false}
  const row={id:target,name:'秘书长',sort:60,active:true}
  const chair=[{appointedAt:new Date(0)}]
  const result=[[rule],[{total:1}],[row]]
  const delegate=fixture([...grant('members.title'),...result])
  const mobileChair=fixture([[],office,chair,...result])
  const expected={items:[row],hasMore:false,total:1,settings:{version:6}}
  await expect(delegate.titles.catalog(group,page,desktop)).resolves.toStrictEqual(expected)
  await expect(mobileChair.titles.catalog(group,page)).resolves.toStrictEqual(expected)
  expect(mobileChair.conditions.at(-1)?.params).toEqual([group,true])
  const manager=fixture([[],office,chair,...result,[{id:other,name:'会员'}]])
  await expect(manager.titles.catalog(group,page,desktop)).resolves.toMatchObject({settings:rule,defaultName:'会员'})
})

it('scopes title counts, literal search, and usage flags to the authorized community and role',async()=>{
  const rule={version:3}
  const assignment=fixture([...grant('members.title'),[rule],[{total:4}],[]])
  expect(await assignment.titles.roster(group,{...page,search:' %_ '})).toMatchObject({total:4,items:[]})
  expect(assignment.conditions[5]?.params).toEqual([group,true,'%_','%_'])
  expect(assignment.conditions[6]?.params).toEqual(assignment.conditions[5]?.params)
  const delegate=fixture([...grant('members.title'),[rule],[{total:4}],[]])
  expect((await delegate.titles.catalog(group,page,desktop)).total).toBe(4)
  expect(delegate.conditions[5]?.params).toEqual([group,true])
  expect(delegate.select.mock.calls.at(-1)?.[0]).not.toHaveProperty('inUse')
  const chair=[{appointedAt:new Date(0)}]
  const directory=fixture([[],office,chair,[rule],[{total:5}],[]])
  expect((await directory.titles.catalog(group,page,desktop)).total).toBe(5)
  expect(directory.conditions[4]?.params).toEqual([group])
  const inUse=directory.select.mock.calls.at(-1)![0]!.inUse!
  expect(new MySqlDialect().sqlToQuery(inUse).params).toEqual([group])
  const denied=fixture([...grant('members.title'),[],[]])
  await expect(denied.titles.history(group,page,desktop)).rejects.toMatchObject({status:403})
  const history=fixture([[],office,chair,[],office,[rule],[{total:1}],
    [{id:'event',name:'张华',number:'U100',localNumber:'A20',action:'title.assign',details:{},time:new Date(0)}]])
  const result=await history.titles.history(group,page,desktop)
  expect(result).toMatchObject({total:1,items:[{name:'张华 U100',displayName:'张华',number:'A20',action:'调整身份'}]})
  expect(history.conditions.at(-1)?.params).toEqual([group,'title.enroll','title.revoke','title.assign'])
})

it.each([['members.free','free'],['fees.review','paid']] as const)('restricts counts and ids to active pending %s applications', async (section,mode) => {
  const f = fixture([...grant(section), [{ total: 8 }], []])
  expect((await f.work.page(group, { ...page,section })).total).toBe(8)
  const expected = [group,mode,true,'pending_review']
  expect(f.conditions[4]?.params).toEqual(expected)
  expect(f.conditions[5]?.params).toEqual(expected)
  const one = fixture([...grant(section), []])
  expect((await one.work.page(group, { ...page,section,target })).items).toEqual([])
  expect(one.conditions[4]?.params).toEqual([...expected,target])
  const denied = fixture(grant(mode === 'free' ? 'fees.review' : 'members.free'))
  await expect(denied.work.page(group, { ...page,section,target })).rejects.toMatchObject({ status: 403 })
})

it('flags own applications for review without disclosing the internal applicant id',async()=>{
  const request={id:target,applicant:actor,createdAt:new Date(0),amount:50}
  const join=fixture([...grant('members.join'),[request]])
  const item=(await join.admission.queue(group,{...page,target})).items[0]!
  expect(item.ownApplication).toBe(true)
  expect(item).not.toHaveProperty('applicant')
  const fee=fixture([...grant('fees.review'),[request],[]])
  const row=(await fee.work.page(group,{...page,section:'fees.review',target})).items[0]!
  expect(row.ownApplication).toBe(true)
  expect(row).not.toHaveProperty('applicant')
})

it('distinguishes pending join applications from registration and limits a title lookup to enrolled people', async () => {
  const join = fixture([...grant('members.join'), [{ total: 3 }], []])
  expect((await join.admission.queue(group,page)).total).toBe(3)
  expect(join.conditions[4]?.params).toEqual([group,'pending'])
  const detail = fixture([...grant('members.join'), []])
  expect((await detail.admission.queue(group,{ ...page,target })).items).toEqual([])
  expect(detail.conditions[4]?.params).toEqual([group,'pending',target])
  const denied = fixture(grant('members.free'))
  await expect(denied.admission.queue(group,page)).rejects.toMatchObject({ status: 403 })
  const titles = fixture([...grant('members.title'), [{ shortName: '南湾',version: 3 }], []])
  expect(await titles.titles.roster(group,{ ...page,memberId:target })).toMatchObject({ shortName:'南湾',items:[] })
  expect(titles.conditions[5]?.params).toEqual([group,true,target])
})

it('requires the office grant, complete enrollment and every current revision before any mobile batch write', async () => {
  const people = [{ memberId: target, revision: '' }, { memberId: other, revision: '' }]
  const input = { targets: people, version: 5, ids: [other,target] }
  const allowed = [office, [], ...grant('members.title'), [{ version: 5 }]]
  const denied = fixture([office, [], ...grant('members.list')])
  await expect(denied.titles.assign(group,input)).rejects.toMatchObject({ status: 403 })
  const directory = fixture([office, [], ...grant('members.title'), [{ version: 6 }]])
  await expect(directory.titles.assign(group,input)).rejects.toMatchObject(stale)
  const duplicate = fixture([...allowed])
  await expect(duplicate.titles.assign(group,{ ...input,targets:[people[0]!,people[0]!] })).rejects.toMatchObject(stale)
  const missing = fixture([...allowed, [people[0]]])
  await expect(missing.titles.assign(group,input)).rejects.toMatchObject(stale)
  const conflict = fixture([...allowed, people, [{ memberId: other, revision: 'changed' }]])
  await expect(conflict.titles.assign(group,input)).rejects.toMatchObject(stale)
  for (const f of [denied,directory,duplicate,missing,conflict]) expect(f.insert).not.toHaveBeenCalled()
  const success = fixture([...allowed,people,[],[{ id:target,name:'理事' },{ id:other,name:'秘书长' }]])
  await expect(success.titles.assign(group,input)).resolves.toEqual({ ok:true })
  expect(success.insert).toHaveBeenCalledTimes(4)
  for (const { memberId } of people) {
    expect(success.insert).toHaveBeenCalledWith(expect.objectContaining({ communityId:group,memberId,ids:[other,target] }))
    expect(success.insert).toHaveBeenCalledWith(expect.objectContaining({
      communityId:group, memberId:actor, action:'title.assign', details:expect.objectContaining({ targetId:memberId }),
    }))
  }
})
