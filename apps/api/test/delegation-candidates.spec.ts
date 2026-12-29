import 'reflect-metadata'
import { ValidationPipe } from '@nestjs/common'
import { drizzle } from 'drizzle-orm/mysql-proxy'
import { describe, expect, it, vi } from 'vitest'
import type { OfficeAccount } from '../src/communities/account.js'
import { DelegationController } from '../src/communities/delegation-controller.js'
import { DelegateCandidatesQuery, DelegateListQuery } from '../src/communities/delegation-dto.js'
import { DelegationService } from '../src/communities/delegation.js'
import { HandoverService } from '../src/communities/handover.js'
import type { FlowDatabase } from '../src/flow/common.js'

const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })
const parse = (input: object) => pipe.transform(input, { type: 'query', metatype: DelegateCandidatesQuery })

// Compile the real Drizzle read statements without opening any database connection.
function fixture(chairOf: string | null, candidates: string[][] = []) {
  const reads: { sql: string; params: unknown[] }[] = []
  const tx = drizzle(async (query, params) => {
    const sql = query.replaceAll('`', '').replace(/\s+/g, ' ')
    reads.push({ sql, params })
    if (sql.includes(' from plan_terms ')) return { rows: [] }
    if (sql.includes(' from community_offices ')) return { rows: chairOf ? [['owner', chairOf]] : [] }
    if (sql.includes(' from community_chairs ')) return {
      rows: sql.startsWith('select count(') ? [[2]] : [['林月', 'N1', 'owner'], ['乔木', 'N2', 'chair']],
    }
    if (sql.includes(' from office_handovers ')) return { rows: [['N2']] }
    if (sql.includes(' from community_members ')) return { rows: sql.startsWith('select count(')?[[candidates.length]]:candidates }
    if (sql.includes(' from office_delegates ')) return {rows:sql.startsWith('select count(')?[['7','5']]:[]}
    throw new Error('Unexpected query: ' + sql)
  })
  const db = { db: { transaction: (run: (t: typeof tx) => unknown) => run(tx) } } as unknown as FlowDatabase
  const actor = vi.fn().mockResolvedValue('chair')
  const service = new DelegationService(db, { actor } as unknown as OfficeAccount)
  const handover = new HandoverService(db, { actor } as unknown as OfficeAccount)
  return { reads, actor, handover, controller: new DelegationController(service) }
}

describe('chair list and outstanding handover', () => {
  it('selects only the owner’s unexpired personal invitation in this community', async () => {
    const f = fixture('a')
    f.actor.mockResolvedValueOnce('owner')
    const page = await f.handover.chairs('a', { offset: 0, limit: 1 }, 'session')
    expect(page).toMatchObject({ total: 2, pendingNumber: 'N2', hasMore: true, items: [{ owner: true, self: true }] })
    const invitation = f.reads.find(read => read.sql.includes(' from office_handovers '))!
    expect(invitation.sql).toMatch(/community_id = \?.*previous_id = \?.*state = \?.*evidence is null.*expires_at > \?/)
    expect(invitation.params.slice(0, 3)).toEqual(['a', 'owner', 'invited'])
  })

  it('does not query or expose pending invitations to another chair', async () => {
    const f = fixture('a')
    const page = await f.handover.chairs('a', { offset: 0, limit: 10 }, 'session')
    expect(page.items.map(item => item.self)).toEqual([false, true])
    expect(page.pendingNumber).toBeUndefined()
    expect(f.reads.some(read => read.sql.includes(' from office_handovers '))).toBe(false)
  })
})

describe('administrator candidate lookup', () => {
  it('accepts a bounded optional search and validates pagination before querying', async () => {
    expect(await parse({})).toEqual({ offset: 0, limit: 20 })
    expect(await parse({ search: '小雨', limit: '2', offset: '4' })).toEqual({ offset: 4, limit: 2, search: '小雨' })
    for (const invalid of [{ search: ['小雨'] }, { search: '赵'.repeat(101) }, { limit: '101' },
      { offset: -1 }, { limit: 0 }, { role: 'chair' }]) {
      await expect(parse(invalid)).rejects.toMatchObject({ status: 400 })
    }
  })

  it('denies an invalid session before accessing the community', async () => {
    const f = fixture('a')
    f.actor.mockRejectedValueOnce(new Error('session expired'))
    await expect(f.controller.candidates('a', new DelegateCandidatesQuery())).rejects.toThrow('session expired')
    expect(f.reads).toHaveLength(0)
  })

  it.each([null, 'b'])('requires a chair grant in this community, got %s', async chairOf => {
    const f = fixture(chairOf)
    await expect(f.controller.candidates('a', new DelegateCandidatesQuery(), 'session'))
      .rejects.toMatchObject({ status: 403, response: { code: 'OFFICE_FORBIDDEN' } })
    expect(f.actor).toHaveBeenCalledWith('session')
    expect(f.reads.at(-1)?.params).toEqual(['a', 'chair'])
    expect(f.reads.some(q => q.sql.includes(' from community_members '))).toBe(false)
  })

  it('scopes chairs and delegates to the same group and filters before paging even for identical display names', async () => {
    const f = fixture('a', [['小雨', 'U1', 'A1'], ['小雨', 'U2', 'A2'], ['小雨', 'U3', 'A3']])
    const result = await f.controller.candidates('a', { search: ' 小雨_% ', offset: 2, limit: 2 }, 'session')
    expect(result).toEqual({ items: [
      { name: '小雨', number: 'U1', communityNumber: 'A1' }, { name: '小雨', number: 'U2', communityNumber: 'A2' },
    ], hasMore: true, total:3 })
    expect(f.reads.at(-2)!.params).toEqual(f.reads.at(-1)!.params.slice(0,-2))
    const { sql, params } = f.reads.at(-1)!
    expect(sql.split(' from ')[0]).toBe('select members.display_name, members.member_number, community_members.user_number')
    expect(sql).toContain('community_members.community_id = ?')
    for (const role of ['community_chairs', 'office_delegates']) {
      expect(sql).toContain(role + '.community_id = community_members.community_id')
      expect(sql).toContain(role + '.member_id = members.id')
      expect(sql).toContain(role + '.member_id is null')
    }
    expect(sql).toMatch(/is_registered = \? or community_members.join_confirmed_at is not null/)
    expect(sql).toMatch(/members.kind = \?.*avatar_set_by_user = \?.*name_set_by_user = \?/)
    expect(sql).toMatch(/length\(members.bound_phone\) > 0.*length\(members.avatar_url\) > 0.*members.display_name regexp/)
    expect(sql).toMatch(/locate\(\?, members.display_name\).*locate\(\?, community_members.user_number\).*locate\(\?, members.member_number\)/)
    expect(sql).toMatch(/order by community_members.sequence_no limit \? offset \?$/)
    expect(params[0]).toBe('a')
    expect(params.slice(-5)).toEqual(['小雨_%', '小雨_%', '小雨_%', 3, 2])
  })

  it('allows browsing without a keyword, including a last page with no candidates', async () => {
    const f = fixture('a')
    await expect(f.controller.candidates('a', { limit: 20, offset: 0, search: '  ' }, 'session'))
      .resolves.toEqual({ items: [], hasMore: false, total:0 })
    expect(f.reads.at(-1)?.sql).not.toContain('locate(')
  })
})

describe('administrator directory',()=>{
  it('restricts filtering to assignable delegate roles, excluding chairs',async()=>{
    const query=(input:object)=>pipe.transform(input,{type:'query',metatype:DelegateListQuery})
    await expect(query({role:'assistant',offset:'6',limit:'6'})).resolves.toMatchObject({role:'assistant',offset:6,limit:6})
    for(const input of [{role:'chair'},{role:['operator']},{search:'王'.repeat(101)},{owner:true}]){
      await expect(query(input)).rejects.toMatchObject({status:400})
    }
  })
  it('limits both counts and results to matching administrators before paging',async()=>{
    const f=fixture('a')
    const result=await f.controller.list('a',{role:'operator',search:' 王_% ',offset:6,limit:6},'session')
    expect(result).toMatchObject({total:7,operators:5,items:[],hasMore:false})
    const [stats,list]=f.reads.slice(-2)
    for(const statement of [stats!,list!]){
      expect(statement.sql).toMatch(/office_delegates.community_id = \?.*locate\(\?, members.display_name\).*locate\(\?, members.member_number\)/)
      expect(statement.params.slice(0,3)).toEqual(['a','王_%','王_%'])
    }
    expect(stats!.params).toHaveLength(3)
    expect(list!.params.slice(3)).toEqual(['operator',7,6])
  })
  it('reveals no list or counts to a chair from a different community',async()=>{
    const f=fixture('b')
    await expect(f.controller.list('a',new DelegateListQuery(),'session')).rejects.toMatchObject({status:403})
    expect(f.reads.some(q=>q.sql.includes(' from office_delegates '))).toBe(false)
  })
})
