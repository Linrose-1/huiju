import { describe, expect, it } from 'vitest'
import { createApp, type App, type Plugin } from 'vue'
import * as elementPlus from 'element-plus'

const components = import.meta.glob('../src/**/*.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const groups = import.meta.glob('../src/components/*-elements.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

// Node does not load Element Plus's CSS entrypoints. Exercise the actual Vue plugins
// declared by each group, including the child components that they install.
function register(group: string) {
  const app = createApp({})
  for (const [, name] of group.matchAll(/app\.use\((El\w+)\)/g)) {
    app.use(elementPlus[name as keyof typeof elementPlus] as Plugin)
  }
  return app
}

function checkPage(app: App, source: string, css: string, path: string) {
  for (const [, tag] of source.matchAll(/<el-([a-z-]+)\b/g)) {
    const name = 'El' + tag.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join('')
    expect(app.component(name), path + ' needs ' + name).toBeDefined()
    // Parent plugins register nested components, but do not always import their CSS.
    if (!['tab-pane', 'dropdown-menu', 'dropdown-item'].includes(tag)) {
      expect(css, path + ' needs ' + tag + ' styles').toContain('/components/' + tag + '/style/css')
    }
  }
  if (source.includes('v-loading')) expect(app.directive('loading'), path).toBeDefined()
}

describe('后台按需加载的组件和样式', () => {
  it('登录、账号操作和社群工作台无需先打开平台表格', () => {
    const css = groups['../src/components/desk-elements.ts']
    const app = register(css)
    expect(app.component('ElTable')).toBeUndefined()
    for (const [path, source] of Object.entries(components)) {
      if (/\/(?:App|LoginPage)\.vue$/.test(path) || path.includes('/communities/')) {
        checkPage(app, source, css, path)
      }
    }
  })

  it('进入平台后全部页面可用，包含表单项、选项组、分页标签和加载指令', () => {
    const css = Object.values(groups).join('\n')
    const app = register(css)
    expect(Object.keys(components).length).toBeGreaterThan(0)
    expect(app.component('ElTable')).toBeDefined()
    for (const [path, source] of Object.entries(components)) checkPage(app, source, css, path)
  })
})
