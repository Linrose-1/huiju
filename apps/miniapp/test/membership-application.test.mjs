import { spaceDependency } from './space-fixture.mjs'
import * as avatarArea from './avatar-area-fixture.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { URL } from 'node:url'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const { reactive, ref, effectScope } = require('vue')

const routes = {
  activity: '/pages/activity/index',
  mine: '/pages/mine/index',
  membershipOrganizations: '/pages/community/organizations',
  membershipApply: '/pages/community/apply',
}

function compile(path, exported, deps, globals = {}) {
  const file = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  const source = path.endsWith('.vue') ? file.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1] : file
  const code = ts.transpileModule(source + (exported ? `\nexport { ${exported} };` : ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const out = {}
  new Function('require', 'exports', ...Object.keys(globals), code)(
    name => (name in deps ? deps[name] : name.endsWith('.vue') ? {} : require(name)),
    out,
    ...Object.values(globals),
  )
  return out
}

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('GatherMembershipNote goes directly to target organization apply page and preserves returning to activity browse', () => {
  const navigations = [], switched = []
  const noteWithDefault = compile(
    'components/business/GatherMembershipNote.vue',
    'applyMembership,browseGatherings',
    { '@/services/navigation': { routes, navigate: url => navigations.push(url) } },
    {
      uni: { switchTab: options => switched.push(options.url) },
      defineProps: () => ({}),
      withDefaults: (_props, defaults) => defaults,
    },
  )
  noteWithDefault.applyMembership()
  assert.deepEqual(navigations, ['/pages/community/apply?communityId=xuejia'])
  noteWithDefault.browseGatherings()
  assert.deepEqual(switched, ['/pages/activity/index'])

  const noteWithoutTarget = compile(
    'components/business/GatherMembershipNote.vue',
    'applyMembership',
    { '@/services/navigation': { routes, navigate: url => navigations.push(url) } },
    {
      uni: { switchTab() {} },
      defineProps: () => ({ communityId: '' }),
      withDefaults: props => props,
    },
  )
  noteWithoutTarget.applyMembership()
  assert.equal(navigations.at(-1), '/pages/community/organizations')
})

test('我世界旧链接仅在携带明确组织时直达一次，普通入口由我的社群选择组织', async t => {
  const session = reactive({ token: 'tok', epoch: 0, member: { id: 'm1', profileComplete: false } })
  const navigations = [], hooks = {}
  const deps = {
    '@/services/space-context': spaceDependency('./space-context', session),
    '@/services/avatar-area': avatarArea,
    '@/components/business/AvatarActions.vue': {},
    '@/services/platform-brand': { defaultBrandName: '有聚点', usePlatformBrand: () => ref({ visible: false, displayName: '有聚点', tabNames: { mine: '我世界' }, partners: [] }) },
    '@dcloudio/uni-app': Object.fromEntries(['onLoad', 'onShow', 'onHide', 'onUnload'].map(k => [k, fn => { hooks[k] = fn }])),
    '@/stores/session': { useSessionStore: () => session },
    '@/services/api': {
      api: {
        advertisingBackground: async () => ({ imageUrl: '' }),
      },
      errorMessage: e => e.message,
    },
    '@/services/presentation': { chinaParts: () => null },
    '@/services/api/environment': { mediaUrl: v => v, LOCAL_TEST: false },
    '@/services/navigation': { routes, navigate: url => navigations.push(url), loginPage() {}, requireProfile: async () => true },
    '@/services/wechat': { bootstrapIdentity: async () => {}, switchLocalTestActor: async () => {}, getLocalTestActor: () => ({ label: '' }), localTestActors: [] },
  }
  let pageOptions = {}
  const scope = effectScope()
  let mine
  scope.run(() => {
    mine = compile('pages/mine/index.vue', 'load', deps, {
      uni: {},
      getCurrentPages: () => [{ route: 'pages/mine/index', options: pageOptions }],
    })
  })
  t.after(() => scope.stop())

  hooks.onShow()
  await setImmediate()
  assert.deepEqual(navigations, [])
  const spaces = readFileSync(new URL('../src/pages/community/spaces.vue', import.meta.url), 'utf8')
  assert.match(spaces, /<view class="wide entry"[^>]*@click="navigate\(routes\.membershipOrganizations\)"[\s\S]*?class="hd">选择组织申请在册会员<\/view>/)

  // Explicit context communityId -> goes straight to that target
  pageOptions = { communityId: 'ctx-org' }
  await mine.load()
  await mine.load()
  assert.deepEqual(navigations, ['/pages/community/apply?communityId=ctx-org'])
})

test('Organizations page paginates, retains loaded rows on append failure, retries, and preserves list when returning', async t => {
  const session = reactive({ token: 'tok', epoch: 0 })
  const navigations = [], hooks = {}, calls = []
  const deps = {
    '@dcloudio/uni-app': Object.fromEntries(['onShow', 'onHide', 'onUnload', 'onReachBottom', 'onPullDownRefresh'].map(k => [k, fn => { hooks[k] = fn }])),
    '@/stores/session': { useSessionStore: () => session },
    '@/services/api': {
      api: {
        applicationOrganizations: query => { const d = deferred(); calls.push({ query, ...d }); return d.promise },
      },
      errorMessage: e => e.message,
    },
    '@/services/navigation': { routes, navigate: url => navigations.push(url) },
    '@/services/wechat': { bootstrapIdentity: async () => {} },
  }
  const scope = effectScope()
  let page
  scope.run(() => {
    page = compile('pages/community/organizations.vue', 'items,hasMore,ready,error,moreError,load,chooseOrganization', deps, {
      uni: { stopPullDownRefresh() {} },
    })
  })
  t.after(() => scope.stop())

  hooks.onShow()
  await setImmediate()
  calls[0].resolve({ items: [{ communityId: 'org-1', communityName: '园区商友会' }], hasMore: true })
  await setImmediate()
  assert.equal(page.items.value.length, 1)
  assert.equal(page.hasMore.value, true)

  // Append fails -> keeps org-1 and exposes retry state
  hooks.onReachBottom()
  await setImmediate()
  calls[1].reject(new Error('分页加载失败'))
  await setImmediate()
  assert.equal(page.items.value.length, 1)
  assert.equal(page.moreError.value, '分页加载失败')

  // Explicit retry loads page 2
  const retry = page.load(true)
  await setImmediate()
  calls[2].resolve({ items: [{ communityId: 'org-2', communityName: '企业交流社' }], hasMore: false })
  await retry
  assert.deepEqual(page.items.value.map(item => item.communityId), ['org-1', 'org-2'])
  assert.equal(page.hasMore.value, false)

  // Selecting an organization navigates to apply page; returning (hide -> show) keeps existing list
  page.chooseOrganization(page.items.value[0])
  assert.deepEqual(navigations, ['/pages/community/apply?communityId=org-1'])
  hooks.onHide()
  hooks.onShow()
  await setImmediate()
  assert.equal(calls.length, 3)
  assert.equal(page.items.value.length, 2)
})

test('organization payment QR downloader and voucher picker validate constraints, memory-only draft, and session isolation', async () => {
  const session = reactive({ token: 'tok-a', epoch: 0 })
  const downloads = [], choices = [], reads = [], storageWrites = []
  const service = compile(
    'services/wechat/organization-qr.ts',
    'downloadOrganizationPaymentQr,chooseMembershipVoucher,stageMembershipVoucher,readMembershipVoucher,clearMembershipVoucher',
    {
      '@/services/api': { ApiError: class extends Error { constructor(code, message) { super(message); this.code = code } } },
      '@/services/api/environment': { API_BASE_URL: 'http://127.0.0.1:3012/api/v1' },
      '@/stores/session': { useSessionStore: () => session },
    },
    {
      uni: {
        downloadFile: opts => downloads.push(opts),
        chooseImage: opts => choices.push(opts),
        getFileSystemManager: () => ({ readFile: opts => reads.push(opts) }),
        setStorageSync: (...args) => storageWrites.push(args),
      },
    },
  )

  for (const invalid of [
    'https://evil.example/api/v1/membership-application/organizations/org-a/payment-qr',
    '/api/v1/members/00112233-4455-6677-8899-aabbccddeeff/wechat-qr',
    '/api/v1/membership-application/organizations/org-b/payment-qr',
    '/api/v1/membership-application/organizations/org-a/../org-b/payment-qr',
  ]) {
    await assert.rejects(service.downloadOrganizationPaymentQr(invalid, 'org-a'), /无效/)
  }
  assert.equal(downloads.length, 0)

  const validUrl = '/api/v1/membership-application/organizations/org-a/payment-qr'
  const dl = service.downloadOrganizationPaymentQr(validUrl, 'org-a')
  assert.equal(downloads[0].url, 'http://127.0.0.1:3012' + validUrl)
  assert.deepEqual(downloads[0].header, { Authorization: 'Bearer tok-a' })
  downloads[0].success({ statusCode: 200, tempFilePath: '/tmp/org-a-qr.png' })
  assert.equal(await dl, '/tmp/org-a-qr.png')

  const stale = service.downloadOrganizationPaymentQr(validUrl, 'org-a')
  session.epoch++
  downloads[1].success({ statusCode: 200, tempFilePath: '/tmp/stale-qr.png' })
  await assert.rejects(stale, /身份已变更/)

  // Voucher picker: cancel is quiet, rejects non-PNG/JPG and >2MB, accepts PNG/JPG, never touches persistent storage
  const cancelled = service.chooseMembershipVoucher()
  choices[0].fail({ errMsg: 'chooseImage:fail cancel' })
  assert.equal(await cancelled, null)
  assert.equal(reads.length, 0)

  for (const [data, expected] of [['GIF89a', /PNG 或 JPG/], ['iVBOR' + 'A'.repeat(2796200), /2 MB/]]) {
    const picked = service.chooseMembershipVoucher()
    choices.at(-1).success({ tempFilePaths: ['/tmp/bad'] })
    await setImmediate()
    reads.at(-1).success({ data })
    await assert.rejects(picked, expected)
  }

  for (const [data, mimeType] of [['iVBORvoucher', 'image/png'], ['/9j/voucher', 'image/jpeg']]) {
    const picked = service.chooseMembershipVoucher()
    choices.at(-1).success({ tempFilePaths: ['/tmp/ok'] })
    await setImmediate()
    reads.at(-1).success({ data })
    assert.deepEqual(await picked, { previewPath: '/tmp/ok', base64: data, mimeType })
  }

  // Changing account during image read discards voucher
  const switched = service.chooseMembershipVoucher()
  choices.at(-1).success({ tempFilePaths: ['/tmp/old'] })
  await setImmediate()
  session.epoch++
  reads.at(-1).success({ data: 'iVBORvoucher' })
  await assert.rejects(switched, /身份已变更/)

  // Memory-only draft is scoped by owner, epoch, and communityId and never writes uni storage
  const draft = { previewPath: '/tmp/v.png', base64: 'iVBORvoucher', mimeType: 'image/png' }
  service.stageMembershipVoucher('member-a', 2, 'org-a', draft)
  assert.deepEqual(service.readMembershipVoucher('member-a', 2, 'org-a'), draft)
  assert.equal(service.readMembershipVoucher('member-a', 2, 'org-b'), null)
  assert.equal(service.readMembershipVoucher('member-b', 2, 'org-a'), null)
  assert.equal(service.readMembershipVoucher('member-a', 2, 'org-a'), null)
  assert.equal(storageWrites.length, 0)
})

function makeApplyHarness(t, overrides = {}) {
  const session = reactive({ token: 'tok-a', epoch: 0, member: { id: 'member-a', profileComplete: true } })
  const hooks = {}, statusCalls = [], orgCalls = [], submitCalls = [], qrCalls = [], previews = [], pickCalls = []
  let staged = null
  const deps = {
    '@dcloudio/uni-app': Object.fromEntries(['onLoad', 'onShow', 'onHide', 'onUnload', 'onPullDownRefresh'].map(k => [k, fn => { hooks[k] = fn }])),
    '@/stores/session': { useSessionStore: () => session },
    '@/services/api': {
      api: {
        membershipApplication: id => { const d = deferred(); statusCalls.push({ id, ...d }); return d.promise },
        applicationOrganization: id => { const d = deferred(); orgCalls.push({ id, ...d }); return d.promise },
        submitMembershipApplication: (id, input) => { const d = deferred(); submitCalls.push({ id, input, ...d }); return d.promise },
      },
      errorMessage: e => e.message,
    },
    '@/services/navigation': { routes, navigate() {} },
    '@/services/wechat': { bootstrapIdentity: async () => {} },
    '@/services/wechat/organization-qr': {
      downloadOrganizationPaymentQr: (url, communityId) => { const d = deferred(); qrCalls.push({ url, communityId, ...d }); return d.promise },
      chooseMembershipVoucher: () => { const d = deferred(); pickCalls.push(d); return d.promise },
      stageMembershipVoucher: (owner, epoch, communityId, voucher) => { staged = { owner, epoch, communityId, voucher } },
      readMembershipVoucher: (owner, epoch, communityId) => (
        staged && staged.owner === owner && staged.epoch === epoch && staged.communityId === communityId ? staged.voucher : null
      ),
      clearMembershipVoucher: communityId => {
        if (!staged) return
        if (communityId === undefined || staged.communityId === communityId) staged = null
      },
    },
    ...overrides,
  }
  const scope = effectScope()
  let page
  scope.run(() => {
    page = compile(
      'pages/community/apply.vue',
      'communityId,detail,application,rejection,completeProfile,currentApplication,showFreeSubmission,showPaidSubmission,showSubmissionFooter,canSubmit,pendingStatusTag,pendingStatusCopy,amountLabel,loading,error,qrPath,qrLoading,qrError,voucher,pickingVoucher,voucherError,submitting,submitError,load,retryQr,previewQr,selectVoucher,previewVoucher,submitApplication',
      deps,
      {
        uni: {
          stopPullDownRefresh() {},
          previewImage: opts => { previews.push(opts); opts.complete?.() },
          showToast() {},
        },
      },
    )
  })
  t.after(() => scope.stop())
  return { session, hooks, statusCalls, orgCalls, submitCalls, qrCalls, previews, pickCalls, page }
}

test('资料未完善时仍能看关联组织说明，申请前先完善资料并保留目标组织',async t=>{
  const started=[]
  const {page,session,hooks,statusCalls,orgCalls,submitCalls,pickCalls}=makeApplyHarness(t,{
    '@/services/navigation':{routes,loginPage:url=>started.push(url)},
  })
  session.member.profileComplete=false
  hooks.onLoad({communityId:'org'})
  hooks.onShow()
  await setImmediate()
  statusCalls[0].resolve({application:null})
  await setImmediate()
  orgCalls[0].resolve({communityId:'org',communityName:'组织',fee:{mode:'paid',amountCents:100}})
  await setImmediate()
  assert.equal(page.detail.value.communityName,'组织')
  await page.selectVoucher()
  await page.submitApplication()
  assert.equal(pickCalls.length,0)
  assert.equal(submitCalls.length,0)
  page.completeProfile()
  assert.deepEqual(started,['/pages/community/apply?communityId=org'])
})
test('未通过只显示本人的原因，主动重提携带原申请编号，收费重提须另选凭证',async t=>{
  for(const mode of ['free','paid']){
    const {page,hooks,statusCalls,orgCalls,submitCalls,pickCalls}=makeApplyHarness(t)
    hooks.onLoad({communityId:'org'})
    hooks.onShow()
    await setImmediate()
    statusCalls[0].resolve({application:null,rejection:{id:'round1',communityId:'org',reason:'请核对资料'}})
    await setImmediate()
    orgCalls[0].resolve({communityId:'org',communityName:'社群',fee:{mode,amountCents:100,paymentQrUrl:null}})
    await setImmediate()
    assert.equal(page.rejection.value.reason,'请核对资料')
    const payload={reapplyAfterId:'round1'}
    if(mode==='paid'){
      await page.submitApplication()
      assert.equal(submitCalls.length,0)
      const pick=page.selectVoucher()
      Object.assign(payload,{mimeType:'image/png',base64:'iVBORtwo'})
      pickCalls[0].resolve({previewPath:'/tmp/2.png',mimeType:payload.mimeType,base64:payload.base64})
      await pick
    }
    const request=page.submitApplication()
    assert.deepEqual(submitCalls[0].input,payload)
    submitCalls[0].resolve({application:{id:'next',communityId:'org',mode,status:'pending_review'}})
    await request
    assert.equal(page.rejection.value,undefined)
    assert.equal(page.application.value.status,'pending_review')
    assert.equal(page.canSubmit.value,false)
  }
})
test('拒绝跨组织的未通过原因或不完整状态，不显示申请表',async t=>{
  for(const result of [{application:null,rejection:{id:'x',communityId:'other',reason:'其他社群'}},{},{application:{status:'unknown',communityId:'org'}}]){
    const {page,hooks,statusCalls,orgCalls}=makeApplyHarness(t)
    hooks.onLoad({communityId:'org'})
    hooks.onShow()
    await setImmediate()
    statusCalls[0].resolve(result)
    await setImmediate()
    assert.equal(orgCalls.length,0)
    assert.equal(page.rejection.value,undefined)
    assert.match(page.error.value,/申请状态/)
    assert.equal(page.canSubmit.value,false)
  }
})
test('线下缴费无需收款码，刷新说明可获取新码并保留同一申请的凭证', async t => {
  const source = readFileSync(new URL('../src/pages/community/apply.vue', import.meta.url), 'utf8')
  assert.match(source, /v-if="currentDetail\.fee\.paymentQrUrl"\s+class="qr-box"[\s\S]*?@click="retryQr"/)
  assert.match(source, /v-if="!currentDetail\.fee\.paymentQrUrl"[^>]+@click="refreshInstructions"[^>]*>\s*刷新缴费说明/)
  const { hooks, statusCalls, orgCalls, qrCalls, pickCalls, page } = makeApplyHarness(t)
  const communityId = 'lakeside'
  const org = { communityId, communityName: '湖畔创享会' }
  const fee = { mode: 'paid', amountCents: 15000, offlineInstructions: '向秘书处缴费\n请备注姓名', paymentQrUrl: null }
  hooks.onLoad({ communityId })
  hooks.onShow()
  await setImmediate()
  statusCalls[0].resolve({ application: null })
  await setImmediate()
  orgCalls[0].resolve({ ...org, fee })
  await setImmediate()
  page.retryQr()
  assert.equal(qrCalls.length, 0)
  assert.equal(page.qrError.value, '')
  assert.equal(page.detail.value.fee.offlineInstructions, fee.offlineInstructions)
  assert.equal(page.canSubmit.value, false)
  const pick = page.selectVoucher()
  hooks.onPullDownRefresh()
  assert.equal(page.pickingVoucher.value, true)
  pickCalls[0].resolve({ previewPath: '/tmp/v.png', mimeType: 'image/png', base64: 'iVBORone' })
  await pick
  assert.equal(page.canSubmit.value, true)

  hooks.onPullDownRefresh()
  hooks.onPullDownRefresh()
  await setImmediate()
  assert.equal(statusCalls.length, 2)
  statusCalls[1].resolve({ application: null })
  await setImmediate()
  const paymentQrUrl = '/api/v1/membership-application/organizations/lakeside/payment-qr'
  orgCalls[1].resolve({ ...org, fee: { ...fee, paymentQrUrl } })
  await setImmediate()
  assert.equal(qrCalls.length, 1)
  assert.equal(qrCalls[0].url, paymentQrUrl)
  assert.equal(qrCalls[0].communityId, communityId)
  qrCalls[0].resolve('/tmp/qr.png')
  await setImmediate()
  assert.equal(page.qrPath.value, '/tmp/qr.png')
  assert.equal(page.voucher.value.previewPath, '/tmp/v.png')
  assert.equal(page.canSubmit.value, true)
})

test('Apply page renders free, paid, and unconfigured states and never leaks previous organization data or QR across switches or retries', async t => {
  const { hooks, statusCalls, orgCalls, qrCalls, previews, page } = makeApplyHarness(t)

  // 1. Paid organization reads status first (null), then loads amount, instructions, and QR; QR failure retries cleanly
  hooks.onLoad({ communityId: 'paid-org' })
  hooks.onShow()
  await setImmediate()
  assert.equal(statusCalls.length, 1)
  assert.equal(orgCalls.length, 0)
  statusCalls[0].resolve({ application: null })
  await setImmediate()
  assert.equal(orgCalls.length, 1)
  orgCalls[0].resolve({
    communityId: 'paid-org',
    communityName: '企业交流社',
    fee: {
      mode: 'paid',
      amountCents: 30000,
      offlineInstructions: '转账备注姓名后联系管理员',
      paymentQrUrl: '/api/v1/membership-application/organizations/paid-org/payment-qr',
    },
  })
  await setImmediate()
  assert.equal(page.detail.value.communityName, '企业交流社')
  assert.equal(page.amountLabel.value, '¥300.00')
  assert.equal(page.showPaidSubmission.value, true)
  assert.equal(page.canSubmit.value, false)
  assert.equal(page.qrLoading.value, true)
  qrCalls[0].reject(new Error('二维码读取超时'))
  await setImmediate()
  assert.equal(page.qrPath.value, '')
  assert.equal(page.qrError.value, '二维码读取超时')

  page.retryQr()
  await setImmediate()
  qrCalls[1].resolve('/tmp/paid-org.png')
  await setImmediate()
  assert.equal(page.qrPath.value, '/tmp/paid-org.png')
  assert.equal(page.qrError.value, '')
  page.previewQr()
  assert.equal(previews.length, 1)
  assert.deepEqual(previews[0].urls, ['/tmp/paid-org.png'])
  // Simulate returning from native previewImage before navigating away
  hooks.onHide()
  hooks.onShow()
  await setImmediate()

  // 2. Switching to free organization enables direct submission without QR/voucher and clears previous QR
  hooks.onHide()
  assert.equal(page.qrPath.value, '')
  hooks.onLoad({ communityId: 'free-org' })
  assert.equal(page.detail.value, null)
  hooks.onShow()
  await setImmediate()
  statusCalls[1].resolve({ application: null })
  await setImmediate()
  orgCalls[1].resolve({
    communityId: 'free-org',
    communityName: '园区商友会',
    fee: { mode: 'free', amountCents: 0, offlineInstructions: null, paymentQrUrl: null },
  })
  await setImmediate()
  assert.equal(page.detail.value.communityName, '园区商友会')
  assert.equal(page.detail.value.fee.mode, 'free')
  assert.equal(page.showFreeSubmission.value, true)
  assert.equal(page.showPaidSubmission.value, false)
  assert.equal(page.showSubmissionFooter.value, true)
  assert.equal(page.canSubmit.value, true)
  assert.equal(page.qrPath.value, '')
  assert.equal(qrCalls.length, 2)

  // 3. Unconfigured organization (fee: null) hides submission controls and does not claim free
  hooks.onLoad({ communityId: 'xuejia' })
  hooks.onShow()
  await setImmediate()
  statusCalls[2].resolve({ application: null })
  await setImmediate()
  orgCalls[2].resolve({ communityId: 'xuejia', communityName: '学加社群', fee: null })
  await setImmediate()
  assert.equal(page.detail.value.communityName, '学加社群')
  assert.equal(page.detail.value.fee, null)
  assert.equal(page.showFreeSubmission.value, false)
  assert.equal(page.showPaidSubmission.value, false)
  assert.equal(page.showSubmissionFooter.value, false)
  assert.equal(page.canSubmit.value, false)

  // 4. Reload status failure clears old data and never fabricates status
  const failedReload = page.load()
  assert.equal(page.detail.value, null)
  await setImmediate()
  statusCalls[3].reject(new Error('申请状态读取失败'))
  await failedReload
  assert.equal(page.detail.value, null)
  assert.equal(page.application.value, null)
  assert.equal(page.error.value, '申请状态读取失败')
})

test('Paid application supports voucher preview/replace, retry after failed submit, pending_review, and approved without calling org detail', async t => {
  const { hooks, statusCalls, orgCalls, submitCalls, pickCalls, previews, page, session } = makeApplyHarness(t)

  // Approved application returns immediately from GET /application without calling GET /organizations/:id (which may 404)
  hooks.onLoad({ communityId: 'paid-org' })
  hooks.onShow()
  await setImmediate()
  statusCalls[0].resolve({
    application: { id: 'app-approved', communityId: 'paid-org', communityName: '企业交流社', status: 'approved' },
  })
  await setImmediate()
  assert.equal(orgCalls.length, 0)
  assert.equal(page.currentApplication.value.status, 'approved')
  assert.equal(page.showPaidSubmission.value, false)
  assert.equal(page.canSubmit.value, false)

  // Fresh unpaid application: choose voucher -> preview -> replace -> fail submit (keeps voucher) -> retry submit -> pending_review
  hooks.onLoad({ communityId: 'org-paid-2' })
  hooks.onShow()
  await setImmediate()
  statusCalls[1].resolve({ application: null })
  await setImmediate()
  orgCalls[0].resolve({
    communityId: 'org-paid-2',
    communityName: '产业研习社',
    fee: { mode: 'paid', amountCents: 19900, offlineInstructions: '扫码缴费', paymentQrUrl: null },
  })
  await setImmediate()
  assert.equal(page.showPaidSubmission.value, true)
  assert.equal(page.canSubmit.value, false)

  // Select first voucher with Android native album order: onHide -> choose/read resolves -> onShow
  const firstPick = page.selectVoucher()
  hooks.onHide()
  pickCalls[0].resolve({ previewPath: '/tmp/v1.png', base64: 'iVBORone', mimeType: 'image/png' })
  await firstPick
  assert.equal(page.voucher.value.previewPath, '/tmp/v1.png')
  assert.equal(page.canSubmit.value, true)
  hooks.onShow()
  await setImmediate()
  assert.equal(statusCalls.length, 2)
  assert.equal(page.voucher.value.previewPath, '/tmp/v1.png')
  assert.equal(page.canSubmit.value, true)

  // Previewing voucher with native onHide -> onShow does not clear voucher or reload
  page.previewVoucher()
  assert.deepEqual(previews.at(-1).urls, ['/tmp/v1.png'])
  hooks.onHide()
  hooks.onShow()
  await setImmediate()
  assert.equal(statusCalls.length, 2)
  assert.equal(page.voucher.value.previewPath, '/tmp/v1.png')

  // Replace voucher
  const secondPick = page.selectVoucher()
  hooks.onHide()
  pickCalls[1].resolve({ previewPath: '/tmp/v2.jpg', base64: '/9j/two', mimeType: 'image/jpeg' })
  await secondPick
  hooks.onShow()
  assert.equal(page.voucher.value.previewPath, '/tmp/v2.jpg')

  // First submit fails: button disabled while submitting, voucher preserved for retry
  const firstSubmit = page.submitApplication()
  assert.equal(page.submitting.value, true)
  assert.equal(page.canSubmit.value, false)
  await page.submitApplication()
  assert.equal(submitCalls.length, 1)
  assert.deepEqual(submitCalls[0].input, { mimeType: 'image/jpeg', base64: '/9j/two' })
  submitCalls[0].reject(new Error('网络中断，请重试'))
  await firstSubmit
  assert.equal(page.submitting.value, false)
  assert.equal(page.submitError.value, '网络中断，请重试')
  assert.equal(page.voucher.value.previewPath, '/tmp/v2.jpg')
  assert.equal(page.canSubmit.value, true)

  // Retry succeeds -> switches to pending_review (paid -> 待核对) and clears voucher
  const retrySubmit = page.submitApplication()
  submitCalls[1].resolve({
    application: { id: 'app-1', communityId: 'org-paid-2', communityName: '产业研习社', mode: 'paid', status: 'pending_review', amountCents: 20750 },
  })
  await retrySubmit
  assert.equal(page.currentApplication.value.status, 'pending_review')
  assert.equal(page.pendingStatusTag.value, '待核对')
  assert.match(page.pendingStatusCopy.value, /核对/)
  assert.match(page.pendingStatusCopy.value, /207\.50.*线下/)
  assert.equal(page.voucher.value, null)
  assert.equal(page.showPaidSubmission.value, false)
  assert.equal(page.showSubmissionFooter.value, false)

  // Pull-to-refresh on the staying pending_review page reloads status and transitions cleanly to approved
  hooks.onPullDownRefresh()
  await setImmediate()
  assert.equal(statusCalls.length, 3)
  statusCalls[2].resolve({
    application: { id: 'app-1', communityId: 'org-paid-2', communityName: '产业研习社', mode: 'paid', status: 'approved' },
  })
  await setImmediate()
  assert.equal(page.currentApplication.value.status, 'approved')
  assert.equal(orgCalls.length, 1)

  // Switching identity clears status and reloads for the new account
  session.token = 'tok-b'
  session.epoch++
  session.member = { id: 'member-b' }
  await setImmediate()
  assert.equal(page.currentApplication.value, null)
  assert.equal(statusCalls.length, 4)
})

test('Free application submits empty object without voucher, deduplicates, retries on failure, shows 待审核 and approved on refresh, and isolates org/session switches', async t => {
  const { hooks, statusCalls, orgCalls, submitCalls, page, session } = makeApplyHarness(t)

  hooks.onLoad({ communityId: 'free-org' })
  hooks.onShow()
  await setImmediate()
  statusCalls[0].resolve({ application: null })
  await setImmediate()
  orgCalls[0].resolve({
    communityId: 'free-org',
    communityName: '园区商友会',
    fee: { mode: 'free', amountCents: 0, offlineInstructions: null, paymentQrUrl: null },
  })
  await setImmediate()
  assert.equal(page.showFreeSubmission.value, true)
  assert.equal(page.showPaidSubmission.value, false)
  assert.equal(page.canSubmit.value, true)

  // First submit fails: disables button and blocks duplicate tap; error stays retryable
  const firstSubmit = page.submitApplication()
  assert.equal(page.submitting.value, true)
  assert.equal(page.canSubmit.value, false)
  await page.submitApplication()
  assert.equal(submitCalls.length, 1)
  assert.deepEqual(submitCalls[0].input, {})
  submitCalls[0].reject(new Error('服务繁忙，请稍后重试'))
  await firstSubmit
  assert.equal(page.submitting.value, false)
  assert.equal(page.submitError.value, '服务繁忙，请稍后重试')
  assert.equal(page.canSubmit.value, true)

  // Retry succeeds -> 待审核
  const retrySubmit = page.submitApplication()
  submitCalls[1].resolve({
    application: { id: 'free-app-1', communityId: 'free-org', communityName: '园区商友会', mode: 'free', status: 'pending_review' },
  })
  await retrySubmit
  assert.equal(page.currentApplication.value.status, 'pending_review')
  assert.equal(page.pendingStatusTag.value, '待审核')
  assert.match(page.pendingStatusCopy.value, /审核/)
  assert.equal(page.showSubmissionFooter.value, false)

  // Reloading keeps 待审核
  hooks.onShow()
  await setImmediate()
  statusCalls[1].resolve({
    application: { id: 'free-app-1', communityId: 'free-org', communityName: '园区商友会', mode: 'free', status: 'pending_review' },
  })
  await setImmediate()
  assert.equal(page.pendingStatusTag.value, '待审核')
  assert.equal(orgCalls.length, 1)

  // Admin approves -> pull-to-refresh transitions to approved without calling org detail
  hooks.onPullDownRefresh()
  await setImmediate()
  statusCalls[2].resolve({
    application: { id: 'free-app-1', communityId: 'free-org', communityName: '园区商友会', mode: 'free', status: 'approved' },
  })
  await setImmediate()
  assert.equal(page.currentApplication.value.status, 'approved')
  assert.equal(orgCalls.length, 1)

  // Switching organization immediately clears previous application so it never leaks
  hooks.onLoad({ communityId: 'other-org' })
  assert.equal(page.currentApplication.value, null)
  hooks.onShow()
  await setImmediate()
  statusCalls[3].resolve({ application: null })
  await setImmediate()
  orgCalls[1].resolve({
    communityId: 'other-org',
    communityName: '其他组织',
    fee: null,
  })
  await setImmediate()
  assert.equal(page.currentApplication.value, null)
  assert.equal(page.showSubmissionFooter.value, false)

  // Switching identity clears state and reloads for the new account
  session.token = 'tok-c'
  session.epoch++
  session.member = { id: 'member-c' }
  await setImmediate()
  assert.equal(page.currentApplication.value, null)
  assert.equal(statusCalls.length, 5)
})

test('Unloading or switching organization/session while native album is open discards late voucher callback', async t => {
  for (const mode of ['unload', 'switch-org', 'switch-session']) {
    const { hooks, statusCalls, orgCalls, pickCalls, page, session } = makeApplyHarness(t)
    hooks.onLoad({ communityId: 'org-a' })
    hooks.onShow()
    await setImmediate()
    statusCalls[0].resolve({ application: null })
    await setImmediate()
    orgCalls[0].resolve({
      communityId: 'org-a',
      communityName: '甲组织',
      fee: { mode: 'paid', amountCents: 10000, offlineInstructions: null, paymentQrUrl: null },
    })
    await setImmediate()

    const pendingPick = page.selectVoucher()
    hooks.onHide()
    if (mode === 'unload') hooks.onUnload()
    else if (mode === 'switch-org') hooks.onLoad({ communityId: 'org-b' })
    else { session.token = 'tok-b'; session.epoch++ }

    pickCalls[0].resolve({ previewPath: '/tmp/late.png', base64: 'iVBORlate', mimeType: 'image/png' })
    await pendingPick
    assert.equal(page.voucher.value, null)
  }
})

test('pages.json registers organization selector and apply routes with exact native titles', () => {
  const config = JSON.parse(readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8'))
  const communityPkg = config.subPackages.find(pkg => pkg.root === 'pages/community')
  assert.ok(communityPkg)
  const orgPage = communityPkg.pages.find(p => p.path === 'organizations')
  const applyPage = communityPkg.pages.find(p => p.path === 'apply')
  assert.equal(orgPage?.style?.navigationBarTitleText, '选择组织')
  assert.equal(applyPage?.style?.navigationBarTitleText, '会员认定')
})
