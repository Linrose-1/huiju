import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const file = path => new URL('../src/' + path, import.meta.url)
const config = JSON.parse(readFileSync(file('pages.json'), 'utf8'))

test('四个主入口保留在主包，报名、项目介绍和发布审核仍可沿用原路径', () => {
  const main = new Set(config.pages.map(page => page.path))
  assert.equal(config.pages[0].path, 'pages/activity/index')
  const tabs = config.tabBar.list.map(item => item.pagePath)
  assert.deepEqual(tabs, ['pages/circle/index', 'pages/activity/index', 'pages/assistant/index', 'pages/mine/index'])
  for (const path of tabs) assert.ok(main.has(path), path)
  const extra = new Map()
  for (const pkg of config.subPackages) {
    for (const item of pkg.pages) {
      const path = pkg.root + '/' + item.path
      assert.ok(!main.has(path) && !extra.has(path), '页面重复注册 ' + path)
      assert.ok(existsSync(file(path + '.vue')), path)
      extra.set(path, item.style)
    }
  }
  for (const [path, title, refresh] of [
    ['pages/registration/form', '报名表', false],
    ['pages/registration/detail', '我的报名详情', false],
    ['pages/registration/index', '我的活动', true],
    ['pages/advertising/introduction', '项目介绍', true],
    ['pages/publication/review', '发布审核', true],
  ]) {
    assert.equal(extra.get(path)?.navigationBarTitleText, title)
    assert.equal(!!extra.get(path).enablePullDownRefresh, refresh)
  }
})

test('微信构建开启按需组件和脚本、样式、模板压缩', () => {
  const manifest = ts.parseConfigFileTextToJson('manifest.json', readFileSync(file('manifest.json'), 'utf8'))
  assert.equal(manifest.error, undefined)
  const wechat = manifest.config['mp-weixin']
  assert.equal(wechat.lazyCodeLoading, 'requiredComponents')
  for (const key of ['minified', 'minifyWXSS', 'minifyWXML']) assert.equal(wechat.setting[key], true)
})
