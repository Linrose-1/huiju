import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { isolatedTestDatabaseUrl } from './local-test-support.mjs'

const apiRoot = fileURLToPath(new URL('../', import.meta.url))

try {
  if (process.argv[2] !== '--prepare-and-run' || (process.env.NODE_ENV ?? 'development') !== 'development') {
    throw new Error('Explicit development --prepare-and-run required')
  }
  const testUrl = isolatedTestDatabaseUrl(process.env)
  const child = spawnSync(process.execPath, [resolve(apiRoot, 'node_modules/vitest/vitest.mjs'), 'run', 'test/circle-database.spec.ts'], {
    cwd: apiRoot,
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, DATABASE_URL: '', TEST_DATABASE_URL: testUrl, HUIJU_DB_TEST: 'circle-isolated' },
  })
  if (child.error) throw child.error
  process.exitCode = child.status ?? 1
} catch (error) {
  process.stderr.write(`Isolated circle test failed: ${error instanceof Error ? error.message : 'unknown error'}\n`)
  process.exitCode = 1
}
