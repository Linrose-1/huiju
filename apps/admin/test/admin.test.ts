import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

const OriginalRequest = globalThis.Request
let network = vi.fn<typeof fetch>()
type AdminModule = typeof import('../src/services/admin')
let admin: AdminModule
const account = { id: 'admin-one', username: 'operator', displayName: '运营', role: 'operator' as const, active: true, mustChangePassword: false, createdAt: '2026-09-28T00:00:00.000Z' }
function response(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }) }
function authenticated() { admin.session.account = { ...account }; admin.session.csrfToken = 'test-csrf' }
beforeEach(async () => {
  vi.resetModules()
  network = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', network)
  vi.stubGlobal('Request', class extends OriginalRequest {
    constructor(input: RequestInfo | URL, options?: RequestInit) {
      super(typeof input === 'string' && input.startsWith('/') ? `http://localhost${input}` : input, options)
    }
  })
  admin = await import('../src/services/admin')
})
afterEach(() => { vi.unstubAllGlobals() })

describe('admin session and transport', () => {
  it('reads export options and downloads the requested columns with CSRF and a UTF-8 Excel filename', async () => {
    authenticated()
    network.mockResolvedValueOnce(response({ columns: [{ key: 'displayName', label: '用户名称' }] }))
    expect(await admin.adminApi.activityRegistrationExportOptions('event-1')).toEqual({ columns: [{ key: 'displayName', label: '用户名称' }] })
    const options = network.mock.calls[0]![0] as Request
    expect(new URL(options.url).pathname).toBe('/api/v1/admin/activities/event-1/registrations/export-options')
    expect(options.credentials).toBe('include')
    network.mockResolvedValueOnce(new Response('xlsx payload', {
      headers: { 'Content-Disposition': "attachment; filename=registrations.xlsx; filename*=UTF-8''%E6%8A%A5%E5%90%8D.xlsx" },
    }))
    const file = await admin.adminApi.exportActivityRegistrations('event-1', 'active', ['displayName', 'question:sample'])
    const request = network.mock.calls[1]![0] as Request
    expect(new URL(request.url).pathname).toBe('/api/v1/admin/activities/event-1/registrations/export')
    expect(request.method).toBe('POST')
    expect(request.credentials).toBe('include')
    expect(request.headers.get('X-CSRF-Token')).toBe('test-csrf')
    expect(await request.json()).toEqual({ status: 'active', columns: ['displayName', 'question:sample'] })
    expect(file.filename).toBe('报名.xlsx')
    expect(await file.blob.text()).toBe('xlsx payload')
  })

  it('falls back to a safe Excel filename and surfaces an export permission failure', async () => {
    authenticated()
    network.mockResolvedValueOnce(new Response('sample', { headers: { 'Content-Disposition': "attachment; filename=registrations.xlsx; filename*=UTF-8''%" } }))
    expect((await admin.adminApi.exportActivityRegistrations('event-1', 'all', ['displayName'])).filename).toBe('registrations.xlsx')
    network.mockResolvedValueOnce(new Response('sample', { headers: { 'Content-Disposition': 'attachment; filename=unsafe.csv' } }))
    expect((await admin.adminApi.exportActivityRegistrations('event-1', 'all', ['displayName'])).filename).toBe('报名名单.xlsx')
    network.mockResolvedValueOnce(response({ code: 'ADMIN_FORBIDDEN' }, 403))
    await expect(admin.adminApi.exportActivityRegistrations('event-1', 'all', ['displayName'])).rejects.toThrow('没有执行此操作')
    network.mockResolvedValueOnce(response({ code: 'INVALID_REGISTRATION_EXPORT_COLUMN' }, 400))
    await expect(admin.adminApi.exportActivityRegistrations('event-1', 'all', ['question:old'])).rejects.toThrow('请关闭导出窗口后重新选列')
  })

  it('fetches registration export image data with CSRF and surfaces permission or column errors', async () => {
    authenticated()
    const payload = {
      filenameStem: '春季沙龙-有效报名',
      headers: ['用户名称', '公司或组织'],
      rows: [['张三', '有聚科技'], ['李四', null]],
    }
    network.mockResolvedValueOnce(response(payload))
    expect(await admin.adminApi.exportActivityRegistrationsImageData('event-1', 'active', ['displayName', 'question:company'])).toEqual(payload)
    const request = network.mock.calls[0]![0] as Request
    expect(new URL(request.url).pathname).toBe('/api/v1/admin/activities/event-1/registrations/export-image-data')
    expect(request.method).toBe('POST')
    expect(request.credentials).toBe('include')
    expect(request.headers.get('X-CSRF-Token')).toBe('test-csrf')
    expect(await request.json()).toEqual({ status: 'active', columns: ['displayName', 'question:company'] })
    network.mockResolvedValueOnce(response({ code: 'ADMIN_FORBIDDEN' }, 403))
    await expect(admin.adminApi.exportActivityRegistrationsImageData('event-1', 'all', ['displayName'])).rejects.toThrow('没有执行此操作')
    network.mockResolvedValueOnce(response({ code: 'INVALID_REGISTRATION_EXPORT_COLUMN' }, 400))
    await expect(admin.adminApi.exportActivityRegistrationsImageData('event-1', 'all', ['question:old'])).rejects.toThrow('请关闭导出窗口后重新选列')
  })

  it('requests only the paginated read-only summary for a basic account and skips review capability', async () => {
    authenticated()
    admin.session.account = { ...account, role: 'basic' }
    expect(await admin.refreshMembershipReviewAccess()).toBe(false)
    expect(network).not.toHaveBeenCalled()
    network.mockResolvedValueOnce(response({ items: [], hasMore: false }))
    await admin.adminApi.activitySummary(20, 20)
    expect(network).toHaveBeenCalledTimes(1)
    const request = network.mock.calls[0]![0] as Request
    expect(request.method).toBe('GET')
    expect(request.credentials).toBe('include')
    expect(new URL(request.url).pathname).toBe('/api/v1/admin/activities/summary')
    expect(Object.fromEntries(new URL(request.url).searchParams)).toEqual({ offset: '20', limit: '20' })
  })

  it('creates the selected role and changes a role through its dedicated CSRF-protected endpoint', async () => {
    authenticated()
    admin.session.account = { ...account, role: 'super_admin' }
    network.mockImplementation(async () => response({ ...account, role: 'basic' }))
    await admin.adminApi.createAccount('demo', '测试', 'Example12345', 'basic')
    await admin.adminApi.accountRole('admin-two', 'operator')
    const [create, change] = network.mock.calls.map(([request]) => request as Request)
    expect(create!.method).toBe('POST')
    expect(await create!.json()).toMatchObject({ role: 'basic' })
    expect(change!.method).toBe('PUT')
    expect(new URL(change!.url).pathname).toBe('/api/v1/admin/accounts/admin-two/role')
    expect(change!.headers.get('X-CSRF-Token')).toBe('test-csrf')
    expect(await change!.json()).toEqual({ role: 'operator' })
  })

  it('requests explicit account pagination and exposes the login-rate-limit message', async () => {
    authenticated()
    network.mockResolvedValueOnce(response({ items: [], hasMore: false }))
    await admin.adminApi.accounts(40)
    const request = network.mock.calls[0]![0] as Request
    expect(request.credentials).toBe('include')
    expect(new URL(request.url).searchParams.get('offset')).toBe('40')
    expect(new URL(request.url).searchParams.get('limit')).toBe('20')
    network.mockResolvedValueOnce(response({ code: 'ADMIN_LOGIN_LIMITED' }, 429))
    await expect(admin.adminApi.login('operator', 'Example12345')).rejects.toThrow('登录尝试过于频繁')
  })
  it('uses the existing paginated circle contract and rejects forbidden moderation', async () => {
    authenticated()
    network.mockResolvedValueOnce(response({ items: [], hasMore: false }))
    await admin.adminApi.circlePosts('park', 20)
    const list = network.mock.calls[0]![0] as Request
    expect(list.credentials).toBe('include')
    expect(new URL(list.url).pathname).toBe('/api/v1/admin/circle/posts')
    expect(new URL(list.url).searchParams.get('category')).toBe('park')
    expect(new URL(list.url).searchParams.get('offset')).toBe('20')
    expect(new URL(list.url).searchParams.get('limit')).toBe('20')
    network.mockResolvedValueOnce(response({ items: [], hasMore: false }))
    await admin.adminApi.circleOperations('post-id', 40)
    expect((network.mock.calls[1]![0] as Request).url).toContain('/post-id/operations?offset=40&limit=20')
    for (const action of ['removeCirclePost', 'restoreCirclePost'] as const) {
      network.mockResolvedValueOnce(response({ ok: true }))
      await admin.adminApi[action]('post-id', '核对原因')
      const request = network.mock.calls.at(-1)![0] as Request
      expect(request.method).toBe('POST')
      expect(request.credentials).toBe('include')
      expect(request.headers.get('X-CSRF-Token')).toBe('test-csrf')
      expect(new URL(request.url).pathname).toBe(`/api/v1/admin/circle/posts/post-id/${action === 'removeCirclePost' ? 'remove' : 'restore'}`)
      expect(await request.json()).toEqual({ reason: '核对原因' })
    }
    network.mockResolvedValueOnce(response({ code: 'ADMIN_FORBIDDEN' }, 403))
    await expect(admin.adminApi.removeCirclePost('post-id', '原因')).rejects.toThrow('没有执行此操作')
  })
  it('uses cookie and CSRF for content edits and editor authorization, and handles forbidden writes', async () => {
    authenticated()
    network.mockResolvedValueOnce(response({ activityText: '活动文案', assistantText: '助手文案', canEdit: true }))
    await admin.adminApi.saveContent({ activityText: '活动文案', assistantText: '助手文案' })
    const contentRequest = network.mock.calls[0]![0] as Request
    expect(contentRequest.method).toBe('PATCH')
    expect(contentRequest.headers.get('X-CSRF-Token')).toBe('test-csrf')
    expect(contentRequest.credentials).toBe('include')
    expect(await contentRequest.json()).toEqual({ activityText: '活动文案', assistantText: '助手文案' })
    network.mockResolvedValueOnce(response({ code: 'ADMIN_FORBIDDEN' }, 403))
    await expect(admin.adminApi.setContentEditor('member-id', true)).rejects.toThrow('没有执行此操作')
    const editorRequest = network.mock.calls[1]![0] as Request
    expect(editorRequest.method).toBe('PUT')
    expect(editorRequest.headers.get('X-CSRF-Token')).toBe('test-csrf')
    expect(await editorRequest.json()).toEqual({ enabled: true })
  })
  it('exports the complete applied engagement filter as text rather than parsing CSV as JSON', async () => {
    authenticated()
    network.mockResolvedValue(new Response('用户编号,浏览次数\r\nXJBFA000001,2', { headers: { 'Content-Type': 'text/csv' } }))
    const csv = await admin.adminApi.exportEngagement({ days: 7, behavior: 'browse', profile: 'complete', offset: 0 })
    expect(csv).toContain('XJBFA000001,2')
    const request = network.mock.calls[0]![0] as Request
    expect(request.credentials).toBe('include')
    const url = new URL(request.url)
    expect(url.pathname).toBe('/api/v1/admin/analytics/export')
    expect(url.searchParams.get('behavior')).toBe('browse')
    expect(url.searchParams.get('profile')).toBe('complete')
    expect(url.searchParams.get('days')).toBe('7')
  })
  it('pages activity moderation and history with encoded filters', async () => {
    authenticated()
    network.mockImplementation(async () => response({ items: [], total: 0, hasMore: false }))
    await admin.adminApi.activities({ status: 'removed', q: '活动 & 学友', offset: 20 })
    const request = network.mock.calls[0]![0] as Request
    const url = new URL(request.url)
    expect(url.pathname).toBe('/api/v1/admin/activities')
    expect(url.searchParams.get('q')).toBe('活动 & 学友')
    expect(url.searchParams.get('status')).toBe('removed')
    expect(url.searchParams.get('offset')).toBe('20')
    expect(request.credentials).toBe('include')
    await admin.adminApi.activityOperations('activity-id', 40)
    expect((network.mock.calls[1]![0] as Request).url).toContain('/activity-id/operations?offset=40')
  })
  it.each(['removeActivity', 'restoreActivity'] as const)('sends only reason with cookie and CSRF for %s', async action => {
    authenticated()
    network.mockResolvedValue(response({ ok: true }))
    await admin.adminApi[action]('activity-id', '审核原因')
    const request = network.mock.calls[0]![0] as Request
    expect(request.method).toBe('POST')
    expect(request.credentials).toBe('include')
    expect(request.headers.get('X-CSRF-Token')).toBe('test-csrf')
    expect(new URL(request.url).pathname).toBe(`/api/v1/admin/activities/activity-id/${action === 'removeActivity' ? 'remove' : 'restore'}`)
    expect(await request.json()).toEqual({ reason: '审核原因' })
  })
  it('sends member filters and paging with cookies and discards late private details after logout', async () => {
    authenticated()
    network.mockResolvedValueOnce(response({ items: [], total: 0, hasMore: false }))
    await admin.adminApi.members({ q: '张 & 李', profile: 'incomplete', offset: 40, inviterId: 'member-id' })
    const request = network.mock.calls[0]![0] as Request
    const url = new URL(request.url)
    expect(url.searchParams.get('q')).toBe('张 & 李')
    expect(url.searchParams.get('profile')).toBe('incomplete')
    expect(url.searchParams.get('offset')).toBe('40')
    expect(url.searchParams.get('inviterId')).toBe('member-id')
    expect(request.credentials).toBe('include')
    let finish!: (value: Response) => void
    network.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const detail = admin.adminApi.member('member-id')
    admin.clearSession()
    finish(response({ id: 'member-id', boundPhone: 'private' }))
    await expect(detail).rejects.toBeInstanceOf(admin.StaleRequestError)
  })
  it('keeps anonymous login failure in the same view lifetime', async () => {
    const epoch = admin.session.epoch
    network.mockResolvedValue(response({ code: 'ADMIN_LOGIN_FAILED' }, 401))
    await expect(admin.adminApi.login('operator', 'wrong-password')).rejects.toThrow('账号或密码不正确')
    expect(admin.session.epoch).toBe(epoch)
    expect(admin.session.account).toBeNull()
  })
  it('uses cookie credentials and csrf for mutations without local persisted secrets', async () => {
    authenticated()
    network.mockResolvedValue(response({ ok: true }))
    await admin.adminApi.hide('comment', 'comment-one', '不当内容')
    const request = network.mock.calls[0]![0] as Request
    expect(request.credentials).toBe('include')
    expect(request.headers.get('X-CSRF-Token')).toBe('test-csrf')
    expect(await request.json()).toEqual({ reason: '不当内容' })
  })
  it('clears identity on authenticated 401 and rejects delayed private results', async () => {
    authenticated()
    let resolve!: (value: Response) => void
    network.mockReturnValueOnce(new Promise((done) => { resolve = done }))
    const pending = admin.adminApi.accounts()
    network.mockResolvedValueOnce(response({ code: 'ADMIN_SESSION_REQUIRED' }, 401))
    await expect(admin.adminApi.feedback('comment', 'visible', 0)).rejects.toThrow('登录已失效')
    expect(admin.session.account).toBeNull()
    expect(admin.session.csrfToken).toBe('')
    resolve(response({ items: [account] }))
    await expect(pending).rejects.toBeInstanceOf(admin.StaleRequestError)
  })
  it('does not resurrect a session from a late restore', async () => {
    let resolve!: (value: Response) => void
    network.mockReturnValue(new Promise((done) => { resolve = done }))
    const pending = admin.adminApi.restore()
    admin.clearSession()
    resolve(response({ account, csrfToken: 'old-csrf' }))
    await expect(pending).rejects.toBeInstanceOf(admin.StaleRequestError)
    expect(admin.session.account).toBeNull()
  })
  it('clears local identity only after successful password change', async () => {
    authenticated()
    network.mockResolvedValueOnce(response({ code: 'INVALID_PASSWORD' }, 400))
    await expect(admin.adminApi.password('old-password', 'new-password')).rejects.toThrow('密码需')
    expect(admin.session.account?.id).toBe(account.id)
    network.mockResolvedValueOnce(response({ ok: true }))
    await admin.adminApi.password('old-password', 'NewPassword123')
    expect(admin.session.account).toBeNull()
  })
  it('keeps the session when logout fails and reports the failure', async () => {
    authenticated()
    network.mockRejectedValue(new Error('offline'))
    await expect(admin.adminApi.logout()).rejects.toThrow('网络连接失败')
    expect(admin.session.account?.id).toBe(account.id)
  })
  it('handles empty feedback, forbidden access, conflicts and request failures', async () => {
    authenticated()
    network.mockResolvedValueOnce(response({ items: [], total: 0, hasMore: false }))
    expect(await admin.adminApi.feedback('review', 'all', 40)).toEqual({ items: [], total: 0, hasMore: false })
    const request = network.mock.calls[0]![0] as Request
    expect(request.url).toContain('offset=40')
    network.mockResolvedValueOnce(response({ code: 'ADMIN_FORBIDDEN' }, 403))
    await expect(admin.adminApi.accounts()).rejects.toThrow('没有执行此操作')
    network.mockResolvedValueOnce(response({}, 409))
    await expect(admin.adminApi.hide('review', 'r', 'reason')).rejects.toThrow('记录已发生变化')
    network.mockRejectedValueOnce(new Error('offline'))
    await expect(admin.adminApi.feedback('review', 'all', 0)).rejects.toThrow('网络连接失败')
  })
  it('guards anonymous and operator routes without forcing password changes', async () => {
    const { allowedRoute } = await import('../src/services/access')
    expect(allowedRoute('/accounts')).toBe('/login')
    authenticated()
    expect(allowedRoute('/accounts')).toBe('/analytics')
    expect(allowedRoute('/feedback')).toBeUndefined()
    admin.session.account!.mustChangePassword = true
    expect(allowedRoute('/feedback')).toBeUndefined()
    expect(allowedRoute('/password')).toBeUndefined()
    admin.session.account!.mustChangePassword = false
    admin.session.account!.role = 'super_admin'
    expect(allowedRoute('/accounts')).toBeUndefined()
  })
  it('invalidates view requests on replacement, identity change and view disposal', async () => {
    const { useRequestScope } = await import('../src/services/request-scope')
    const scope = effectScope()
    const begin = scope.run(useRequestScope)!
    const first = begin()
    const second = begin()
    expect(first()).toBe(false)
    expect(second()).toBe(true)
    admin.clearSession()
    expect(second()).toBe(false)
    const third = begin()
    scope.stop()
    expect(third()).toBe(false)
  })
})
