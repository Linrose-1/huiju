import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { URL } from 'node:url'
import ts from 'typescript'
import { spaceDependency } from './space-fixture.mjs'
const require = createRequire(import.meta.url)
function harness() {
  const calls = [], tabChanges = [], hooks = {}
  const space = spaceDependency('./space-context', { token: 'member', epoch: 1, member: { id: 'me' } })
  const source = readFileSync(new URL('../src/services/platform-brand.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const deps = {
    vue: require('vue'),
    './space-context': space,
    '@dcloudio/uni-app': {
      onShow(fn) { hooks.onShow = fn },
    },
    '@/services/api': {
      ApiError: class extends Error { constructor(status) { super(); this.status = status } },
      api: {
        platformAppearance: () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
        platformBrand: async () => ({ displayName: '旧版名称', visible: false }),
      },
    },
  }
  const result = {}
  new Function('require', 'exports', 'uni', code)(name => deps[name] || spaceDependency(name), result, {
    setTabBarItem({ index, text, success }) { tabChanges.push({ index, text }); success() },
  })
  return { brand: result.usePlatformBrand(), refresh: result.refreshPlatformBrand, calls, hooks, deps, tabChanges, space }
}
const defaults = { circle: '商友圈', activity: '友聚会', assistant: 'i 助手', mine: '我世界' }
test('手机状态栏高度缺失或偏小时，双行标题仍对齐胶囊，内容紧跟页眉', () => {
  const source = readFileSync(new URL('../src/components/base/TabHeader.vue', import.meta.url), 'utf8')
    .match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  const measure = new Function('uni', 'defineProps', code + '\nreturn { statusHeight, barHeight }')
  const layout = (statusBarHeight, top) => measure({
    getWindowInfo: () => ({ windowWidth: 390, statusBarHeight }),
    getMenuButtonBoundingClientRect: () => top == null ? undefined : { top, height: 32, width: 87, left: 296 },
  }, () => {})
  for (const status of [0, undefined, 20, 45, 47]) {
    const { statusHeight, barHeight } = layout(status, 51)
    assert.equal(statusHeight + barHeight / 2, 67)
    assert.ok(statusHeight + barHeight - 83 <= 8, '胶囊底部到首屏内容的距离不超过 8px')
  }
  assert.deepEqual(layout(24, 30), { statusHeight: 24, barHeight: 44 })
  assert.deepEqual(layout(47), { statusHeight: 47, barHeight: 44 })
})
const configured = {
  displayName: '合作品牌', visible: true, logoUrl: '/api/v1/platform/appearance/images/logo',
  tabNames: { circle: '圈子', activity: '聚会', assistant: '', mine: '我的' },
  partners: [{ name: '合作方', description: '', logoUrl: null, codeUrl: '/api/v1/platform/appearance/images/code' }],
}
test('四个一级页共用居中双行页眉，各自保留标题下的小字', () => {
  const read = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8')
  const config = JSON.parse(read('pages.json'))
  const subtitles = { circle: '商友连接 资源共享', activity: '主题聚会 商机分享', assistant: '智能助手 AI 提效', mine: '商友资源 价值运营' }
  const header = read('components/base/TabHeader.vue')
  assert.match(header, /{{ title }}[\s\S]*{{ subtitle }}/)
  assert.match(header, /\.tab-header-content\s*\{[^}]*flex-direction: column;[^}]*align-items: center;/)
  for (const [tab, subtitle] of Object.entries(subtitles)) {
    const path = 'pages/' + tab + '/index'
    const { style } = config.pages.find(p => p.path === path)
    assert.equal(style.navigationBarTitleText, defaults[tab])
    assert.equal(style.navigationStyle, 'custom')
    const tags = read(path + '.vue').match(/<TabHeader\b[^>]*>/g) || []
    assert.equal(tags.length, 1, tab)
    assert.ok(tags[0].includes(':title="brand.tabNames.' + tab + '"'), tab)
    assert.ok(tags[0].includes('subtitle="' + subtitle + '"'), tab)
  }
})
test('我世界资料区保留配置背景并回退至原校园图', () => {
  const read = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8')
  assert.match(read('pages/mine/index.vue'), /backgroundUrl && !backgroundFailed.*campus\.jpg/)
  assert.doesNotMatch(read('pages/mine/index.vue'), /self-ui\/lake\.png/)
})
test('切换社群只更新商友圈标题，退出社群恢复后台配置的标题', async () => {
  const h = harness()
  assert.deepEqual(h.brand.value.tabNames, defaults)
  const pending = h.hooks.onShow()
  h.calls[0].resolve(configured)
  await pending
  assert.equal(h.brand.value.tabNames.circle, '圈子')
  h.space.selectSpace({ id: 'a', circleName: '南湾圈' })
  assert.equal(h.brand.value.tabNames.circle, '南湾圈')
  assert.equal(h.brand.value.tabNames.mine, '我的')
  h.space.selectSpace({ id: 'b', circleName: '同创圈' })
  assert.equal(h.brand.value.tabNames.circle, '同创圈')
  h.space.selectSpace()
  assert.equal(h.brand.value.tabNames.circle, '圈子')
  assert.equal(h.brand.value.tabNames.mine, '我的')
})
test('sets only the existing four tab labels, preserving the configured order and icons', async () => {
  const h = harness()
  const pages = JSON.parse(readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8'))
  assert.deepEqual(pages.tabBar.list.map(item => item.text), Object.values(defaults))
  assert.deepEqual(h.brand.value.tabNames, defaults)
  const refresh = h.hooks.onShow()
  h.calls[0].resolve(configured)
  await refresh
  assert.deepEqual(h.brand.value.tabNames, { circle: '圈子', activity: '聚会', assistant: 'i 助手', mine: '我的' })
  assert.deepEqual(h.tabChanges, [{ index: 0, text: '圈子' }, { index: 1, text: '聚会' }, { index: 3, text: '我的' }])
})
test('shares overlapping public refreshes and hides partners if the current configuration cannot be read', async () => {
  const h = harness()
  const first = h.hooks.onShow()
  const overlapping = h.refresh()
  assert.equal(h.calls.length, 1)
  h.calls[0].resolve(configured)
  await Promise.all([first, overlapping])
  assert.equal(h.brand.value.partners.length, 1)
  const failed = h.hooks.onShow()
  h.calls[1].reject(new Error('offline'))
  await failed
  assert.equal(h.brand.value.displayName, '合作品牌')
  assert.deepEqual(h.brand.value.partners, [])
})
test('falls back to the legacy brand endpoint and clears extended settings when unsupported', async () => {
  const h = harness()
  const refresh = h.hooks.onShow()
  h.calls[0].reject(new h.deps['@/services/api'].ApiError(404))
  await refresh
  assert.deepEqual(h.brand.value, { displayName: '旧版名称', visible: false, logoUrl: null, tabNames: defaults, partners: [] })
})
test('previews only a currently published code at its original media URL and ignores duplicate taps', async () => {
  const hooks = {}, previews = []
  const source = readFileSync(new URL('../src/pages/mine/partners.vue', import.meta.url), 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)?.[1]
  const code = ts.transpileModule(source + '\nexport { previewCode }', { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const brand = require('vue').ref(configured), result = {}
  const deps = {
    vue: require('vue'),
    '@dcloudio/uni-app': Object.fromEntries(['onShow', 'onHide', 'onUnload', 'onPullDownRefresh'].map(key => [key, fn => { hooks[key] = fn }])),
    '@/services/platform-brand': { platformBrand: brand, refreshPlatformBrand: async () => undefined },
    '@/services/api/environment': { mediaUrl: url => 'https://app.example.test' + url },
  }
  new Function('require', 'exports', 'uni', code)(name => deps[name] || spaceDependency(name), result, { previewImage: options => previews.push(options) })
  await hooks.onShow()
  const { codeUrl } = configured.partners[0]
  result.previewCode(codeUrl)
  result.previewCode(codeUrl)
  assert.equal(previews.length, 1)
  assert.equal(previews[0].current, 'https://app.example.test' + codeUrl)
  assert.deepEqual(previews[0].urls, [previews[0].current])
  assert.equal(previews[0].showmenu, true)
  previews[0].complete()
  brand.value = { ...brand.value, partners: [] }
  result.previewCode(codeUrl)
  assert.equal(previews.length, 1)
})
