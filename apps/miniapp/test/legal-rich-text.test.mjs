import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'
import ts from 'typescript'

const source = readFileSync(new URL('../src/services/legal-rich-text.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const exports = {}
new Function('exports', outputText)(exports)
const { legalDocumentRows } = exports
const document = blocks => 'legal-rich-v1\n' + JSON.stringify(blocks)

test('formats headings, emphasis, lists and HTTPS links for the shared reader', () => {
  const title = [{ text: '个人信息处理' }]
  const link = { text: '隐私说明', href: 'https://example.com/privacy?a=1&b=2' }
  const emphasized = { text: '用户自主选择', bold: true }
  assert.deepEqual(legalDocumentRows(document([
    { type: 'h2', content: title },
    { type: 'h3', content: [{ text: '你的权利' }] },
    { type: 'p', content: [{ text: '阅读' }, link, { text: '\n' }, emphasized] },
    { type: 'ul', items: [[emphasized], [link]] },
    { type: 'ol', items: [[{ text: '第一项' }], [{ text: '第二项' }]] },
    { type: 'ol', items: [[{ text: '重新编号' }]] },
  ])), [
    { type: 'h2', content: title },
    { type: 'h3', content: [{ text: '你的权利' }] },
    { type: 'p', content: [{ text: '阅读' }, link, { text: '\n' }, emphasized] },
    { type: 'item', marker: '•', content: [emphasized] },
    { type: 'item', marker: '•', content: [link] },
    { type: 'item', marker: '1.', content: [{ text: '第一项' }] },
    { type: 'item', marker: '2.', content: [{ text: '第二项' }] },
    { type: 'item', marker: '1.', content: [{ text: '重新编号' }] },
  ])
})

test('legacy and unreadable rich bodies fall back and unsafe destinations stay inert text', () => {
  assert.equal(legalDocumentRows(), null)
  assert.equal(legalDocumentRows('旧版协议\n下一段'), null)
  assert.equal(legalDocumentRows('legal-rich-v1\n{'), null)
  assert.equal(legalDocumentRows(document([{ type: 'ul', items: [null] }])), null)
  const label = '<strong>原样显示</strong>'
  const invalid = ['http://example.com', '//example.com', 'javascript:void(0)', 'https://name@example.com', 'https://example.com\\other']
  assert.deepEqual(legalDocumentRows(document([
    { type: 'p', content: invalid.map(href => ({ text: label, href })) },
  ])), [{ type: 'p', content: invalid.map(() => ({ text: label })) }])
})
