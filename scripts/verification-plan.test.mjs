import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'
import { parseArgs, verificationPlan } from './verification-plan.mjs'

const targeted = { level: 'targeted' }
const regression = { level: 'module' }
const admin = 'apps/admin/src/App.vue'
const mini = 'apps/miniapp/src/pages/mine/index.vue'
const api = 'apps/api/src/flow/activity.ts'
const contract = 'corepack pnpm api:check'
const verify = 'corepack pnpm verify'

test('documentation and design changes only check the explicit paths', () => {
  const plan = verificationPlan(['docs/README.md', '设计稿/版本 1.png', 'docs/README.md'])
  assert.equal(plan.level, 'basic')
  assert.deepEqual(plan.commands, ["git diff --check HEAD -- 'docs/README.md' '设计稿/版本 1.png'"])
})

test('a visual edit or API message does not schedule builds, suites or whole-repo lint', () => {
  const plan = verificationPlan([mini, admin, api, mini, 'apps/miniapp/src/pages.json'])
  assert.equal(plan.commands.length, 2)
  assert.equal(plan.commands[1], "corepack pnpm exec eslint -- '" + mini + "' '" + admin + "' '" + api + "'")
})

test('targeted mode groups only the named tests by runner, normalizing Windows paths', () => {
  const files = [api, 'apps\\api\\test\\circle.spec.ts', 'apps/api/test/circle-http.spec.ts',
    'apps/admin/test/admin.test.ts', 'apps/miniapp/test/avatar-area.test.mjs', 'scripts/verification-plan.test.mjs']
  assert.deepEqual(verificationPlan(files, targeted).commands.slice(2), [
    "corepack pnpm --filter @huiju/api exec vitest run 'test/circle.spec.ts' 'test/circle-http.spec.ts'",
    "corepack pnpm --filter @huiju/admin exec vitest run 'test/admin.test.ts'",
    "node --test 'apps/miniapp/test/avatar-area.test.mjs' 'scripts/verification-plan.test.mjs'",
  ])
  assert.throws(() => verificationPlan([api], targeted), /具体测试文件/)
})

test('module mode deduplicates each app and uses the admin build for type checking', () => {
  const plan = verificationPlan([admin, 'apps/admin/src/main.ts', mini], regression)
  assert.deepEqual(plan.commands.slice(2), [
    'corepack pnpm --filter @huiju/admin test', 'corepack pnpm --filter @huiju/admin build',
    'corepack pnpm --filter @huiju/miniapp type-check', 'corepack pnpm --filter @huiju/miniapp test',
    'corepack pnpm --filter @huiju/miniapp build',
  ])
  assert.deepEqual(verificationPlan(['scripts/verification-plan.mjs'], regression).commands.slice(2), ['corepack pnpm test:scripts'])
})

test('contract artifacts and explicit contract changes use one API build', () => {
  const dto = 'apps/api/src/flow/dto.ts'
  assert.ok(verificationPlan([dto]).manual.some(item => item.includes('--contract')))
  assert.deepEqual(verificationPlan([dto], { contract: true }).commands.slice(2), [contract])
  const plan = verificationPlan([dto, 'docs/api/openapi.json', 'packages/api-client/src/generated.ts'], regression)
  assert.deepEqual(plan.commands.slice(2), [
    'corepack pnpm --filter @huiju/api type-check', 'corepack pnpm --filter @huiju/api test', contract,
  ])
  assert.ok(!verificationPlan(['packages/api-client/src/index.ts']).commands.includes(contract))
})

test('schema and migrations retain one static DB check without implicitly running a migration', () => {
  const plan = verificationPlan(['apps/api/src/database/schema/members.ts', 'apps/api/drizzle/0002.sql'])
  assert.deepEqual(plan.commands.slice(2), ['corepack pnpm --filter @huiju/api db:check'])
  assert.ok(plan.manual.some(item => item.includes('授权目标')))
})

test('shared changes require impact selection and full mode is explicit', () => {
  const files = ['package.json', 'pnpm-lock.yaml', 'packages/shared/src/index.ts']
  assert.ok(!verificationPlan(files).commands.includes(verify))
  assert.throws(() => verificationPlan(files, regression), /受影响/)
  assert.deepEqual(verificationPlan([], { level: 'full' }).commands, [verify])
  const plan = verificationPlan([...files, admin, 'apps/api/drizzle/0002.sql', 'docs/api/openapi.json'], { level: 'full' })
  assert.deepEqual(plan.commands.slice(1), [verify])
  assert.ok(plan.manual.some(item => item.includes('数据库')))
})

test('the full workflow retains checks and does not run the admin type check twice', () => {
  const scripts = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')).scripts
  const root = scripts('../package.json')
  assert.match(root.verify, /--filter "!@huiju\/admin".*type-check/)
  assert.match(root.verify, /pnpm test && pnpm build .*db:check .*check-api-contract\.mjs/)
  assert.match(scripts('../apps/admin/package.json').build, /vue-tsc --noEmit && vite build/)
})

test('CLI accepts explicit options and rejects ambiguous or missing selections', () => {
  assert.deepEqual(parseArgs(['--level', 'targeted', api, '--contract']), { files: [api], options: { ...targeted, contract: true } })
  for (const args of [['--level'], ['--level', 'module', '--level', 'full'], ['--bad']]) {
    assert.throws(() => parseArgs(args), /用法/)
  }
  assert.throws(() => verificationPlan([]), /用法/)
  assert.throws(() => verificationPlan([api], { level: 'all' }), /用法/)
})

test('unknown paths are reported, quoted file names are literal and paths outside the repository are rejected', () => {
  assert.deepEqual(verificationPlan(['unknown.cfg']).uncovered, ['unknown.cfg'])
  assert.deepEqual(verificationPlan(["docs/a'b.md"]).commands, ["git diff --check HEAD -- 'docs/a''b.md'"])
  for (const file of ['../secret', 'C:\\outside', '/outside', 'apps\\api\\..\\outside', 'docs/a\nb', 'scripts/*.test.mjs']) {
    assert.throws(() => verificationPlan([file]), /相对路径/)
  }
})
