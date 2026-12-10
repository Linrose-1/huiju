import 'reflect-metadata'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ValidationPipe } from '@nestjs/common'
import type { AdminService, AdminTransaction } from '../src/admin/service.js'
import { platformLegalState, platformLegalReleases } from '../src/database/schema/platform.js'
import { adminLegal, LEGAL_VERSION, legalDocuments, legalHistory, publicLegal, publishLegal, requireLegalConsent, saveLegalDraft } from '../src/platform/legal.js'
import { AdminPlatformController } from '../src/platform/controller.js'
import type { PlatformService } from '../src/platform/service.js'
import { LegalDraftInput } from '../src/platform/dto.js'

const editor = { id: 'operator', displayName: '普通管理员' }
const publisher = { id: 'super-admin', displayName: '超级管理员' }
const input = { baseVersion: LEGAL_VERSION, draftVersion: null, termsBody: '第一版条款', privacyBody: '第一版隐私' }

function fixture() {
  const state: typeof platformLegalState.$inferSelect = { id: 'main', revision: 0, draft: null }
  const releases: (typeof platformLegalReleases.$inferSelect)[] = []
  const locks: string[] = []
  const tx = {
    select(columns?: Record<string, unknown>) {
      let table: unknown, offset = 0, limit = Infinity
      const query = {
        from(value: unknown) { table = value; return query },
        where() { return query }, orderBy() { return query },
        offset(value: number) { offset = value; return query },
        limit(value: number) { limit = value; return query },
        for(mode: string) { locks.push(mode); return query },
        then(resolve: (rows: unknown[]) => unknown) {
          if (table === platformLegalState) return Promise.resolve([state]).then(resolve)
          if (table !== platformLegalReleases) throw new Error('Unexpected query')
          const rows = [...releases].reverse().slice(offset, offset + limit)
          return Promise.resolve(columns ? rows.map(r => ({ terms: r.termsBody, privacy: r.privacyBody })) : rows).then(resolve)
        },
      }
      return query
    },
    update(table: unknown) {
      expect(table).toBe(platformLegalState)
      return { set: (values: Partial<typeof state>) => ({ where: () => Object.assign(state, values) }) }
    },
    insert(table: unknown) {
      expect(table).toBe(platformLegalReleases)
      return { values: (values: typeof platformLegalReleases.$inferInsert) => releases.push({ ...values, publishedAt: new Date() }) }
    },
  } as unknown as AdminTransaction
  return { tx, locks }
}

afterEach(() => vi.unstubAllEnvs())
describe('versioned legal documents', () => {
  it('keeps shared drafts private, checks revisions on every edit and publishes both texts from the saved draft', async () => {
    const { tx, locks } = fixture()
    const first = await saveLegalDraft(tx, input, editor)
    expect(first.draft).toMatchObject({ termsBody: input.termsBody, editorName: editor.displayName })
    expect((await adminLegal(tx)).draft).toEqual(first.draft)
    expect(await publicLegal(tx)).toEqual(legalDocuments)
    await expect(saveLegalDraft(tx, { ...input, termsBody: '过期' }, editor)).rejects.toMatchObject({ status: 409 })
    const second = await saveLegalDraft(tx, { ...input, draftVersion: first.draft!.draftVersion, termsBody: '最终条款' }, editor)
    await expect(publishLegal(tx, { baseVersion: LEGAL_VERSION, draftVersion: first.draft!.draftVersion }, publisher)).rejects.toMatchObject({ status: 409 })
    const released = await publishLegal(tx, { baseVersion: LEGAL_VERSION, draftVersion: second.draft!.draftVersion }, publisher)
    expect(released).toMatchObject({ development: false, draft: null, terms: { version: 'v1', body: '最终条款' }, privacy: { version: 'v1', body: input.privacyBody } })
    expect(await publicLegal(tx)).toEqual({ development: false, terms: released.terms, privacy: released.privacy })
    await expect(requireLegalConsent(tx, { termsVersion: LEGAL_VERSION, privacyVersion: LEGAL_VERSION })).rejects.toMatchObject({ response: { code: 'LEGAL_CONSENT_REQUIRED' } })
    await expect(requireLegalConsent(tx, { termsVersion: 'v1', privacyVersion: 'v1' })).resolves.toBeUndefined()
    const next = await saveLegalDraft(tx, { ...input, termsBody: '新版', baseVersion: 'v1' }, editor)
    await publishLegal(tx, { baseVersion: 'v1', draftVersion: next.draft!.draftVersion }, publisher)
    const older = await legalHistory(tx, { offset: 1, limit: 1 })
    expect(older).toMatchObject({ hasMore: false, items: [{ version: 'v1', termsBody: '最终条款', editorName: editor.displayName, publisherName: publisher.displayName }] })
    expect((await legalHistory(tx, { offset: 0, limit: 1 })).hasMore).toBe(true)
    expect(locks.filter(mode => mode === 'update')).toHaveLength(7)
  })

  it('requires formal text before first production release and leaves the admin editing channel available', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { tx } = fixture()
    await expect(publicLegal(tx)).rejects.toMatchObject({ status: 503 })
    await expect(requireLegalConsent(tx, { termsVersion: LEGAL_VERSION, privacyVersion: LEGAL_VERSION })).rejects.toMatchObject({ status: 503 })
    expect((await adminLegal(tx)).development).toBe(true)
    const draft = await saveLegalDraft(tx, { ...input, privacyBody: legalDocuments.privacy.body }, editor)
    await expect(publishLegal(tx, { baseVersion: LEGAL_VERSION, draftVersion: draft.draft!.draftVersion }, publisher)).rejects.toMatchObject({ response: { code: 'LEGAL_PLACEHOLDER' } })
    expect((await legalHistory(tx, { offset: 0, limit: 10 })).items).toEqual([])
  })

  it('publishes structured bodies alongside readable text and preserves older plain-text releases and consent versions', async () => {
    const { tx } = fixture()
    const legacy = await saveLegalDraft(tx, input, editor)
    await publishLegal(tx, { baseVersion: LEGAL_VERSION, draftVersion: legacy.draft!.draftVersion }, publisher)
    const termsBody = 'legal-rich-v1\n' + JSON.stringify([
      { type: 'h2', content: [{ text: '权利说明', bold: true }] },
      { type: 'ol', items: [[{ text: '第一项' }], [{ text: '详情', href: 'https://example.com/policy' }]] },
      { type: 'p', content: [{ text: '<甲方>' }] },
    ])
    const rich = await saveLegalDraft(tx, { ...input, baseVersion: 'v1', termsBody }, editor)
    expect(rich.draft?.termsBody).toBe(termsBody)
    expect((await publicLegal(tx)).terms).toEqual({ title: '用户协议', version: 'v1', body: input.termsBody })
    const release = { baseVersion: 'v1', draftVersion: rich.draft!.draftVersion }
    await publishLegal(tx, release, publisher)
    expect(await publicLegal(tx)).toMatchObject({
      terms: { version: 'v2', body: '权利说明\n1. 第一项\n2. 详情（https://example.com/policy）\n<甲方>', richBody: termsBody },
      privacy: { version: 'v2', body: input.privacyBody },
    })
    expect((await legalHistory(tx, { offset: 0, limit: 10 })).items.map(item => item.termsBody))
      .toEqual([termsBody, input.termsBody])
    const same = await saveLegalDraft(tx, { ...input, baseVersion: 'v2', termsBody }, editor)
    await expect(publishLegal(tx, { baseVersion: 'v2', draftVersion: same.draft!.draftVersion }, publisher))
      .rejects.toMatchObject({ response: { code: 'LEGAL_UNCHANGED' } })
    await expect(requireLegalConsent(tx, { termsVersion: 'v1', privacyVersion: 'v1' })).rejects.toMatchObject({ status: 403 })
  })

  it('rejects malformed rich bodies and unsafe links without mutating a draft', async () => {
    const { tx } = fixture()
    const linkedText = (href: string) => [{ type: 'p', content: [{ text: '点这里', href }] }]
    const bad = ['{', '[]', JSON.stringify([{ type: 'h2', content: [{ text: ' ' }] }]),
      JSON.stringify([{ type: 'script', content: [{ text: '文字' }] }]),
      JSON.stringify([{ type: 'p', content: [{ text: '文字', html: '<b>' }] }]),
      JSON.stringify([{ type: 'ul', items: [[]] }]),
      ...['javascript:alert(1)', '//example.com', 'https://user@example.com', 'https://127.0.0.1/path', 'https://site.local',
        'https://example.com/\npath'].map(href => JSON.stringify(linkedText(href)))]
    for (const data of bad) {
      await expect(saveLegalDraft(tx, { ...input, termsBody: 'legal-rich-v1\n' + data }, editor))
        .rejects.toMatchObject({ response: { code: 'INVALID_LEGAL_RICH_BODY' } })
    }
    expect((await adminLegal(tx)).draft).toBeNull()
  })

  it('validates the expected draft version and requires nonblank text for both documents', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })
    const validate = (data: unknown) => pipe.transform(data, { type: 'body', metatype: LegalDraftInput })
    await expect(validate(input)).resolves.toMatchObject(input)
    for (const change of [{ termsBody: '   ' }, { privacyBody: '长'.repeat(20001) }, { draftVersion: 'invalid' }, { draftVersion: undefined }]) {
      await expect(validate({ ...input, ...change })).rejects.toMatchObject({ status: 400 })
    }
  })

  it('requires standard administrator sessions, write CSRF checks and a super administrator for publication', async () => {
    const withSession = vi.fn<(context: unknown, callback: unknown, options?: unknown) => Promise<object>>().mockResolvedValue({})
    const controller = new AdminPlatformController({} as PlatformService, { withSession } as unknown as AdminService)
    const req = { headers: { cookie: 'session', origin: 'https://test.example', 'x-csrf-token': 'csrf' } }
    await controller.legal(req)
    await controller.legalHistory({ offset: 0, limit: 1 }, req)
    await controller.draft(input, req)
    await controller.publish({ baseVersion: 'v1', draftVersion: 'draft-id' }, req)
    expect(withSession.mock.calls.map(args => args[2])).toEqual([undefined, undefined, { write: true }, { write: true, superOnly: true }])
  })
})
