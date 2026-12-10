export const legalRichPrefix = 'legal-rich-v1\n'

type Inline = { text: string; bold?: true; href?: string }
type Paragraph = { type: 'p' | 'h2' | 'h3'; content: Inline[] }
type List = { type: 'ul' | 'ol'; items: Inline[][] }
type Block = Paragraph | List

export function legalLink(value: string) {
  if (!/^https:\/\//i.test(value) || /[\s\\]/.test(value)
    || Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return undefined
  try {
    const url = new URL(value)
    if (url.hostname.includes('.') && !/^[\d.]+$/.test(url.hostname) && !/\.(local|localhost)\.?$/i.test(url.hostname)
      && !url.username && !url.password) return url.href
  } catch { return undefined }
}

function inlineValues(values: unknown): Inline[] {
  if (!Array.isArray(values)) return []
  return values.flatMap(value => {
    if (!value || typeof value.text !== 'string') return []
    const href = typeof value.href === 'string' ? legalLink(value.href) : undefined
    return [{ text: value.text, ...(value.bold === true ? { bold: true as const } : {}), ...(href ? { href } : {}) }]
  })
}

export function legalBlocks(value: string): Block[] {
  if (value.startsWith(legalRichPrefix)) {
    try {
      const blocks: unknown = JSON.parse(value.slice(legalRichPrefix.length))
      if (Array.isArray(blocks)) {
        return blocks.flatMap<Block>(block => {
          if (block?.type === 'ul' || block?.type === 'ol') {
            return [{ type: block.type, items: Array.isArray(block.items) ? block.items.map(inlineValues) : [] }]
          }
          if (block?.type === 'p' || block?.type === 'h2' || block?.type === 'h3') {
            return [{ type: block.type, content: inlineValues(block.content) }]
          }
          return []
        })
      }
    } catch { /* A malformed value can still be read as literal text. */ }
  }
  return value ? value.split(/\r\n?|\n/).map(text => ({ type: 'p', content: text ? [{ text }] : [] })) : []
}

const ignored = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH', 'NOSCRIPT'])
const blockTags = new Set(['DIV', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'OL', 'UL'])

function readInline(nodes: NodeListOf<ChildNode> | ChildNode[], context: Omit<Inline, 'text'> = {}): Inline[] {
  const result: Inline[] = []
  function visit(node: ChildNode, marks: Omit<Inline, 'text'>) {
    if (node.nodeType === 3) {
      const text = node.textContent?.replace(/\u00a0/g, ' ') ?? ''
      const previous = result.at(-1)
      if (previous && previous.bold === marks.bold && previous.href === marks.href) previous.text += text
      else if (text) result.push({ text, ...marks })
      return
    }
    if (node.nodeType !== 1) return
    const element = node as HTMLElement
    const tag = element.tagName
    if (ignored.has(tag)) return
    if (tag === 'BR') { result.push({ text: '\n', ...marks }); return }
    const bold = marks.bold || tag === 'B' || tag === 'STRONG' || /^(bold|[6-9]00)$/.test(element.style?.fontWeight ?? '')
    const href = tag === 'A' ? legalLink(element.getAttribute('href') ?? '') : marks.href
    for (const child of element.childNodes) visit(child, { ...(bold ? { bold: true } : {}), ...(href ? { href } : {}) })
  }
  for (const node of nodes) visit(node, context)
  return result.length === 1 && result[0]?.text === '\n' ? [] : result
}

export function blocksFromDom(container: ParentNode): Block[] {
  const blocks: Block[] = []
  let loose: ChildNode[] = []
  function flush() {
    if (!loose.length) return
    blocks.push({ type: 'p', content: readInline(loose) })
    loose = []
  }
  function visit(parent: ParentNode) {
    for (const node of parent.childNodes) {
      const tag = node.nodeType === 1 ? (node as Element).tagName : ''
      if (ignored.has(tag)) continue
      if (!blockTags.has(tag)) {
        if (tag || node.textContent?.trim() || loose.length) loose.push(node)
        continue
      }
      flush()
      const element = node as HTMLElement
      if (tag === 'UL' || tag === 'OL') {
        const items = Array.from(element.children).filter(child => child.tagName === 'LI').map(child => readInline(child.childNodes))
        if (items.length) blocks.push({ type: tag === 'UL' ? 'ul' : 'ol', items })
      } else if (!/^H[1-6]$/.test(tag) && Array.from(element.children).some(child => blockTags.has(child.tagName))) {
        visit(element)
        flush()
      } else {
        const type = /^H[12]$/.test(tag) ? 'h2' : /^H[3-6]$/.test(tag) ? 'h3' : 'p'
        blocks.push({ type, content: readInline(element.childNodes) })
      }
    }
  }
  visit(container)
  flush()
  return blocks
}

export function serializeLegalBlocks(blocks: Block[]) {
  const hasContent = (inlines: Inline[]) => inlines.some(part => part.text.trim())
  const cleaned = blocks.flatMap<Block>(block => {
    if (!('items' in block)) return [block]
    const items = block.items.filter(hasContent)
    return items.length ? [{ ...block, items }] : []
  })
  while (cleaned.length) {
    const last = cleaned.at(-1)!
    if ('items' in last || hasContent(last.content)) break
    cleaned.pop()
  }
  return cleaned.length ? legalRichPrefix + JSON.stringify(cleaned) : ''
}

function appendInline(parent: HTMLElement, inlines: Inline[]) {
  for (const part of inlines) {
    const document = parent.ownerDocument
    let child: Node = document.createTextNode(part.text)
    if (part.bold) {
      const strong = document.createElement('strong')
      strong.append(child)
      child = strong
    }
    if (part.href) {
      const link = document.createElement('a')
      link.href = part.href
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.append(child)
      child = link
    }
    parent.append(child)
  }
  if (!inlines.length) parent.append(parent.ownerDocument.createElement('br'))
}

export function renderLegalBlocks(container: HTMLElement, blocks: Block[]) {
  const fragment = container.ownerDocument.createDocumentFragment()
  for (const block of blocks) {
    const element = container.ownerDocument.createElement(block.type)
    if ('items' in block) {
      for (const parts of block.items) {
        const item = container.ownerDocument.createElement('li')
        appendInline(item, parts)
        element.append(item)
      }
    } else {
      appendInline(element, block.content)
    }
    fragment.append(element)
  }
  container.replaceChildren(fragment)
}
