import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as vue from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const scopes: vue.EffectScope[] = []
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.useRealTimers()
})

// Run the component's setup with the same API boundary as the browser, without a live account.
function component<T>(file: string, names: string, props = {}) {
  const sheet = readFileSync(new URL('../src/modules/communities/' + file + '.vue', import.meta.url), 'utf8')
  const source = sheet.slice(sheet.indexOf('>') + 1, sheet.indexOf('</script>'))
  const code = ts.transpileModule(source + '\nexport { ' + names + ' }', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const api = { signIn: vi.fn(), code: vi.fn(), poll: vi.fn() }
  const emit = vi.fn(), state = {} as T
  const scope = vue.effectScope()
  scopes.push(scope)
  const deps: Record<string, unknown> = {
    vue: { ...vue, onMounted() {}, onBeforeUnmount: vue.onScopeDispose },
    'element-plus': { ElMessage: { success: vi.fn() } },
    '../../services/office': { officeLogin: api, officeError: (e: Error) => e.message },
  }
  scope.run(() => new Function('require', 'exports', 'defineProps', 'defineEmits', code)(
    (id: string) => deps[id], state, () => props, () => emit,
  ))
  return { api, emit, state, leave: () => scope.stop() }
}
function loginPage() {
  return component<{
    method: vue.Ref<string>; username: vue.Ref<string>; password: vue.Ref<string>; error: vue.Ref<string>
    choose(key: string): void; login(): Promise<void>
  }>('OfficeLogin', 'method,username,password,error,choose,login')
}
function qr(binding = false) {
  return component<{
    image: vue.Ref<string>; error: vue.Ref<string>; member: vue.Ref<string>
    start(): Promise<void>; poll(accept?: boolean): Promise<void>
  }>('OfficeCode', 'image,error,member,start,poll', { binding })
}
const ticket = (secret: string, ttl = 120000) => ({
  secret, image: 'image-' + secret, expiresAt: new Date(Date.now() + ttl).toISOString(),
})
const actor = { displayName: '张明', token: 'session' }
describe('community sign-in', () => {
  it('starts with QR, distinguishes personal from linked accounts and never submits twice', async () => {
    const { state, api, emit } = loginPage()
    expect(state.method.value).toBe('qr')
    state.choose('personal')
    state.username.value = ' A001 '
    state.password.value = 'first'
    api.signIn.mockRejectedValueOnce(new Error('账号、密码或绑定状态不正确')).mockResolvedValueOnce(actor)
    await Promise.all([state.login(), state.login()])
    expect(api.signIn).toHaveBeenCalledTimes(1)
    expect(api.signIn).toHaveBeenCalledWith({ method: 'personal', username: 'A001', password: 'first' })
    expect(state.error.value).toContain('密码')
    expect(state.password.value).toBe('')
    expect(emit).not.toHaveBeenCalled()
    state.choose('linked')
    expect(state.username.value).toBe('')
    expect(state.error.value).toBe('')
    state.username.value = 'account'
    state.password.value = 'second'
    await state.login()
    expect(api.signIn).toHaveBeenLastCalledWith({ method: 'linked', username: 'account', password: 'second' })
    expect(emit).toHaveBeenCalledWith('signed', actor)
  })

  it('drops a password response after leaving the login page', async () => {
    const { state, api, emit, leave } = loginPage()
    state.choose('personal')
    state.username.value = 'A001'
    state.password.value = 'password'
    api.signIn.mockResolvedValueOnce(actor)
    const request = state.login()
    leave()
    await request
    expect(emit).not.toHaveBeenCalled()
  })

  it('handles QR failure, retries once and expires without polling again', async () => {
    const { state, api, emit } = qr()
    api.code.mockRejectedValueOnce(new Error('加载失败')).mockResolvedValueOnce(ticket('one', 3500))
    api.poll.mockResolvedValue({ status: 'waiting' })
    await state.start()
    expect(state.error.value).toBe('加载失败')
    await Promise.all([state.start(), state.start()])
    expect(api.code).toHaveBeenCalledTimes(2)
    expect(state.image.value).toBe('image-one')
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.poll).toHaveBeenCalledTimes(1)
    expect(state.image.value).toBe('')
    expect(state.error.value).toContain('过期')
    expect(emit).not.toHaveBeenCalled()
  })

  it('ignores a previous QR response after refresh and stops polling on success', async () => {
    const { state, api, emit } = qr()
    let complete!: (value: unknown) => void
    api.code.mockResolvedValueOnce(ticket('old')).mockResolvedValueOnce(ticket('new'))
    api.poll.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
      .mockResolvedValueOnce({ status: 'done', ...actor })
    await state.start()
    await vi.advanceTimersByTimeAsync(2000)
    await state.start()
    complete({ status: 'done', token: 'old' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(api.poll).toHaveBeenLastCalledWith('new', false, undefined)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('signed', actor)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels the pending QR request on switching to password', async () => {
    const { state, api, emit, leave } = qr()
    api.code.mockResolvedValueOnce(ticket('one'))
    const pending = state.start()
    leave()
    await pending
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.poll).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })

  it.each([false, true])('requires a separate platform binding decision (%s)', async accept => {
    const { state, api, emit } = qr(true)
    api.code.mockResolvedValueOnce(ticket('one'))
    api.poll.mockResolvedValueOnce({ status: 'confirm', displayName: '张***' }).mockResolvedValueOnce({ status: 'done' })
    await state.start()
    await vi.advanceTimersByTimeAsync(2500)
    expect(state.member.value).toBe('张***')
    expect(emit).not.toHaveBeenCalled()
    await Promise.all([state.poll(accept), state.poll(accept)])
    expect(api.poll).toHaveBeenCalledTimes(2)
    expect(api.poll).toHaveBeenLastCalledWith('one', true, accept)
    expect(emit).toHaveBeenCalledWith('bound')
    expect(emit).toHaveBeenCalledTimes(1)
  })
})
