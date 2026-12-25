import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { URL } from 'node:url'
import ts from 'typescript'
import * as vue from 'vue'
import { spaceDependency } from './space-fixture.mjs'

class ApiError extends Error {
  constructor(status) { super('space'); this.status = status }
}

function harness(t) {
  const hooks = {}, calls = [], scope = vue.effectScope()
  t.after(() => scope.stop())
  const session = vue.reactive({ token: 'user', member: { id: 'a', profileComplete: true }, epoch: 1 })
  const space = spaceDependency('./space-context', session)
  const api = {
    spaces: async () => ({ items: [], total: 0, hasMore: false }),
    myActivitySummary: async () => ({}), notifications: async () => ({ unreadCount: 1 }),
    handovers: async () => ({ items: [], hasMore:false }),
    communityAccess: async () => ({ canViewRoster: false }), platformContent: async () => ({ canEdit: false }),
    openings: async () => ({ items: [], enabled: false }),
    circlePosts: async query => { calls.push(query); return { items: [], hasMore: false } },
    circleInbox: async () => ({ items: [], total: 0 }),
  }
  const deps = {
    vue: { ...vue, onUnmounted() {} },
    '@dcloudio/uni-app': new Proxy({}, { get: (_, name) => fn => (hooks[name] ??= []).push(fn) }),
    '@/services/api': { api, ApiError, errorMessage: e => e.message },
    '@/services/api/environment': { LOCAL_TEST: false },
    '@/services/wechat': { bootstrapIdentity: async () => {} },
    '@/services/wechat/page-share': { usePageShare: () => ({}) },
    '@/services/platform-brand': { usePlatformBrand: () => ({}) },
    '@/services/avatar-area': { useAvatarArea: () => ({ closeAvatar() {} }) },
    '@/stores/session': { useSessionStore: () => session },
    '@/services/space-context': space, './space-context': space,
    '@/services/navigation': {
      routes: { circle: '/circle', joinGroup: '/about', spaceRoster: '/roster', activity: '/events', circleMine: '/mine', circleEditor: '/editor' },
      navigate: path => calls.push(path),
    },
    '@/services/circle-inbox': { waitForCircleNoticeReads: async () => {} },
  }
  const uni = {
    showToast: ({ title }) => calls.push(title),
    switchTab: ({ url }) => calls.push([url, space.activeSpace.value?.id]),
    stopPullDownRefresh() {},
  }
  function compile(path, names = '') {
    const source = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
    const script = path.endsWith('.vue') ? source.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1] : source
    const code = ts.transpileModule(script + (names ? '\nexport { ' + names + ' }' : ''), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    const page = {}
    scope.run(() => new Function('exports', 'require', 'uni', 'defineProps', code)(
      page, key => deps[key] ?? spaceDependency(key, session), uni, () => ({}),
    ))
    return page
  }
  return { api, calls, compile, deps, hooks, session, space, uni }
}

test('我世界按本人最终顺序保留原名片、两项活动摘要、社群与原双行菜单', () => {
  const text = readFileSync(new URL('../src/pages/mine/index.vue', import.meta.url), 'utf8').split('<template>')[1]
  const positions = ['我的名片', '设置名片', '我报名的', 'startLabel', '我发起的', 'activeRegistrationCount',
    '我的社群', '发现更多社群', '有聚榜单', '查看参与榜和发起榜', '我的学友', '查看直接邀请关系',
    '好友申请', '站内通知', '负责人交接通知', '我的邀请码', '合作小程序', '运营文案设置',
    '用户协议', '隐私政策'].map(word => text.indexOf(word))
  assert.ok(positions.every((p,i) => p >= 0 && (!i || p > positions[i-1])), positions.join(','))
  assert.match(text, /class="namecard row"[^>]*routes.cardSettings/)
  assert.match(text, /openMemberPage\(routes\.spaces\)/)
  assert.doesNotMatch(text, /社群管理|openMemberPage\(routes\.communityManagement\)/)
  assert.doesNotMatch(text, /电脑登录|电脑端管理|panel=computer/)
  assert.match(text, /openMemberPage\(routes\.communityManagement \+ '\?panel=handover'\)/)
  assert.match(text, /v-else-if="handover !== 'none'"/)
  assert.doesNotMatch(text, /申请成为在册会员|社群成员管理|我的开户记录|routes\.communityMembers|routes\.communityOpening/)
  assert.match(text, /class="tile-title">有聚榜单<\/view><view class="muted small">查看参与榜和发起榜/)
})

test('交接只有当事人可见，接收、发起、审核、历史分别展示，返回重新查', async t => {
  const { api, compile, session } = harness(t)
  const ui=compile('pages/mine/index.vue','load, handover')
  await ui.load()
  assert.equal(ui.handover.value,'none')
  for (const [state,recipient,expected] of [
    ['invited',true,'incoming'],['invited',false,'outgoing'],['review',true,'review'],
    ['accepted',true,'history'],['withdrawn',false,'history'],['expired',true,'history'],
  ]) {
    api.handovers=async()=>({items:[{state,recipient}],hasMore:false})
    await ui.load()
    assert.equal(ui.handover.value,expected)
  }
  let calls=0
  api.handovers=async()=>{calls++;return {items:[],hasMore:false}}
  session.member.profileComplete=false
  await ui.load()
  assert.equal(calls,0)
  assert.equal(ui.handover.value,'none')
})

test('较新的交接已过期，后页已接收的人工交接仍显示等待平台审核', async t => {
  const { api, compile } = harness(t)
  const ui=compile('pages/mine/index.vue','load, handover')
  const expiresAt=new Date(Date.now()-86400000).toISOString()
  api.handovers=async offset=>offset
    ?{items:[{state:'review',recipient:true,expiresAt}],hasMore:false}
    :{items:[{state:'expired',recipient:true,expiresAt}],hasMore:true}
  await ui.load()
  await setImmediate()
  assert.equal(ui.handover.value,'review')
})

test('交接邀请在后页仍能找到，换号后忽略旧响应，加载失败不阻塞活动', async t => {
  const { api, compile, session } = harness(t)
  const ui=compile('pages/mine/index.vue','load, handover, summary')
  const invitation={state:'invited',recipient:true}
  api.handovers=async offset=>offset
    ?{items:[invitation],hasMore:false}
    :{items:[{state:'withdrawn',expiresAt:new Date(Date.now()+60000).toISOString()}],hasMore:true}
  await ui.load()
  await setImmediate()
  assert.equal(ui.handover.value,'incoming')
  let finish
  api.handovers=()=>new Promise(resolve=>{finish=resolve})
  await ui.load()
  session.epoch++
  finish({items:[invitation],hasMore:false})
  await setImmediate()
  assert.equal(ui.handover.value,'none')
  api.handovers=async()=>{throw new Error('网络异常')}
  await ui.load()
  assert.equal(ui.handover.value,'error')
  assert.deepEqual(ui.summary.value,{})
})

test('我世界摘要保留服务端总数，进入前重新核验且重复点击只切一次', async t => {
  const { api, calls, compile, space } = harness(t)
  const rows = ['one','two','three','four'].map(id => ({ id, name: id }))
  api.spaces = async (...args) => {
    assert.deepEqual(args, [0, '', 3])
    return { items: rows.slice(0, 3), total: 4, hasMore: true }
  }
  const ui = compile('pages/mine/index.vue', 'load, joined, joinedCount, enterSpace')
  await ui.load()
  assert.equal(ui.joinedCount.value, 4)
  assert.deepEqual(ui.joined.value.map(r=>r.id), ['one','two','three'])
  assert.equal(space.activeSpace.value, undefined)
  api.space = async id => ({ id, name: '最新群名' })
  await Promise.all([ui.enterSpace(rows[0]), ui.enterSpace(rows[1])])
  assert.deepEqual(calls, [['/circle', 'one']])
  assert.equal(space.activeSpace.value.name, '最新群名')
})

test('我世界不让无权、切换失败和上一账号迟到结果改变浏览对象', async t => {
  const { api, compile, space, uni, session, calls } = harness(t)
  const ui = compile('pages/mine/index.vue', 'enterSpace, joined, loadJoined')
  space.selectSpace({ id: 'before' })
  const target = { id:'after' }
  api.space = async () => { throw new ApiError(403) }
  await ui.enterSpace(target)
  assert.equal(space.activeSpace.value.id, 'before')
  assert.equal(calls.length, 1)
  api.space = async () => target
  uni.switchTab = ({ fail, complete }) => { fail(); complete() }
  await ui.enterSpace(target)
  assert.equal(space.activeSpace.value.id, 'before')
  let resolveList, resolveEntry
  api.spaces = () => new Promise(resolve => { resolveList = resolve })
  api.space = () => new Promise(resolve => { resolveEntry = resolve })
  const tasks = [ui.loadJoined(), ui.enterSpace(target)]
  session.epoch++
  resolveList({ items: [target], total: 1 })
  resolveEntry(target)
  await Promise.all(tasks)
  assert.equal(ui.joined.value.length, 0)
  assert.equal(space.activeSpace.value, undefined)
})

test('社群内按主职务和兼任显示，不拼入已撤销或其他社群的身份', t => {
  const { compile } = harness(t)
  const { spaceRole } = compile('components/business/space-icon.ts')
  const row = { registered: true, titleNames: ['会长','秘书长','华南·组长'] }
  assert.equal(spaceRole(row), '会长 · 兼任秘书长、华南·组长')
  assert.equal(spaceRole({ ...row, registered:false }), '')
  assert.equal(spaceRole({ ...row, titleNames:[] }), '')
  assert.equal(spaceRole({ registered:true, titles:['协会·理事'] }), '理事')
})

test('我世界只加载社群摘要，授权、名单和开通记录由我的社群加载', async t => {
  const { api, compile } = harness(t)
  const page = compile('pages/mine/index.vue', 'load, joinedCount')
  const queries = []
  for (const name of ['offices', 'openings', 'communityAccess']) {
    api[name] = async () => { queries.push(name); return { items: [], enabled: true } }
  }
  await page.load()
  await setImmediate()
  assert.equal(page.joinedCount.value, 0)
  assert.deepEqual(queries, [])
})

test('常用身份须主动设置，可取消，不能改变当前浏览社群', async t => {
  const { api, calls, space, compile } = harness(t)
  space.selectSpace({ id: 'b' })
  api.personalTitles = async () => ({ items: [{ communityId: 'a', names: ['理事', '秘书长'] }], hasMore: false })
  api.setFavorite = async id => calls.push(id)
  const page = compile('components/business/MemberTitles.vue', 'editing, choose, rows')
  await setImmediate()
  await page.choose('a')
  assert.equal(calls.length, 0)
  page.editing.value = true
  await page.choose('a')
  assert.equal(page.rows.value[0].preferred, true)
  assert.equal(page.editing.value, false)
  page.editing.value = true
  await page.choose('')
  assert.equal(page.rows.value[0].preferred, false)
  assert.equal(space.activeSpace.value.id, 'b')
  assert.deepEqual(calls, ['a', '已设为常用', '', '已取消常用'])
})

test('社群首页的名单和邀请分别核权，聚会沿用本群，旧社群入口失效', async t => {
  const { calls, hooks, space, compile, deps } = harness(t)
  deps['@/services/circle'] = compile('services/circle.ts')
  space.selectSpace({ id: 'a', canInvite: true, canViewRoster: false })
  const page = compile('pages/circle/index.vue', 'openSpaceLink, selectCategory, ownerPostsUrl')
  assert.equal(page.ownerPostsUrl.value, '/mine?communityId=a')
  hooks.onShow.forEach(fn => fn())
  page.openSpaceLink('roster', 'a')
  page.openSpaceLink('invite', 'a')
  page.openSpaceLink('activity', 'a')
  page.openSpaceLink('about', 'a')
  page.selectCategory('park')
  space.selectSpace({ id: 'b', canViewRoster: true, canInvite: false })
  assert.equal(page.ownerPostsUrl.value, '/mine?communityId=b')
  page.openSpaceLink('invite', 'a')
  page.openSpaceLink('invite', 'b')
  page.openSpaceLink('roster', 'b')
  assert.deepEqual(calls, [
    { communityId: 'a', category: 'all', following: false, offset: 0 },
    '/about?id=a&invite=1', ['/events', 'a'], '/about?id=a',
    { communityId: 'a', category: 'park', following: false, offset: 0 },
    { communityId: 'b', category: 'all', following: false, offset: 0 }, '/roster?id=b',
  ])
  space.selectSpace()
  assert.equal(page.ownerPostsUrl.value, '/mine')
})

test('刷新社群只应用最新权限，离线隐藏敏感入口，403 和 404 清空选择并提示', async t => {
  const { api, calls, space, compile } = harness(t)
  const { refreshActiveSpace } = compile('services/platform-brand.ts')
  space.selectSpace({ id: 'a', canInvite: true, canViewRoster: true })
  let finish
  api.space = () => new Promise(resolve => { finish = resolve })
  const stale = refreshActiveSpace()
  api.space = async () => ({ id: 'a', canInvite: false, canViewRoster: true })
  await refreshActiveSpace()
  finish({ id: 'a', canInvite: true, canViewRoster: true })
  await stale
  assert.equal(space.activeSpace.value.canInvite, false)
  api.space = async () => { throw new Error('offline') }
  await refreshActiveSpace()
  assert.equal(space.activeSpace.value.id, 'a')
  assert.equal(space.activeSpace.value.canViewRoster, false)
  for (const status of [403, 404]) {
    space.selectSpace({ id: 'b' })
    api.space = async () => { throw new ApiError(status) }
    await refreshActiveSpace()
    assert.equal(space.activeSpace.value, undefined)
    assert.match(calls.pop(), /返回平台/)
  }
})

const groupA = 'c' + 'a'.repeat(24), groupB = 'c' + 'b'.repeat(24)
const imageId = '00000000-0000-4000-8000-000000000001'
const picture = { id: imageId, url: '/api/v1/circle/images/' + imageId }
const ownerPost = { id: 'post-a', state: 'open', isOwner: true, images: [picture], title: '群内帖子', body: '私域内容' }
function circlePage(t, page, names, options = {}) {
  const h = harness(t)
  const { api, compile, deps, hooks, session, uni } = h
  session.captureInvite = () => {}
  api.space = async id => ({ id, name: '甲社群', registered: true })
  api.circlePost = async () => ownerPost
  api.circlePosts = async (query, mine) => {
    h.calls.push([query, mine])
    return { items: [ownerPost], hasMore: true }
  }
  deps['@/services/navigation'].requireProfile = async () => true
  deps['@/services/circle-pending'] = { circlePendingKey() { return '' } }
  deps['@/services/circle'] = compile('services/circle.ts')
  deps['./api/environment'] = { mediaUrl: path => 'https://example.test' + path }
  deps['@/services/scoped-media'] = compile('services/scoped-media.ts')
  deps['@/services/wechat/page-share'] = { usePageShare: target => { h.share = target; return {} } }
  uni.downloadFile = input => h.calls.push(input)
  h.page = compile('pages/circle/' + page + '.vue', names)
  if (page !== 'index') hooks.onLoad.forEach(fn => fn(options))
  return h
}

test('社群首页不匿名请求私域缩略图，离开时清除旧下载且不接受迟到图片', async t => {
  const h = circlePage(t, 'index', 'thumbnail')
  h.space.selectSpace({ id: groupA })
  h.hooks.onShow.forEach(fn => fn())
  await setImmediate()
  const downloads = h.calls.filter(x => x?.url)
  assert.equal(downloads.length, 1)
  const task = downloads[0]
  assert.equal(task.header.Authorization, 'Bearer user')
  assert.equal(h.page.thumbnail(picture.url), '')
  task.success({ statusCode: 200, tempFilePath: 'wxfile://authorized' })
  assert.equal(h.page.thumbnail(picture.url), 'wxfile://authorized')
  h.hooks.onHide.forEach(fn => fn())
  task.success({ statusCode: 200, tempFilePath: 'wxfile://stale' })
  assert.equal(h.page.thumbnail(picture.url), '')
})

test('我的帖子保留平台全量入口，社群入口每一页按原群查询，切群后清空旧行', async t => {
  const platform = circlePage(t, 'mine', 'items, scopeQuery')
  platform.hooks.onShow.forEach(fn => fn())
  await setImmediate()
  assert.deepEqual(platform.calls, [[{ offset: 0 }, true]])
  assert.equal(platform.page.scopeQuery('?'), '')
  const h = circlePage(t, 'mine', 'items, communityName, scopeQuery, error', { communityId: groupA })
  h.space.selectSpace({ id: groupA })
  h.hooks.onShow.forEach(fn => fn())
  await setImmediate()
  assert.equal(h.page.scopeQuery('&'), '&communityId=' + groupA)
  assert.equal(h.page.communityName.value, '甲社群')
  assert.equal(h.page.items.value.length, 1)
  let finish
  h.api.circlePosts = (query, mine) => new Promise(resolve => { h.calls.push([query, mine]); finish = resolve })
  const more = h.hooks.onReachBottom[0]()
  await setImmediate()
  h.space.selectSpace({ id: groupB })
  assert.equal(h.page.items.value.length, 0)
  assert.equal(h.page.communityName.value, '')
  finish({ items: [{ ...ownerPost, id: 'late' }], hasMore: false })
  await more
  assert.equal(h.page.items.value.length, 0)
  assert.match(h.page.error.value, /社群已变更/)
  assert.deepEqual(h.calls, [[{ communityId: groupA, offset: 0 }, true], [{ communityId: groupA, offset: 1 }, true]])
})

test('空参数、错误社群及撤权均不得退回平台本人帖子，降为普通成员时清掉原列表', async t => {
  for (const communityId of ['', 'invalid', groupB, groupA]) {
    const h = circlePage(t, 'mine', 'items, error', { communityId })
    h.space.selectSpace({ id: groupA })
    h.api.space = async () => { throw new ApiError(403) }
    h.hooks.onShow.forEach(fn => fn())
    await setImmediate()
    assert.deepEqual(h.calls, [])
    assert.match(h.page.error.value, /无法访问|社群已变更/)
  }
  const h = circlePage(t, 'mine', 'items, error', { communityId: groupA })
  h.space.selectSpace({ id: groupA, registered: true })
  h.hooks.onShow.forEach(fn => fn())
  await setImmediate()
  h.api.space = async id => ({ id, name: '甲社群', registered: false })
  await h.hooks.onReachBottom[0]()
  assert.equal(h.page.items.value.length, 0)
  assert.match(h.page.error.value, /在册状态/)
  assert.equal(h.calls.length, 1)
})

test('离开详情立即移除正文和分享目标，返回后无权时不会恢复', async t => {
  const h = circlePage(t, 'detail', 'post, error', { id: ownerPost.id })
  h.hooks.onShow.forEach(fn => fn())
  await setImmediate()
  assert.equal(h.share().title, ownerPost.title)
  h.hooks.onHide.forEach(fn => fn())
  assert.equal(h.page.post.value, null)
  assert.equal(h.share(), null)
  let deny
  h.api.circlePost = () => new Promise((_, reject) => { deny = reject })
  h.hooks.onShow.forEach(fn => fn())
  assert.equal(h.page.post.value, null)
  assert.equal(h.share(), null)
  deny(new ApiError(404))
  await setImmediate()
  assert.ok(h.page.error.value)
  assert.equal(h.page.post.value, null)
  assert.equal(h.share(), null)
})

test('我的帖子和编辑页的普通私图按当前身份恢复，且离页后丢弃旧下载', async t => {
  for (const page of ['mine', 'editor']) {
    const h = circlePage(t, page, page === 'mine' ? 'items, scopedMedia, recoverThumbnail' : 'images, scopedMedia, recoverPicture, ownerList',
      { id: ownerPost.id, communityId: groupA })
    h.space.selectSpace({ id: groupA })
    h.hooks.onShow.forEach(fn => fn())
    await setImmediate()
    const { scopedMedia } = h.page
    if (page === 'mine') h.page.recoverThumbnail(h.page.items.value[0])
    else {
      assert.equal(h.page.ownerList, '/mine?communityId=' + groupA)
      assert.equal(h.page.images.value[0].path, picture.url)
      h.page.recoverPicture(h.page.images.value[0])
    }
    const download = h.calls.pop()
    assert.equal(download.url, 'https://example.test' + picture.url)
    assert.deepEqual(download.header, { Authorization: 'Bearer user' })
    download.success({ statusCode: 200, tempFilePath: 'wxfile://authorized' })
    assert.equal(scopedMedia.source(picture.url), 'wxfile://authorized')
    h.hooks.onHide.forEach(fn => fn())
    download.success({ statusCode: 200, tempFilePath: 'wxfile://discarded' })
    assert.equal(scopedMedia.source(picture.url), download.url)
  }
})
