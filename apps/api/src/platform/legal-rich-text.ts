import { isIP } from 'node:net'
import { fail } from '../common/errors.js'
import type { LegalDocumentDto } from './dto.js'

const prefix = 'legal-rich-v1\n'
type Run = { text: string; bold?: true; href?: string }
type Block =
  | { type: 'p' | 'h2' | 'h3'; content: Run[] }
  | { type: 'ul' | 'ol'; items: Run[][] }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function httpsLink(value: unknown): value is string {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value) || /[\p{White_Space}\p{Cc}\\]/u.test(value)) return false
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/\.$/, '')
    return url.protocol === 'https:' && !url.username && !url.password && !isIP(host) &&
      host.includes('.') && !/\.(?:localhost|local)$/i.test(host)
  } catch {
    return false
  }
}

function readRuns(value: unknown): Run[] | undefined {
  if (!Array.isArray(value)) return
  const runs: Run[] = []
  for (const item of value) {
    if (!record(item) || Object.keys(item).some(key => !['text', 'bold', 'href'].includes(key))) return
    if (typeof item.text !== 'string' || ('bold' in item && item.bold !== true)) return
    if ('href' in item && (!httpsLink(item.href) || !item.text.trim())) return
    const run: Run = { text: item.text }
    if (item.bold === true) run.bold = true
    if (typeof item.href === 'string') run.href = item.href
    runs.push(run)
  }
  return runs
}

function readRich(text: string): Block[] | undefined {
  let value: unknown
  try { value = JSON.parse(text.slice(prefix.length)) }
  catch { return }
  if (!Array.isArray(value)) return
  const blocks: Block[] = []
  for (const block of value) {
    if (!record(block) || Object.keys(block).length !== 2) return
    const { type } = block
    if (type === 'p' || type === 'h2' || type === 'h3') {
      const content = readRuns(block.content)
      if (!content) return
      blocks.push({ type, content })
    } else if (type === 'ul' || type === 'ol') {
      if (!Array.isArray(block.items) || !block.items.length) return
      const items: Run[][] = []
      for (const item of block.items) {
        const runs = readRuns(item)
        if (!runs?.some(run => run.text.trim())) return
        items.push(runs)
      }
      blocks.push({ type, items })
    } else {
      return
    }
  }
  return blocks
}

function plainText(blocks: Block[]) {
  const runsText = (runs: Run[]) => runs.map(run => run.href && run.text !== run.href
    ? `${run.text}（${run.href}）` : run.text).join('')
  return blocks.map(block => 'content' in block ? runsText(block.content) : block.items.map((item, index) =>
    `${block.type === 'ol' ? `${index + 1}.` : '•'} ${runsText(item)}`).join('\n')).join('\n')
}

export function normalizeLegalBody(input: string) {
  const text = input.trim()
  if (!text.startsWith(prefix) && text !== prefix.trimEnd()) return text
  const blocks = readRich(text)
  if (!blocks || !plainText(blocks).trim()) {
    fail('INVALID_LEGAL_RICH_BODY', '协议排版无效，请检查标题、列表及 HTTPS 链接后重试', 400)
  }
  return prefix + JSON.stringify(blocks)
}

export function presentLegalDocument(version: string, title: string, text: string): LegalDocumentDto {
  const blocks = text.startsWith(prefix) ? readRich(text) : undefined
  return blocks ? { version, title, body: plainText(blocks), richBody: text } : { version, title, body: text }
}
