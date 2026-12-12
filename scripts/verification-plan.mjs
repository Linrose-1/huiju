import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const usage = '用法：corepack pnpm verify:plan [--level basic|targeted|module|full] [--contract] <仓库相对路径...>'
const levels = ['basic', 'targeted', 'module', 'full']
const testFile = /^(?:scripts\/[^/]+\.test\.mjs|apps\/miniapp\/test\/.+\.test\.mjs|apps\/(?:api|admin)\/test\/.+\.(?:spec|test)\.ts)$/

function relativePath(input) {
  const file = input.replaceAll('\\', '/')
  if (!file || file.startsWith('/') || file.includes(':') || file.split('/').includes('..') || /[\r\n*?]/.test(file) || file.includes('\0')) {
    throw new Error('请使用仓库相对路径，不允许绝对路径或上级目录。')
  }
  return path.posix.normalize(file)
}

// Commands are PowerShell examples. Keep explicit file names literal, including spaces.
function paths(files) {
  return files.map(file => "'" + file.replaceAll("'", "''") + "'").join(' ')
}

// Plan only. Never inspect the working tree, read credentials or execute a check.
export function verificationPlan(inputs, { level = 'basic', contract = false } = {}) {
  if (!levels.includes(level) || (!inputs.length && level !== 'full')) throw new Error(usage)
  const files = [...new Set(inputs.map(relativePath))]
  const commands = []
  const manual = new Set()
  const uncovered = []
  const lint = []
  const modules = new Set()
  const tests = new Map()
  let database = false
  for (const file of files) {
    const app = /^apps\/(api|admin|miniapp)\/(.+)$/.exec(file)
    if (file === 'docs/api/openapi.json' || file === 'packages/api-client/src/generated.ts') {
      contract = true
    } else if (/^(docs\/|设计稿\/)|\.md$/.test(file)) {
      manual.add('核对本次内容、路径和引用。')
      continue
    } else if (app) {
      modules.add(app[1])
      if (app[1] === 'api') {
        if (/^(drizzle\/|src\/database\/schema[./]|drizzle\.config)/.test(app[2])) database = true
        if (!contract && level !== 'full' && (/(^|[./-])(controller|dto)\.ts$/.test(app[2]) || app[2] === 'scripts/export-openapi.mjs')) {
          manual.add('核对接口契约是否变化，有变化时加 --contract 或复用已完成的契约检查。')
        }
      }
    } else if (file.startsWith('scripts/')) {
      modules.add('scripts')
    } else if (/^packages\/|^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig.*\.json|eslint\.config\..*|\.npmrc|\.node-version)$/.test(file)) {
      manual.add('核对实际受影响的包和消费者，列出对应文件选择回归范围。')
    } else if (/^infra\/|^\.env\.example$/.test(file)) {
      manual.add('核对配置差异，计划不授权安装、启动、迁移或部署。')
    } else {
      uncovered.push(file)
      continue
    }
    if (/\.(?:[cm]?[jt]sx?|vue)$/.test(file) && !file.includes('/uni_modules/')) lint.push(file)
    if (level === 'targeted' && testFile.test(file)) {
      const group = app && app[1] !== 'miniapp' ? app[1] : 'node'
      if (!tests.has(group)) tests.set(group, [])
      tests.get(group).push(group === 'node' ? file : app[2])
    }
  }

  if (database) manual.add('迁移、约束和事务在授权目标单独验证，计划不连接数据库。')
  if (files.some(file => /^apps\//.test(file) && !file.endsWith('.md'))) {
    manual.add('行为变更选定向测试，权限、会费、隐私、并发及微信能力按实际影响补证据。')
  }
  if (files.length) commands.push('git diff --check HEAD -- ' + paths(files))
  if (level === 'full') {
    commands.push('corepack pnpm verify')
  } else {
    if (lint.length) commands.push('corepack pnpm exec eslint -- ' + paths(lint))
    if (level === 'targeted') {
      if (!tests.size) throw new Error('定向测试请列出具体测试文件，不自动扩大为整端测试。')
      for (const [group, selected] of tests) {
        const runner = group === 'node' ? 'node --test' : 'corepack pnpm --filter @huiju/' + group + ' exec vitest run'
        commands.push(runner + ' ' + paths(selected))
      }
    }
    if (level === 'module') {
      if (!modules.size) throw new Error('模块回归请列出受影响的应用或脚本文件。')
      for (const name of modules) {
        if (name === 'scripts') {
          commands.push('corepack pnpm test:scripts')
          continue
        }
        const prefix = 'corepack pnpm --filter @huiju/' + name + ' '
        if (name !== 'admin') commands.push(prefix + 'type-check')
        commands.push(prefix + 'test')
        if (name !== 'api' || !contract) commands.push(prefix + 'build')
      }
    }
    if (database) commands.push('corepack pnpm --filter @huiju/api db:check')
    if (contract) commands.push('corepack pnpm api:check')
  }
  return { level, commands, manual: [...manual], uncovered }
}

export function parseArgs(args) {
  const files = []
  const options = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--level' && !options.level && args[i + 1]) options.level = args[++i]
    else if (arg === '--contract') options.contract = true
    else if (arg.startsWith('-')) throw new Error(usage)
    else files.push(arg)
  }
  return { files, options }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { files, options } = parseArgs(process.argv.slice(2))
    const plan = verificationPlan(files, options)
    process.stdout.write(JSON.stringify({ mode: 'plan-only', files, ...plan }, null, 2) + '\n')
    if (plan.uncovered.length) process.exitCode = 1
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  }
}
