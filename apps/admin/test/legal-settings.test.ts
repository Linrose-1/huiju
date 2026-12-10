import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as vue from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import * as admin from '../src/services/admin'
import { allowedRoute } from '../src/services/access'
import { useRequestScope } from '../src/services/request-scope'
import { legalBlocks, legalRichPrefix, serializeLegalBlocks } from '../src/modules/legal/legal-rich-text'

const scopes: vue.EffectScope[] = []
afterEach(() => { scopes.splice(0).forEach(scope => scope.stop()); admin.clearSession() })
const document = { title: '开发占位', body: '仅供开发', version: 'development-1' }
const initial = { terms: document, privacy: document, development: true, draft: null }
const shared = { ...initial, draft: {
  draftVersion: 'draft-1', termsBody: '正式协议', privacyBody: '正式隐私政策', editorName: '甲', editedAt: '2026-12-10T12:00:00Z',
} }
const stored = () => {
  const values = new Map<string, string>()
  return { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) }
}
type Field = 'termsBody' | 'privacyBody'
type Page = {
  load(keep?: boolean): Promise<void>; edit(key: Field, value: string): void; saveDraft(): Promise<void>; publish(): Promise<void>
  chooseDraft(restore: boolean): void; useCurrentVersion(): void
  draft: vue.Ref<{termsBody: string; privacyBody: string; draftVersion: string | null}>
  canPublish: vue.ComputedRef<boolean>; preview: vue.Ref<boolean>; conflict: vue.Ref<boolean>; recoverable: vue.Ref<unknown>
}
function mount(role: admin.AdminAccount['role'], withShared = false, localStorage = stored()) {
  admin.session.account = { id: role, username: role, displayName: role, role, active: true, mustChangePassword: false, createdAt: '' }
  const api = {
    current: vi.fn().mockResolvedValue(withShared ? shared : initial),
    saveDraft: vi.fn().mockResolvedValue(shared),
    publish: vi.fn().mockResolvedValue({ terms: { ...document, version: 'v1', body: shared.draft.termsBody },
      privacy: { ...document, version: 'v1', body: shared.draft.privacyBody }, development: false, draft: null }),
    history: vi.fn().mockResolvedValue({ items: [], hasMore: false }),
  }
  const deps: Record<string, unknown> = { vue, 'element-plus': { ElMessage: { success: vi.fn() } },
    '../../services/request-scope': { useRequestScope }, '../../services/admin': admin,
    '../../services/legal': { legalApi: api, historyPageSize: 10 } }
  const source = readFileSync(new URL('../src/modules/legal/LegalSettingsPage.vue', import.meta.url), 'utf8')
    .match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  const code = ts.transpileModule(source + '\nexport { load, edit, saveDraft, publish, chooseDraft, useCurrentVersion, draft, canPublish, preview, conflict, recoverable }',
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const page = {} as Page, scope = vue.effectScope()
  scopes.push(scope)
  scope.run(() => new Function('require', 'exports', 'globalThis', code)((name: string) => deps[name], page, { localStorage }))
  return { api, page, scope }
}

it('lets an operator save a shared draft but never publish, and keeps basic accounts out', async () => {
  const basic = mount('basic')
  expect(allowedRoute('/legal')).toBe('/activities')
  expect(basic.api.current).not.toHaveBeenCalled()
  basic.scope.stop()
  const { api, page } = mount('operator')
  expect(allowedRoute('/legal')).toBeUndefined()
  await vi.waitFor(() => expect(page.draft.value.termsBody).toBe(''))
  page.edit('termsBody', '正式协议'); page.edit('privacyBody', '正式隐私政策')
  await page.saveDraft()
  expect(api.saveDraft).toHaveBeenCalledWith({ baseVersion: 'development-1', draftVersion: null,
    termsBody: '正式协议', privacyBody: '正式隐私政策' })
  expect(page.canPublish.value).toBe(false)
  page.preview.value = true; await page.publish()
  expect(api.publish).not.toHaveBeenCalled()
})

it('publishes the previewed shared revision only on explicit confirmation and prevents a second submit', async () => {
  const { api, page } = mount('super_admin', true)
  await vi.waitFor(() => expect(page.canPublish.value).toBe(true))
  await page.publish()
  expect(api.publish).not.toHaveBeenCalled()
  page.preview.value = true
  await Promise.all([page.publish(), page.publish()])
  expect(api.publish).toHaveBeenCalledTimes(1)
  expect(api.publish).toHaveBeenCalledWith({ baseVersion: 'development-1', draftVersion: 'draft-1' })
  expect(page.preview.value).toBe(false)
  expect(page.canPublish.value).toBe(false)
  expect(api.history).toHaveBeenCalledTimes(2)
})

it('offers recovery on return and keeps local edits through a conflicting update while preserving the other document', async () => {
  const storage = stored()
  const prior = mount('operator', true, storage)
  await vi.waitFor(() => expect(prior.page.draft.value.draftVersion).toBe('draft-1'))
  prior.page.edit('termsBody', '本地改动')
  prior.scope.stop()
  const { api, page } = mount('operator', true, storage)
  await vi.waitFor(() => expect(page.recoverable.value).toBeTruthy())
  expect(page.draft.value.termsBody).toBe('正式协议')
  page.chooseDraft(true)
  api.saveDraft.mockRejectedValueOnce(new admin.AdminRequestError(409, 'LEGAL_VERSION_CONFLICT', '版本冲突'))
  await page.saveDraft()
  expect(page.conflict.value).toBe(true)
  api.current.mockResolvedValue({ ...shared, draft: { ...shared.draft, privacyBody: '其他管理员新政策', draftVersion: 'draft-2' } })
  await page.load(true); page.useCurrentVersion()
  expect(page.draft.value).toMatchObject({ draftVersion: 'draft-2', termsBody: '本地改动', privacyBody: '其他管理员新政策' })
  expect(api.saveDraft).toHaveBeenCalledTimes(1)
})

it('keeps heading, bold, list and HTTPS link structure while treating legacy text literally', () => {
  const blocks = [
    { type: 'h2', content: [{ text: '资料用途' }] },
    { type: 'p', content: [{ text: '重点', bold: true }, { text: '查看法律原文', href: 'https://www.example.com/law' }] },
    { type: 'ol', items: [[{ text: '更正资料' }, { text: '伪链接', href: 'javascript:alert(1)' }], [{ text: ' ' }]] },
  ]
  const restored = legalBlocks(legalRichPrefix + JSON.stringify(blocks))
  expect(restored[1]).toEqual(blocks[1])
  expect(legalBlocks(serializeLegalBlocks(restored))).toEqual([
    blocks[0], blocks[1], { type: 'ol', items: [[{ text: '更正资料' }, { text: '伪链接' }]] },
  ])
  expect(legalBlocks('<h2>历史原文</h2>\n\n第二段')).toEqual([
    { type: 'p', content: [{ text: '<h2>历史原文</h2>' }] },
    { type: 'p', content: [] },
    { type: 'p', content: [{ text: '第二段' }] },
  ])
})
