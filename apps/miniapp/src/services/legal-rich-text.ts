const prefix = 'legal-rich-v1\n'

type Segment = { text: string; bold?: true; href?: string }
type Row = { type: 'p' | 'h2' | 'h3' | 'item'; marker?: string; content: Segment[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseSegments(value: unknown): Segment[] | null {
  if (!Array.isArray(value)) return null
  const segments: Segment[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.text !== 'string') return null
    const segment: Segment = { text: item.text }
    if (item.bold === true) segment.bold = true
    // WeChat exposes clipboard access but does not support opening arbitrary web-view hosts.
    if (typeof item.href === 'string'
      && /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:[/?#][^\s<>"\\]*)?$/i.test(item.href)
      && !Array.from(item.href).some(character => character.charCodeAt(0) < 32)) segment.href = item.href
    segments.push(segment)
  }
  return segments
}

export function legalDocumentRows(richBody?: string): Row[] | null {
  if (typeof richBody !== 'string' || !richBody.startsWith(prefix)) return null
  let blocks: unknown
  try { blocks = JSON.parse(richBody.slice(prefix.length)) } catch { return null }
  if (!Array.isArray(blocks) || !blocks.length) return null

  const rows: Row[] = []
  for (const block of blocks) {
    if (!isRecord(block)) return null
    const type = block.type
    if (type === 'p' || type === 'h2' || type === 'h3') {
      const content = parseSegments(block.content)
      if (!content) return null
      rows.push({ type, content })
    } else if (type === 'ul' || type === 'ol') {
      if (!Array.isArray(block.items)) return null
      for (const [index, item] of block.items.entries()) {
        const content = parseSegments(item)
        if (!content) return null
        rows.push({ type: 'item', content, marker: type === 'ol' ? String(index + 1) + '.' : '•' })
      }
    } else return null
  }
  return rows.length ? rows : null
}
