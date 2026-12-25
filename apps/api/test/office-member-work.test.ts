import 'reflect-metadata'
import { ValidationPipe } from '@nestjs/common'
import type { SQL } from 'drizzle-orm'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import { expect, it, vi } from 'vitest'
import type { FlowDatabase } from '../src/flow/common.js'
import type { OfficeAccount } from '../src/communities/account.js'
import { AdmissionService } from '../src/communities/admission.js'
import { JoinQueueQuery } from '../src/communities/admission-dto.js'
import { TitlesService } from '../src/communities/titles.js'
import { Appointment, TitleMembersQuery } from '../src/communities/titles-dto.js'
import { WorkService } from '../src/communities/work.js'
import { WorkInput } from '../src/communities/work-dto.js'

const group = 'office-a', actor = 'operator'
const target = '89f9e7b8-585b-4b25-9999-a22b2813eed7'
const other = '94b62cc2-0e8c-4e71-99d1-0763d4d2365c'
const page = { limit: 1, offset: 0 }
const office = [{ communityId: group }]
const grant = (...permissions: string[]) => [[], office, [], [{ permissions }]]
const stale = { status: 409, response: { code: 'TITLE_CHANGED' } }

// Script the reads in order and inspect the actual Drizzle predicates. No database or sessions are opened.
function fixture(results: unknown[][]) {
  const dialect = new MySqlDialect()
  const conditions: ReturnType<MySqlDialect['sqlToQuery']>[] = []
  const query: Record<string, unknown> = {}
  for (const method of ['from', 'innerJoin', 'leftJoin', 'for', 'orderBy', 'limit', 'offset']) query[method] = () => query
  query.where = (condition: SQL) => { conditions.push(dialect.sqlToQuery(condition)); return query }
  query.then = (resolve: (rows: unknown[]) => unknown) => {
    const rows = results.shift()
    if (!rows) throw new Error('unexpected query')
    return Promise.resolve(rows).then(resolve)
  }
  const insert = vi.fn(() => ({ onDuplicateKeyUpdate: vi.fn() }))
  const tx = { select: () => query, insert: () => ({ values: insert }) }
  const database = { db: { transaction: (fn: (arg: typeof tx) => unknown) => fn(tx) } } as unknown as FlowDatabase
  const account = { actor: async () => actor } as unknown as OfficeAccount
  const work = new WorkService(database, account, {} as never, {} as never, {} as never, {} as never)
  const admission = new AdmissionService(database, account, {} as never)
  const titles = new TitlesService(database, account)
  return { conditions, insert, work, admission, titles }
}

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
  const many = { ids: [], targets: Array(101).fill({ memberId: target, revision: '' }), version: 1 }
  await expect(pipe.transform(many, { type: 'body', metatype: Appointment })).rejects.toMatchObject({ status: 400 })
})

it('uses the same community and literal search before pagination and applies qualification only to rows', async () => {
  const row = { id: target, name: '陈晓', number: 'A%_10', registered: true }
  const f = fixture([...grant('members.list'), [{ total: 5, registered: 3 }], [row, { ...row, id: other }],
    [{ memberId: target, group, ids: ['a','b'], short: '南湾', full: '商会' }],
    [{ id: 'b', group, name: '理事' }, { id: 'a', group, name: '秘书长' }]])
  const result = await f.work.page(group, { ...page, section: 'members.list', search: '  %_ ', qualification: 'registered' })
  expect(result).toMatchObject({ total: 5, registered: 3, hasMore: true, items: [
    { id: target, titles: ['南湾·秘书长','南湾·理事'], cells: ['A%_10','陈晓','正式在册','南湾·秘书长、南湾·理事'] },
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
  const register = fixture([...grant('members.register'), [item]])
  const action = await register.work.page(group, { ...page, section: 'members.register', target })
  expect(action.items[0]?.titles).toBeUndefined()
  expect(register.conditions[4]!.params.slice(-2)).toEqual([target, false])
  const exported = fixture([...grant('members.list', 'members.export'), [item]])
  const table = await exported.work.page(group, { ...page, section: 'members.list', download: true })
  expect(table.items[0]?.titles).toBeUndefined()
  expect(table.total).toBeUndefined()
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
