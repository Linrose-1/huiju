import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import * as vue from 'vue'
import ts from 'typescript'

const id = n => 'c' + String(n).padStart(24, '0')
const scene = 'i' + '2'.repeat(24)
const space = n => ({ id: id(n), name: '商会' + n, mode: 'open', registered: false, titles: [], titleNames: [] })
const row = { ...space(1), version: 5, joined: false, join: 'review', state: 'none', canInvite: false, canLeave: false }
const fields = {
  spaces: 'groups,rows,more,error,loaded,search,query,submitSearch,total,enter,empty,manageSubtitle,officeError,loadOffice',
  discover: 'mine,rows,query,code,change,viewApplication,previewInvite',
  join: 'info,space,action,status,steps,pending,load,exited,error,invite,copyCode,closeInvite,inviting,openApplications,membershipState,membershipEntry',
}

function setup(name, api, options = {}) {
  if (name === 'spaces') {
    api.offices ??= async () => ({ items: [], hasMore: false })
    api.communityAccess ??= async () => ({ canViewRoster: false })
    api.openings ??= async () => ({ items: [], enabled: false })
  }
  if (name === 'join') api.membershipApplication ??= async () => ({ application: null })
  const hooks = {}, paths = [], messages = [], scroll = [], copied = []
  const session = vue.reactive({ epoch: 1, member: { id: 'me' } })
  const active = vue.ref(space(2))
  const uni = {
    stopPullDownRefresh() {},
    hideShareMenu() {},
    pageScrollTo: data => scroll.push(data.scrollTop),
    showToast: data => messages.push(data.title),
    showModal: data => data.success({ confirm: !!options.confirm }),
    setClipboardData: data => copied.push(data.data),
    navigateBack: () => paths.push('back'),
    switchTab: data => {
      if (options.failSwitch) data.fail()
      else paths.push(data.url)
      data.complete?.()
    },
  }
  const deps = {
    vue,
    '@dcloudio/uni-app': new Proxy({}, { get: (_, name) => fn => (hooks[name] ??= []).push(fn) }),
    '@/services/api': { api, ApiError: Error, errorMessage: e => e.message },
    '@/services/navigation': {
      requireProfile: async () => options.authorized !== false, navigate: url => paths.push(url),
      routes: { spaces: '/groups', joinGroup: '/detail', discoverGroups: '/discover', membershipApply: '/apply', circle: '/circle' },
    },
    '@/stores/session': { useSessionStore: () => session },
    '@/services/space-context': { activeSpace: active, selectSpace: next => { active.value = next } },
  }
  function compile(path, extra = '') {
    const src = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
    const script = path.endsWith('.vue') ? src.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1] : src
    const code = ts.transpileModule(script + extra, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    const result = {}
    new Function('exports', 'require', 'uni', 'getCurrentPages', code)(result, dep => deps[dep], uni, () => [{ route: 'discover' }, {}])
    return result
  }
  deps['@/components/business/space-icon'] = compile('components/business/space-icon.ts')
  deps['./space-list'] = compile('pages/community/space-list.ts')
  const page = compile('pages/community/' + name + '.vue', '\nexport {' + fields[name] + '}')
  const fire = (name, value) => Promise.all((hooks[name] || []).map(fn => fn(value)))
  return { page, paths, messages, scroll, active, session, copied, fire }
}

test('社群详情下拉能看到刚通过的申请和最新主副职，不切换浏览社群或重复入群', async () => {
  let joined = false, pending = false, finish
  let titles = ['理事'], writes = 0, reads = 0
  const { page, fire, active } = setup('join', {
    previewJoin: async () => {
      reads++
      if (pending) await new Promise(resolve => { finish = resolve })
      return { ...row, joined, registered: joined, state: joined ? 'approved' : 'pending' }
    },
    space: async () => ({ ...space(1), registered: true, titleNames: titles }),
    confirmJoin: async () => { writes++ },
  })
  await fire('onLoad', { id: row.id })
  await page.load()
  assert.equal(page.pending.value, true)
  joined = true
  await fire('onPullDownRefresh')
  assert.equal(page.status.value, '正式在册会员')
  assert.deepEqual(page.space.value.titleNames, titles)
  titles = ['读书组长', '理事']
  pending = true
  const reload = fire('onPullDownRefresh')
  await setImmediate()
  await fire('onPullDownRefresh')
  assert.equal(reads, 3)
  finish()
  await reload
  assert.deepEqual(page.space.value.titleNames, titles)
  assert.equal(active.value.id, id(2))
  assert.equal(writes, 0)
})

test('社群详情名称和状态不套用全局固定高度的横幅', () => {
  const source = readFileSync(new URL('../src/pages/community/join.vue', import.meta.url), 'utf8')
  const header = source.match(/<view class="([^"]+)">\s*<image class="landscape"[\s\S]*?{{ status }}/)
  assert.ok(header)
  assert.match(header[0], /{{ info\.name }}/)
  assert.ok(!header[1].split(/\s+/).includes('hero'))
})

test('我的社群在搜索和空态之外提供管理入口，零加入也按单个社群的有效授权判断', async () => {
  const template = readFileSync(new URL('../src/pages/community/spaces.vue', import.meta.url), 'utf8').split('<template>')[1]
  const list = template.indexOf('class="surface entry-list"')
  const entry = template.indexOf('v-if="manageSubtitle"')
  const discover = template.indexOf('发现社群', list)
  assert.ok(list > template.indexOf('class="surface joined-list"') && entry > list && discover > entry)
  assert.match(template.slice(entry, discover), /@click="navigate\(routes\.communityManagement\)".*社群管理.*{{ manageSubtitle }}/s)
  let permissions = [['members.list'], ['board.entry']]
  const { page, fire, active } = setup('spaces', {
    spaces: async () => ({ items: [], total: 0, hasMore: false }),
    offices: async () => ({ items: permissions.map((permissions, i) => ({ communityId: id(i), permissions })) }),
  })
  active.value = undefined
  await fire('onShow')
  await setImmediate()
  assert.equal(page.empty.value, true)
  assert.equal(page.manageSubtitle.value, '处理社群工作')
  await fire('onHide')
  assert.equal(page.manageSubtitle.value, '')
  permissions = [['members.list', 'board.entry']]
  await fire('onShow')
  await setImmediate()
  assert.equal(page.manageSubtitle.value, '管会员、看数据')
  permissions = [[]]
  await fire('onPullDownRefresh')
  await setImmediate()
  assert.equal(page.manageSubtitle.value, '')
  assert.equal(page.officeError.value, false)
  assert.equal(active.value, undefined)
})

test('资料未完成不拉取管理授权，普通会员搜索与翻页不重复请求授权', async () => {
  let calls = 0
  const api = {
    spaces: async offset => ({ items: [space(offset + 2)], total: 2, hasMore: offset === 0 }),
    offices: async () => { calls++; return { items: [] } },
  }
  const guest = setup('spaces', api, { authorized: false })
  await guest.fire('onShow')
  assert.equal(calls, 0)
  const { page, fire } = setup('spaces', api)
  await fire('onShow')
  await fire('onReachBottom')
  assert.equal(page.groups.value.length, 2)
  page.search.value = '商会'
  page.submitSearch()
  await setImmediate()
  assert.equal(calls, 1)
  assert.equal(page.manageSubtitle.value, '')
  assert.equal(page.officeError.value, false)
})

test('已加入列表暂时不可用时，仍能看到单独核验通过的管理入口', async () => {
  const { page, fire } = setup('spaces', {
    spaces: async () => { throw new Error('暂时无法加载列表') },
    offices: async () => ({ items: [{ permissions: ['members.list'] }] }),
  })
  await fire('onShow')
  await setImmediate()
  assert.equal(page.error.value, '暂时无法加载列表')
  assert.equal(page.manageSubtitle.value, '处理社群工作')
  assert.equal(page.officeError.value, false)
})

test('管理授权失败可单独重试，换号或离页后旧授权和迟到错误均失效', async () => {
  let requests = 0, attempts = 0
  const granted = { items: [{ permissions: ['members.list', 'board.entry'] }] }
  const api = {
    spaces: async () => { requests++; return { items: [space(2)], total: 1, hasMore: false } },
    offices: async () => { attempts++; throw new Error('offline') },
  }
  const { page, fire, session, active } = setup('spaces', api)
  await fire('onShow')
  await setImmediate()
  assert.equal(page.officeError.value, true)
  assert.equal(page.manageSubtitle.value, '')
  assert.equal(page.groups.value.length, 1)
  page.search.value = '商会'
  page.submitSearch()
  await setImmediate()
  assert.equal(attempts, 1)
  assert.equal(page.officeError.value, true)
  api.offices = async () => granted
  await page.loadOffice()
  assert.equal(page.officeError.value, false)
  assert.equal(page.manageSubtitle.value, '管会员、看数据')
  assert.equal(requests, 2)
  assert.equal(active.value.id, id(2))
  session.epoch++
  assert.equal(page.manageSubtitle.value, '')

  let finish, fail
  api.offices = () => new Promise(resolve => { finish = resolve })
  await fire('onShow')
  session.member.id = 'other'
  finish(granted)
  await setImmediate()
  assert.equal(page.manageSubtitle.value, '')
  api.offices = () => new Promise((_, reject) => { fail = reject })
  await fire('onShow')
  await fire('onHide')
  fail(new Error('offline'))
  await setImmediate()
  assert.equal(page.officeError.value, false)
})

test('搜索在服务器过滤所有已加入社群，不把当前社群强行插入结果，迟到搜索不覆盖新条件', async () => {
  const requests = []
  const { page, fire, active } = setup('spaces', {
    spaces: (offset, query) => new Promise(resolve => requests.push({ offset, query, resolve })),
  })
  const initial = fire('onShow')
  await setImmediate()
  requests[0].resolve({ items: [space(2)], total: 90, hasMore: true })
  await initial
  assert.equal(page.total.value, 90)
  page.search.value = ' 商会6 '
  page.submitSearch()
  await setImmediate()
  page.search.value = '商会61'
  page.submitSearch()
  await setImmediate()
  assert.deepEqual(requests.map(item => [item.offset, item.query]), [[0, ''], [0, '商会6'], [0, '商会61']])
  requests[2].resolve({ items: [space(61)], total: 1, hasMore: false })
  requests[1].resolve({ items: [space(6)], total: 12, hasMore: false })
  await setImmediate()
  assert.equal(page.total.value, 1)
  assert.deepEqual(page.groups.value.map(s => s.id), [id(61)])
  assert.equal(active.value.id, id(2))
  await fire('onHide')
  assert.equal(page.groups.value.length, 0)
  assert.equal(page.query.value, '商会61')
})

test('详情返回批量核对已访问的两页并恢复滚动位置，换账号后清空搜索与原位置', async () => {
  const ranges = []
  const { page, fire, session, scroll } = setup('spaces', {
    spaces: async (offset, query, limit = 20) => {
      ranges.push([offset, query, limit])
      return { items: Array.from({ length: limit }, (_, i) => space(i + 1 + offset)), total: 65, hasMore: true }
    },
  })
  page.query.value = page.search.value = '商会'
  await fire('onShow')
  await fire('onReachBottom')
  await fire('onPageScroll', { scrollTop: 2030 })
  await fire('onHide')
  await fire('onShow')
  assert.deepEqual(ranges, [[0, '商会', 20], [20, '商会', 20], [0, '商会', 40]])
  assert.deepEqual(scroll, [2030])
  assert.equal(page.groups.value.length, 40)
  await fire('onPageScroll', { scrollTop: 2090 })
  await fire('onHide')
  session.member.id = 'other'
  await fire('onShow')
  assert.deepEqual(ranges.at(-1), [0, '', 20])
  assert.deepEqual(scroll, [2030])
})

test('申请页按状态进入正确入口，切换账号即时清除邀请码及旧申请', async () => {
  const application = { id: 'x', communityId: id(5), state: 'pending' }
  const { page, paths, fire, session } = setup('discover', {
    myRequests: async () => ({ items: [application], hasMore: false }),
  })
  await fire('onLoad', { tab: 'applications' })
  await fire('onShow')
  assert.equal(page.mine.value, true)
  page.viewApplication(page.rows.value[0])
  assert.deepEqual(paths, ['/detail?id=' + id(5) + '&from=applications'])
  page.code.value = scene
  session.epoch++
  assert.equal(page.code.value, '')
  assert.equal(page.rows.value.length, 0)
})

test('待审核不可进入或再次提交，从申请记录打开的详情可直接返回申请页', async () => {
  const calls = []
  const { page, fire, paths } = setup('join', {
    previewJoin: async () => ({ ...row, state: 'pending' }),
    membershipApplication: async () => calls.push('membership'),
    confirmJoin: async () => calls.push('confirm'),
    space: async () => calls.push('enter'),
  })
  await fire('onLoad', { id: row.id, from: 'applications' })
  await page.load()
  assert.equal(page.pending.value, true)
  assert.equal(page.status.value, '待审核')
  await page.action('join')
  await page.action('enter')
  assert.deepEqual(calls, [])
  page.openApplications()
  assert.deepEqual(paths, ['back'])
})

test('已通过记录进入详情时重新核对加入情况，过往审批不授予当前访问权', async () => {
  const discovery = setup('discover', {})
  discovery.page.viewApplication({ id: 'a1', communityId: row.id, state: 'approved' })
  assert.deepEqual(discovery.paths, ['/detail?id=' + row.id + '&from=applications'])
  const calls = []
  const { page, fire, paths } = setup('join', {
    previewJoin: async key => { calls.push(key); return { ...row, state: 'approved' } },
    space: async () => calls.push('space'),
  })
  await fire('onLoad', { id: row.id, from: 'applications' })
  await page.load()
  assert.equal(page.status.value, '未加入')
  await page.action('enter')
  assert.deepEqual(calls, [row.id])
  assert.deepEqual(paths, [])
})

test('仅限邀请没有有效邀请时禁止加入，有效邀请只预览，确认后为普通成员，申请在册带入目标群', async () => {
  const calls = []
  const { page, fire, paths, active } = setup('join', {
    previewJoin: async key => ({ ...row, join: 'invitation', invitation: key === scene }),
    confirmJoin: async (key, version) => { calls.push([key, version]); return { ...row, joined: true } },
    space: async () => space(1),
    applicationOrganization: async communityId => ({ communityId }),
  })
  await fire('onLoad', { id: row.id })
  await page.load()
  await page.action('join')
  assert.equal(calls.length, 0)
  await fire('onLoad', { scene })
  await page.load()
  assert.equal(calls.length, 0)
  await page.action('join')
  assert.deepEqual(calls, [[scene, row.version]])
  assert.equal(page.status.value, '普通成员')
  assert.equal(page.space.value.id, row.id)
  assert.equal(active.value.id, id(2))
  await page.action('apply')
  assert.deepEqual(paths, ['/apply?communityId=' + row.id])
})

test('社群详情按本社群实际申请显示免费审核或缴费核对，返回后重新读取，已在册不再查申请', async () => {
  const calls = []
  let registered = false
  let application = { communityId: row.id, status: 'pending_review', mode: 'free' }
  const { page, fire, paths, active } = setup('join', {
    previewJoin: async () => ({ ...row, joined: true, registered }),
    space: async () => ({ ...space(1), registered }),
    membershipApplication: async target => { calls.push(target); return { application } },
  })
  await fire('onLoad', { id: row.id })
  await page.load()
  assert.equal(page.status.value, '普通成员')
  assert.match(page.membershipEntry.value.detail, /待审核/)
  await page.action('apply')
  await fire('onHide')
  application = { ...application, mode: 'paid' }
  await fire('onShow')
  await setImmediate()
  assert.match(page.membershipEntry.value.detail, /待核对/)
  await page.action('apply')
  assert.deepEqual(paths, Array(2).fill('/apply?communityId=' + row.id))
  application = { ...application, status: 'approved' }
  await page.load()
  assert.equal(page.membershipState.value, 'approved')
  assert.equal(page.status.value, '普通成员')
  registered = true
  await page.load()
  assert.equal(page.status.value, '正式在册会员')
  assert.deepEqual(calls, Array(3).fill(row.id))
  assert.equal(active.value.id, id(2))
})

test('在册申请未通过时仅引导本社群重新申请，不把入群驳回或其他群原因混入当前申请', async () => {
  const rejection = { id: 'rejected-id', communityId: row.id, reason: '凭证不清晰' }
  let state = { application: null }
  const { page, fire, paths } = setup('join', {
    previewJoin: async () => ({ ...row, joined: true, state: 'rejected' }),
    space: async () => space(1),
    membershipApplication: async () => state,
  })
  await fire('onLoad', { id: row.id })
  await page.load()
  assert.equal(page.membershipState.value, 'apply')
  for (state of [
    { application: null, rejection: { ...rejection, communityId: id(2) } },
    { application: null, rejection: { ...rejection, reason: ' ' } },
    { application: { communityId: row.id, status: 'pending_review', mode: 'free' }, rejection },
    { application: { communityId: id(2), status: 'pending_review', mode: 'free' } },
  ]) {
    await page.load()
    assert.equal(page.membershipState.value, 'error')
    assert.match(page.membershipEntry.value.detail, /重试/)
  }
  state = { application: null, rejection }
  await page.action('apply')
  assert.deepEqual(paths, [])
  assert.equal(page.membershipEntry.value.title, '在册申请未通过')
  assert.equal(page.membershipEntry.value.detail, '查看原因并重新申请')
  await page.action('apply')
  assert.deepEqual(paths, ['/apply?communityId=' + row.id])
})

test('在册申请查询异常可重试，连续点击、离页或换号不会打开错误组织或恢复旧进度', async () => {
  let resolve, requestCount = 0
  const result = { application: { communityId: row.id, status: 'pending_review', mode: 'free' } }
  const { page, fire, paths, session } = setup('join', {
    previewJoin: async () => ({ ...row, joined: true }),
    space: async () => space(1),
    membershipApplication: async () => {
      if (++requestCount === 1) throw new Error('offline')
      return new Promise(done => { resolve = done })
    },
  })
  await fire('onLoad', { id: row.id })
  await page.load()
  assert.equal(page.membershipState.value, 'error')
  const retry = page.action('apply')
  await page.action('apply')
  assert.equal(requestCount, 2)
  await fire('onHide')
  resolve(result)
  await retry
  assert.equal(page.membershipState.value, 'loading')
  await page.load()
  session.epoch++
  resolve(result)
  await setImmediate()
  assert.equal(page.membershipState.value, 'loading')
  assert.equal(page.info.value, undefined)
  assert.deepEqual(paths, [])
})

test('在册身份无法直接退出或重复申请，邀请受权后才生成，权限变化立即停止分享', async () => {
  const calls = []
  const { page, fire, copied, session } = setup('join', {
    previewJoin: async () => ({ ...row, joined: true, registered: true, canInvite: true }),
    membershipApplication: async () => calls.push('membership'),
    space: async () => ({ ...space(1), registered: true }),
    leaveGroup: async () => calls.push('leave'),
    applicationOrganization: async () => calls.push('apply'),
    inviteGroup: async (_, qr) => { calls.push(qr); return { scene, image: qr ? 'image' : undefined } },
  }, { confirm: true })
  await fire('onLoad', { id: row.id, invite: '1' })
  await page.load()
  assert.equal(page.inviting.value, true)
  await page.action('leave')
  await page.action('apply')
  assert.deepEqual(calls, [])
  await page.action('invite')
  page.copyCode()
  assert.deepEqual(copied, [scene])
  await page.action('qr')
  assert.equal(page.invite.value.image, 'image')
  assert.deepEqual(calls, [false, true])
  session.epoch++
  assert.equal(page.info.value, undefined)
  assert.equal(page.invite.value, undefined)
  assert.equal((await fire('onShareAppMessage'))[0].path, '/circle')
})

test('普通成员退出需要二次确认，切群失败保留之前的浏览范围', async () => {
  for (const confirm of [false, true]) {
    const calls = []
    const { page, fire, active } = setup('join', {
      previewJoin: async () => ({ ...row, joined: true, canLeave: true }),
      space: async () => space(1),
      leaveGroup: async (...args) => calls.push(args),
    }, { confirm, failSwitch: true })
    await fire('onLoad', { id: row.id })
    await page.load()
    await page.action('enter')
    assert.equal(active.value.id, id(2))
    await page.action('leave')
    assert.deepEqual(calls, confirm ? [[row.id, row.version]] : [])
    assert.equal(page.exited.value, confirm)
    assert.equal(active.value.id, id(2))
  }
})
