import 'reflect-metadata'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import type { SQL } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { FlowDatabase } from '../src/flow/common.js'
import type { IdentityService } from '../src/flow/identity.js'
import { areFriends, friendshipState, SocialService } from '../src/social/service.js'

const caller = {
  id: 'recipient', boundPhone: 'test', avatarUrl: '/avatar', displayName: '测试',
  avatarSetByUser: true, nameSetByUser: true,
}

describe('friendship', () => {
  it('distinguishes request direction and gives both members the accepted relationship', () => {
    const request = { status: 'pending' as const, requesterMemberId: 'sender' }
    expect(friendshipState(request, 'sender')).toBe('outgoing')
    expect(friendshipState(request, 'recipient')).toBe('incoming')
    expect(friendshipState({ ...request, status: 'accepted' }, 'sender')).toBe('friends')
    expect(friendshipState({ ...request, status: 'accepted' }, 'recipient')).toBe('friends')
    expect(friendshipState({ ...request, status: 'declined' }, 'recipient')).toBe('none')
  })

  it('queries either direction by the same canonical pair and requires acceptance', async () => {
    const dialect = new MySqlDialect()
    const where = vi.fn<(condition: SQL) => { limit: () => Promise<unknown[]> }>(() => ({ limit: async () => [] }))
    const db = { select: () => ({ from: () => ({ where }) }) } as unknown as FlowDatabase['db']
    expect(await areFriends(db, 'sender', 'recipient')).toBe(false)
    expect(await areFriends(db, 'recipient', 'sender')).toBe(false)
    expect(where.mock.calls.map(([clause]) => dialect.sqlToQuery(clause).params)).toEqual([
      ['recipient', 'sender', 'accepted'], ['recipient', 'sender', 'accepted'],
    ])
  })

  it('locks the recipient-owned request before allowing a transition and keeps repeats idempotent', async () => {
    const dialect = new MySqlDialect()
    const writes = vi.fn(() => ({ where: async () => [] }))
    const lock = vi.fn<(kind: string) => Promise<Array<{ status: string; readAt: Date | null }>>>(async () => [])
    lock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ status: 'pending', readAt: null }])
      .mockResolvedValueOnce([{ status: 'accepted', readAt: new Date() }])
      .mockResolvedValueOnce([{ status: 'accepted', readAt: new Date() }])
    const query = { limit: () => ({ for: lock }) }
    const where = vi.fn<(condition: SQL) => typeof query>(() => query)
    const tx = {
      select: () => ({ from: () => ({ where }) }),
      update: () => ({ set: writes }),
    }
    const db = { transaction: async (work: (value: typeof tx) => unknown) => work(tx) }
    const service = new SocialService({ db } as unknown as FlowDatabase, { require: async () => caller } as unknown as IdentityService)
    await expect(service.respond('request', true)).rejects.toMatchObject({ status: 404 })
    await expect(service.respond('request', true)).resolves.toEqual({ ok: true })
    await expect(service.respond('request', true)).resolves.toEqual({ ok: true })
    await expect(service.respond('request', false)).rejects.toMatchObject({ status: 409 })
    expect(writes).toHaveBeenCalledExactlyOnceWith({ status: 'accepted', readAt: expect.any(Date) })
    expect(lock.mock.calls.flat()).toEqual(['update', 'update', 'update', 'update'])
    expect(where.mock.calls.map(([clause]) => dialect.sqlToQuery(clause).params)).toEqual(Array(4).fill(['request', caller.id]))
  })
})
