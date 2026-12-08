import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { afterEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'

const qrUrl = '/api/v1/admin/communities/trial/membership/payment-qr'
const component = readFileSync(new URL('../src/modules/membership/MembershipFeesPage.vue', import.meta.url), 'utf8')
const script = component.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
const code = ts.transpileModule(script + '\nexport { load, save, canSave, upload, configs, amountYuan, previews, previewUnavailable };', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

function fixture(paid: boolean) {
  const draft = { communityId: 'trial', mode: paid ? 'paid' : null, offlineInstructions: paid ? '线下联系' : null }
  const post = vi.fn().mockResolvedValue({ paymentQrUrl: qrUrl })
  const put = vi.fn().mockResolvedValue({ ok: true })
  const get = vi.fn().mockResolvedValueOnce({ items: [{ id: 'trial', name: '测试社群' }] })
    .mockResolvedValueOnce({ ...draft, amountCents: paid ? 32860 : null, paymentQrUrl: paid ? qrUrl : null })
  const page = {} as {
    load(): Promise<void>; save(item: typeof draft): Promise<void>; canSave(item: typeof draft): boolean
    upload(item: typeof draft, event: unknown): Promise<void>; configs: vue.Ref<(typeof draft)[]>
    amountYuan: vue.Ref<Record<string, number | undefined>>; previews: vue.Ref<Record<string, string>>
    previewUnavailable: vue.Ref<Record<string, boolean>>
  }
  new Function('require', 'exports', 'window', code)((name: string) => {
    if (name === 'vue') return { ...vue, onMounted() {} }
    if (name === 'element-plus') return { ElMessage: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }
    return { client: { GET: get, PUT: put, POST: post }, unwrap: (result: unknown) => result, options: () => ({}), session: {} }
  }, page, { location: { origin: 'http://localhost' } })
  return { page, put, post }
}

afterEach(() => vi.unstubAllGlobals())

it('enables saving only valid changes against the saved fee and sends integer cents', async () => {
  const { page, put } = fixture(false)
  await page.load()
  const item = page.configs.value[0]!
  expect(page.canSave(item)).toBe(false)
  item.mode = 'paid'
  expect(page.canSave(item)).toBe(false)
  page.amountYuan.value.trial = 328.60
  expect(page.canSave(item)).toBe(true)
  await page.save(item)
  expect(put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: expect.objectContaining({ amountCents: 32860 }) }))
  expect(page.canSave(item)).toBe(false)
  item.offlineInstructions = '  '
  expect(page.canSave(item)).toBe(false)
  item.offlineInstructions = '联系组织'
  expect(page.canSave(item)).toBe(true)
})

it('refreshes a stable image URL, retains the last preview on failures and resets the chooser', async () => {
  const { page, post } = fixture(true)
  const decode = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('Image', class { decode = decode })
  vi.stubGlobal('FileReader', class {
    result = 'data:image/png;base64,dGVzdA=='
    onload!: () => void
    readAsDataURL() { this.onload() }
  })
  await page.load()
  const item = page.configs.value[0]!
  const target = { value: 'same.png', files: [{ type: 'image/png' }] }
  expect(page.previews.value.trial).toBe(qrUrl)
  await page.upload(item, { target })
  const refreshed = page.previews.value.trial
  expect(refreshed).toContain(qrUrl + '?preview=')
  expect(target.value).toBe('')
  target.value = 'same.png'
  post.mockRejectedValueOnce(new Error('上传失败'))
  await page.upload(item, { target })
  expect(page.previews.value.trial).toBe(refreshed)
  expect(page.previewUnavailable.value.trial).toBe(false)
  expect(target.value).toBe('')
  decode.mockRejectedValueOnce(new Error('预览失败'))
  await page.upload(item, { target })
  expect(page.previews.value.trial).toBe(refreshed)
  expect(page.previewUnavailable.value.trial).toBe(true)
})
