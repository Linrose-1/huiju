import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import ts from 'typescript'
import * as vue from 'vue'
import { compileScript, compileTemplate, parse } from 'vue/compiler-sfc'

// Execute the actual page bindings and template. Keep uni elements as nodes so we
// can check hit targets separately without a browser or a real WeChat session.
const source = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
const filename = 'pages/circle/index.vue'
const { descriptor } = parse(source(filename), { filename })
const setup = compileScript(descriptor, { id: 'circle' }).content
const template = compileTemplate({
  source: descriptor.template.content, filename, id: 'circle',
  compilerOptions: { isCustomElement: () => true },
})
assert.deepEqual(template.errors, [])
const modules = new Map()
function compile(code, deps) {
  if (!modules.has(code)) {
    const output = ts.transpileModule(code, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    modules.set(code, new Function('exports', 'require', 'uni', output))
  }
  const result = {}
  modules.get(code)(result, key => key.endsWith('.vue') ? { default: key } : deps[key], { stopPullDownRefresh() {} })
  return result
}
function flatten(node) {
  return [node, ...(Array.isArray(node.children) ? node.children.flatMap(flatten) : [])]
}
const label = node => flatten(node)
  .filter(child => child.type !== vue.Comment && typeof child.children === 'string')
  .map(child => child.children).join('').trim()
const group = { id: 'a', name: '南湾企业家商会', registered: true, titleNames: ['副会长', '秘书长'], canInvite: true, canViewRoster: true }
async function home(t, space, identityLabel) {
  const scope = vue.effectScope(), calls = [], hooks = {}
  t.after(() => scope.stop())
  const post = {
    id: 'post', category: 'park', subtype: 'rent', title: '小型场地', body: '会议室',
    images: [], location: '南山', state: 'ended', author: { id: 'author', displayName: '周宁', identityLabel },
    createdAt: new Date(Date.now() - 600000).toISOString(),
  }
  const deps = {
    vue, '@dcloudio/uni-app': new Proxy({}, { get: (_, name) => fn => (hooks[name] ??= []).push(fn) }),
    '@/services/space-context': { activeSpace: vue.ref(space) },
    '@/services/api/environment': { mediaUrl: url => url },
    '@/components/business/space-icon': compile(source('components/business/space-icon.ts'), {}),
    '@/services/platform-brand': {
      platformBrand: vue.ref({ displayName: '有聚点', visible: true, tabNames: { circle: '商友圈' } }),
      usePlatformBrand: () => ({ tabNames: { circle: space ? '南湾圈' : '商友圈' } }),
    },
    '@/services/avatar-area': { useAvatarArea: () => ({ openAvatar: user => calls.push(user.memberId), closeAvatar() {} }) },
    '@/services/scoped-media': { useScopedMedia: () => ({}) },
    '@/services/wechat/page-share': { usePageShare: build => ({ shareMessage: build }) },
    '@/stores/session': { useSessionStore: () => ({ token: 'session', member: { profileComplete: true } }) },
    '@/services/navigation': {
      navigate: url => calls.push(url), routes: { circleInbox: '/inbox', circleDetail: '/detail', spaces: '/spaces', circleMine: '/mine' },
    },
    '@/services/api': { api: {
      circlePosts: async () => ({ items: [post], hasMore: false }),
      circleInbox: async () => ({ items: [{ id: 'notice', kind: 'comment', summary: '会议主题', postId: 'p', commentId: 'c' }], total: 1 }),
    } },
  }
  deps['@/services/circle'] = compile(source('services/circle.ts'), deps)
  deps['@/services/circle-inbox'] = compile(source('services/circle-inbox.ts'), deps)
  const page = scope.run(() => compile(setup, deps).default.setup({}, { expose() {} }))
  hooks.onShow.forEach(fn => fn())
  await setImmediate()
  const root = compile(template.code, deps).render(vue.proxyRefs(page), [])
  const nodes = flatten(root)
  const find = key => nodes.filter(node => node.props?.class?.split(' ').includes(key))
  const tap = key => find(key)[0].props.onClick({ stopPropagation() {} })
  return { find, tap, calls, text: label(root), share: hooks.onShareAppMessage[0], brand: deps['@/services/platform-brand'].platformBrand }
}

test('社群内的帖子状态不承诺对外公开，分享平台列表不带私域名称', async t => {
  const { share, brand } = await home(t, group)
  assert.equal(share().title, '有聚点 · 商友圈')
  brand.value = { displayName: '有聚点', visible: false, tabNames: { circle: '合作交流' } }
  assert.equal(share().title, '合作交流')
  const { stateLabel } = compile(source('services/circle.ts'), { vue })
  assert.equal(stateLabel('open'), '展示中')
  assert.equal(stateLabel('removed'), '已下架')
})

test('社群首页主兼职务与作者身份独立，作者、切群、未读列表及单条消息分别可点', async t => {
  const { find, tap, calls, text } = await home(t, group, '南湾商会 · 会长')
  assert.equal(label(find('space-status')[0]), '副会长 · 兼任秘书长')
  assert.deepEqual(find('space-link').map(label), ['社群介绍', '社群成员', '社群聚会', '邀请成员'])
  assert.match(text, /周宁.*南湾商会 · 会长.*10 分钟前.*园区资源 · 出租.*已结束.*小型场地.*南山.*查看详情/)
  assert.equal(find('feed-mine')[0].props.url, '/mine?communityId=a')
  tap('post-avatar-hit')
  tap('space-switch')
  tap('space-inbox-link')
  tap('inbox-entry')
  assert.deepEqual(calls, ['author', '/spaces', '/inbox', '/detail?id=p&noticeId=notice&commentId=c'])
})

test('无名单与邀请权限只保留介绍和聚会，作者不公开身份时不带入本人职务', async t => {
  const { find, text } = await home(t, { ...group, registered: false, canInvite: false, canViewRoster: false })
  assert.equal(label(find('space-status')[0]), '普通成员')
  assert.deepEqual(find('space-link').map(label), ['社群介绍', '社群聚会'])
  assert.equal(label(find('space-post-meta')[0]), '10 分钟前')
  assert.doesNotMatch(text, /副会长|秘书长/)
  const registered = await home(t, { ...group, titleNames: [] })
  assert.equal(label(registered.find('space-status')[0]), '正式在册会员')
})

test('回到平台保留原发布与我的帖子入口、未读查看按钮及作者操作', async t => {
  const { find, text, tap, calls } = await home(t)
  assert.equal(find('space-heading').length, 0)
  assert.equal(find('circle-home-entry').length, 2)
  assert.match(text, /连接园区伙伴.*查看未读.*分享资源与机会.*我的帖子/)
  tap('post-avatar-hit')
  assert.deepEqual(calls, ['author'])
})
