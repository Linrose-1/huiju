import * as vue from 'vue'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import ts from 'typescript'

// Existing page tests run with no selected SaaS community.
export function spaceDependency(name, session = {}) {
  if (name === '@/services/scoped-media') return { useScopedMedia: () => ({ source: value=>value, reset() {}, recover() {} }) }
  if (name !== '@/services/space-context' && name !== './space-context') return undefined
  const source = readFileSync(new URL('../src/services/space-context.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const exports = {}
  new Function('require','exports',code)(key => key === 'vue' ? vue : { useSessionStore:()=>session },exports)
  return exports
}
