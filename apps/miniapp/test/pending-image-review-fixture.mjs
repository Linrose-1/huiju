import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { URL } from 'node:url'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/services/pending-image-review.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const load = new Function('require', 'exports', code)

export function pendingImageReviewFixture(ApiError, session = {}) {
  const exports = {}
  const dependencies = {
    '@/services/api': { ApiError },
    '@/services/api/environment': { mediaUrl: url => url },
    '@/stores/session': { useSessionStore: () => session },
  }
  load(id => dependencies[id] ?? require(id), exports)
  return exports
}
