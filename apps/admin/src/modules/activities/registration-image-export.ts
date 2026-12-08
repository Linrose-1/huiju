import type { ActivityRegistrationExportImageData } from '../../services/admin'
import { buildStoreZip, MAX_ZIP32_ENTRIES } from './registration-image-zip'

export interface RegistrationImageRenderOptions {
  title?: string
  statusLabel?: string
  maxRowsPerPage?: number
  maxCanvasWidth?: number
  maxCanvasHeight?: number
  maxCanvasArea?: number
  createCanvas?: () => CanvasLike
}

export interface CanvasTextMetricsLike {
  width: number
}

export interface CanvasContext2DLike {
  font: string
  fillStyle: string | CanvasGradient | CanvasPattern
  strokeStyle: string | CanvasGradient | CanvasPattern
  lineWidth: number
  textBaseline: CanvasTextBaseline
  textAlign: CanvasTextAlign
  scale(x: number, y: number): void
  fillRect(x: number, y: number, w: number, h: number): void
  strokeRect(x: number, y: number, w: number, h: number): void
  beginPath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  stroke(): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): CanvasTextMetricsLike
}

export interface CanvasLike {
  width: number
  height: number
  getContext(type: '2d'): CanvasContext2DLike | null
  toBlob(callback: (blob: Blob | null) => void, type?: string): void
}

export interface LaidOutRow {
  rowIndex: number
  cells: string[][]
  height: number
  continuation?: boolean
}

export interface LaidOutPage {
  pageNumber: number
  totalPages: number
  continuation: boolean
  width: number
  height: number
  scale: number
  tableWidth: number
  columnWidths: number[]
  bannerHeight: number
  titleLines: string[]
  metaText: string
  headerCells: string[][]
  headerHeight: number
  rows: LaidOutRow[]
}

export interface RegistrationImageExportResult {
  blob: Blob
  filename: string
  format: 'png' | 'zip'
  pageCount: number
}

const FONT_FAMILY = '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif'
const TITLE_FONT = `600 18px ${FONT_FAMILY}`
const META_FONT = `400 13px ${FONT_FAMILY}`
const HEADER_FONT = `600 14px ${FONT_FAMILY}`
const CELL_FONT = `400 14px ${FONT_FAMILY}`

const OUTER_PADDING_X = 24
const OUTER_PADDING_Y = 24
const CELL_PADDING_X = 12
const CELL_PADDING_Y = 10
const TITLE_LINE_HEIGHT = 26
const META_LINE_HEIGHT = 20
const TEXT_LINE_HEIGHT = 21
const MIN_HEADER_HEIGHT = 42
const MIN_ROW_HEIGHT = 40
const EMPTY_STATE_HEIGHT = 76
const BANNER_GAP = 14

const DEFAULT_MAX_ROWS_PER_PAGE = 30
const DEFAULT_MAX_CANVAS_WIDTH = 16000
const DEFAULT_MAX_CANVAS_HEIGHT = 12000
const DEFAULT_MAX_CANVAS_AREA = 64_000_000
const MIN_TABLE_WIDTH = 640
const DEFAULT_MIN_COL_WIDTH = 104
const DEFAULT_MAX_COL_WIDTH = 280

export function sanitizeExportFilenameStem(stem: string | null | undefined): string {
  const normalized = (stem ?? '')
    .split(/[\\/]/)
    .at(-1)
    ?.replace(/[<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() ?? ''
  const safe = [...normalized]
    .filter(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
    .join('')
    .replace(/\.+$/, '')
    .trim()
  return safe || '报名名单'
}

export function normalizeCellText(value: string | null | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value)
}

/**
 * Wraps text into lines that fit within `maxWidth` without ellipsis or truncation.
 * Explicit line breaks are preserved; long unbroken tokens wrap at character boundaries.
 */
export function wrapTextLines(
  text: string,
  maxWidth: number,
  measure: (sample: string) => number,
): string[] {
  if (!text) return []
  const safeWidth = Math.max(16, maxWidth)
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n')
  const lines: string[] = []

  for (const paragraph of paragraphs) {
    if (!paragraph) {
      lines.push('')
      continue
    }
    let current = ''
    for (const char of paragraph) {
      const candidate = current + char
      if (current && measure(candidate) > safeWidth) {
        lines.push(current)
        current = char
      } else {
        current = candidate
      }
    }
    if (current) lines.push(current)
  }

  return lines
}

function computeColumnWidths(
  headers: string[],
  rows: (string | null)[][],
  maxTableWidth: number,
  measureHeader: (text: string) => number,
  measureCell: (text: string) => number,
): number[] {
  const columnCount = headers.length
  if (!columnCount) return []

  const minColWidth = Math.min(DEFAULT_MIN_COL_WIDTH, Math.max(64, Math.floor(maxTableWidth / columnCount)))
  const maxColWidth = columnCount <= 4
    ? Math.min(360, Math.max(DEFAULT_MAX_COL_WIDTH, Math.floor(maxTableWidth / columnCount)))
    : DEFAULT_MAX_COL_WIDTH

  const desired = headers.map((header, colIndex) => {
    let best = measureHeader(header) + CELL_PADDING_X * 2 + 4
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const cell = normalizeCellText(rows[rowIndex]?.[colIndex])
      if (!cell) continue
      const firstLine = cell.split(/\r?\n/, 1)[0] ?? ''
      const sample = firstLine.length > 48 ? firstLine.slice(0, 48) : firstLine
      const width = measureCell(sample) + CELL_PADDING_X * 2 + 4
      if (width > best) best = width
      if (best >= maxColWidth) {
        best = maxColWidth
        break
      }
    }
    return Math.ceil(Math.max(minColWidth, Math.min(maxColWidth, best)))
  })

  let total = desired.reduce((sum, width) => sum + width, 0)
  if (total < MIN_TABLE_WIDTH && total < maxTableWidth) {
    const target = Math.min(MIN_TABLE_WIDTH, maxTableWidth)
    const extra = Math.floor((target - total) / columnCount)
    for (let i = 0; i < columnCount; i++) desired[i] = desired[i]! + extra
    desired[columnCount - 1] = desired[columnCount - 1]! + (target - total - extra * columnCount)
    total = target
  }

  if (total > maxTableWidth) {
    const ratio = maxTableWidth / total
    const scaled = desired.map(width => Math.max(48, Math.floor(width * ratio)))
    let scaledTotal = scaled.reduce((sum, width) => sum + width, 0)
    // Trim any rounding overflow from the widest columns first
    while (scaledTotal > maxTableWidth) {
      let widestIndex = 0
      for (let i = 1; i < scaled.length; i++) {
        if (scaled[i]! > scaled[widestIndex]!) widestIndex = i
      }
      if (scaled[widestIndex]! <= 48) break
      scaled[widestIndex] = scaled[widestIndex]! - 1
      scaledTotal -= 1
    }
    return scaled
  }

  return desired
}

export function layoutRegistrationPages(
  data: ActivityRegistrationExportImageData,
  measure: (font: string, text: string) => number,
  options: RegistrationImageRenderOptions = {},
): LaidOutPage[] {
  const headers = data.headers
  if (!headers.length) throw new Error('没有可导出的列，请重新选择后再试。')

  const maxRowsPerPage = Math.max(1, options.maxRowsPerPage ?? DEFAULT_MAX_ROWS_PER_PAGE)
  const maxCanvasWidth = options.maxCanvasWidth ?? DEFAULT_MAX_CANVAS_WIDTH
  const maxCanvasHeight = options.maxCanvasHeight ?? DEFAULT_MAX_CANVAS_HEIGHT
  const maxCanvasArea = options.maxCanvasArea ?? DEFAULT_MAX_CANVAS_AREA
  const maxTableWidth = Math.max(320, maxCanvasWidth - OUTER_PADDING_X * 2)

  const measureHeader = (text: string) => measure(HEADER_FONT, text)
  const measureCell = (text: string) => measure(CELL_FONT, text)
  const measureTitle = (text: string) => measure(TITLE_FONT, text)

  const columnWidths = computeColumnWidths(headers, data.rows, maxTableWidth, measureHeader, measureCell)
  const tableWidth = columnWidths.reduce((sum, width) => sum + width, 0)
  const pageWidth = tableWidth + OUTER_PADDING_X * 2

  const heading = (options.title?.trim() || sanitizeExportFilenameStem(data.filenameStem))
  const titleLines = wrapTextLines(heading, Math.max(240, tableWidth - 180), measureTitle)
  const bannerHeight = Math.max(1, titleLines.length) * TITLE_LINE_HEIGHT + META_LINE_HEIGHT + BANNER_GAP

  const headerCells = headers.map((header, index) =>
    wrapTextLines(normalizeCellText(header), columnWidths[index]! - CELL_PADDING_X * 2, measureHeader),
  )
  const headerLines = Math.max(1, ...headerCells.map(lines => lines.length))
  const headerHeight = Math.max(MIN_HEADER_HEIGHT, headerLines * TEXT_LINE_HEIGHT + CELL_PADDING_Y * 2)

  const laidOutRows: LaidOutRow[] = data.rows.map((row, rowIndex) => {
    const cells = headers.map((_, colIndex) =>
      wrapTextLines(normalizeCellText(row[colIndex]), columnWidths[colIndex]! - CELL_PADDING_X * 2, measureCell),
    )
    const maxLines = Math.max(1, ...cells.map(lines => lines.length))
    const height = Math.max(MIN_ROW_HEIGHT, maxLines * TEXT_LINE_HEIGHT + CELL_PADDING_Y * 2)
    return { rowIndex, cells, height }
  })

  const chromeHeight = OUTER_PADDING_Y * 2 + bannerHeight + headerHeight
  const areaLimitedHeight = Math.floor(maxCanvasArea / pageWidth)
  const effectiveMaxPageHeight = Math.max(chromeHeight + MIN_ROW_HEIGHT, Math.min(maxCanvasHeight, areaLimitedHeight))
  const availableRowsHeight = Math.max(MIN_ROW_HEIGHT, effectiveMaxPageHeight - chromeHeight)
  const maxLinesPerSlice = Math.max(1, Math.floor((availableRowsHeight - CELL_PADDING_Y * 2) / TEXT_LINE_HEIGHT))

  const pageBuckets: { rows: LaidOutRow[]; continuation: boolean }[] = []
  if (!laidOutRows.length) {
    pageBuckets.push({ rows: [], continuation: false })
  } else {
    let bucket: LaidOutRow[] = []
    let bucketHeight = 0
    for (const row of laidOutRows) {
      if (row.height > availableRowsHeight) {
        if (bucket.length) {
          pageBuckets.push({ rows: bucket, continuation: false })
          bucket = []
          bucketHeight = 0
        }
        const totalLines = Math.max(1, ...row.cells.map(lines => lines.length))
        for (let start = 0; start < totalLines; start += maxLinesPerSlice) {
          const sliceCells = row.cells.map(lines => lines.slice(start, start + maxLinesPerSlice))
          const sliceMaxLines = Math.max(1, ...sliceCells.map(lines => lines.length))
          const sliceHeight = Math.max(MIN_ROW_HEIGHT, sliceMaxLines * TEXT_LINE_HEIGHT + CELL_PADDING_Y * 2)
          const continuation = start > 0
          pageBuckets.push({
            rows: [{ rowIndex: row.rowIndex, cells: sliceCells, height: sliceHeight, continuation }],
            continuation,
          })
        }
        continue
      }
      const exceedsCount = bucket.length >= maxRowsPerPage
      const exceedsHeight = bucket.length > 0 && bucketHeight + row.height > availableRowsHeight
      if (exceedsCount || exceedsHeight) {
        pageBuckets.push({ rows: bucket, continuation: false })
        bucket = []
        bucketHeight = 0
      }
      bucket.push(row)
      bucketHeight += row.height
    }
    if (bucket.length) pageBuckets.push({ rows: bucket, continuation: false })
  }

  const totalPages = pageBuckets.length
  const totalRows = data.rows.length
  const statusPart = options.statusLabel ? `筛选：${options.statusLabel} · ` : ''

  return pageBuckets.map(({ rows: pageRows, continuation }, index) => {
    const pageNumber = index + 1
    const bodyHeight = pageRows.length
      ? pageRows.reduce((sum, row) => sum + row.height, 0)
      : EMPTY_STATE_HEIGHT
    const logicalHeight = chromeHeight + bodyHeight
    const maxScaleByWidth = maxCanvasWidth / pageWidth
    const maxScaleByHeight = maxCanvasHeight / logicalHeight
    const maxScaleByArea = Math.sqrt(maxCanvasArea / (pageWidth * logicalHeight))
    const scale = Math.max(1, Math.min(2, Math.floor(Math.min(maxScaleByWidth, maxScaleByHeight, maxScaleByArea) * 2) / 2))
    const metaText = `${statusPart}共 ${totalRows} 条记录 · 第 ${pageNumber} / ${totalPages} 页${continuation ? '（续）' : ''}`
    return {
      pageNumber,
      totalPages,
      continuation,
      width: pageWidth,
      height: logicalHeight,
      scale,
      tableWidth,
      columnWidths,
      bannerHeight,
      titleLines,
      metaText,
      headerCells,
      headerHeight,
      rows: pageRows,
    }
  })
}

function defaultCreateCanvas(): CanvasLike {
  if (typeof globalThis.document?.createElement !== 'function') {
    throw new Error('当前环境不支持生成图片，请在浏览器中重试。')
  }
  return globalThis.document.createElement('canvas') as unknown as CanvasLike
}

function canvasToPngBlob(canvas: CanvasLike): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob && blob.size > 0) resolve(blob)
      else reject(new Error('图片生成失败，请重试。'))
    }, 'image/png')
  })
}

function drawPage(ctx: CanvasContext2DLike, page: LaidOutPage) {
  ctx.scale(page.scale, page.scale)

  // Background
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, page.width, page.height)

  // Banner: activity title + page info
  let y = OUTER_PADDING_Y
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  ctx.font = TITLE_FONT
  ctx.fillStyle = '#1f2329'
  for (const line of page.titleLines) {
    ctx.fillText(line, OUTER_PADDING_X, y)
    y += TITLE_LINE_HEIGHT
  }
  ctx.font = META_FONT
  ctx.fillStyle = '#606266'
  ctx.fillText(page.metaText, OUTER_PADDING_X, y + 2)

  // Table header
  const tableTop = OUTER_PADDING_Y + page.bannerHeight
  ctx.fillStyle = '#f5f7fa'
  ctx.fillRect(OUTER_PADDING_X, tableTop, page.tableWidth, page.headerHeight)

  ctx.font = HEADER_FONT
  ctx.fillStyle = '#1f2329'
  let x = OUTER_PADDING_X
  for (let col = 0; col < page.columnWidths.length; col++) {
    const colWidth = page.columnWidths[col]!
    const lines = page.headerCells[col]!
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i]!, x + CELL_PADDING_X, tableTop + CELL_PADDING_Y + i * TEXT_LINE_HEIGHT)
    }
    x += colWidth
  }

  // Table body
  let rowTop = tableTop + page.headerHeight
  if (!page.rows.length) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(OUTER_PADDING_X, rowTop, page.tableWidth, EMPTY_STATE_HEIGHT)
    ctx.font = CELL_FONT
    ctx.fillStyle = '#909399'
    ctx.textAlign = 'center'
    ctx.fillText('暂无符合条件的报名记录', OUTER_PADDING_X + page.tableWidth / 2, rowTop + Math.floor((EMPTY_STATE_HEIGHT - TEXT_LINE_HEIGHT) / 2))
    ctx.textAlign = 'left'
    rowTop += EMPTY_STATE_HEIGHT
  } else {
    ctx.font = CELL_FONT
    for (let r = 0; r < page.rows.length; r++) {
      const row = page.rows[r]!
      if (r % 2 === 1) {
        ctx.fillStyle = '#fafbfc'
        ctx.fillRect(OUTER_PADDING_X, rowTop, page.tableWidth, row.height)
      }
      ctx.fillStyle = '#303133'
      let cellX = OUTER_PADDING_X
      for (let col = 0; col < page.columnWidths.length; col++) {
        const colWidth = page.columnWidths[col]!
        const lines = row.cells[col]!
        for (let i = 0; i < lines.length; i++) {
          if (lines[i]) {
            ctx.fillText(lines[i]!, cellX + CELL_PADDING_X, rowTop + CELL_PADDING_Y + i * TEXT_LINE_HEIGHT)
          }
        }
        cellX += colWidth
      }
      rowTop += row.height
    }
  }

  // Grid borders
  const tableBottom = rowTop
  ctx.strokeStyle = '#dcdfe6'
  ctx.lineWidth = 1
  ctx.strokeRect(OUTER_PADDING_X + 0.5, tableTop + 0.5, page.tableWidth - 1, tableBottom - tableTop - 1)

  // Horizontal lines
  ctx.beginPath()
  let lineY = tableTop + page.headerHeight
  ctx.moveTo(OUTER_PADDING_X, lineY + 0.5)
  ctx.lineTo(OUTER_PADDING_X + page.tableWidth, lineY + 0.5)
  for (let r = 0; r < page.rows.length - 1; r++) {
    lineY += page.rows[r]!.height
    ctx.moveTo(OUTER_PADDING_X, lineY + 0.5)
    ctx.lineTo(OUTER_PADDING_X + page.tableWidth, lineY + 0.5)
  }
  // Vertical lines (header always; body when rows exist)
  const verticalBottom = page.rows.length ? tableBottom : tableTop + page.headerHeight
  let lineX = OUTER_PADDING_X
  for (let col = 0; col < page.columnWidths.length - 1; col++) {
    lineX += page.columnWidths[col]!
    ctx.moveTo(lineX + 0.5, tableTop)
    ctx.lineTo(lineX + 0.5, verticalBottom)
  }
  ctx.stroke()
}

export async function renderRegistrationTableExport(
  data: ActivityRegistrationExportImageData,
  options: RegistrationImageRenderOptions = {},
): Promise<RegistrationImageExportResult> {
  const createCanvas = options.createCanvas ?? defaultCreateCanvas
  const measureCanvas = createCanvas()
  let pages: LaidOutPage[]
  try {
    const measureCtx = measureCanvas.getContext('2d')
    if (!measureCtx) throw new Error('浏览器画布初始化失败，请重试。')
    pages = layoutRegistrationPages(
      data,
      (font, text) => {
        measureCtx.font = font
        return measureCtx.measureText(text).width
      },
      options,
    )
  } finally {
    measureCanvas.width = 0
    measureCanvas.height = 0
  }

  if (pages.length > MAX_ZIP32_ENTRIES) {
    throw new Error(`导出图片页数超过 ZIP 压缩包上限（最多 ${MAX_ZIP32_ENTRIES} 页），请减少导出列或筛选后重试。`)
  }
  const stem = sanitizeExportFilenameStem(data.filenameStem)
  const pngBlobs: Blob[] = []

  for (const page of pages) {
    const canvas = createCanvas()
    try {
      canvas.width = Math.ceil(page.width * page.scale)
      canvas.height = Math.ceil(page.height * page.scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('浏览器画布初始化失败，请重试。')
      drawPage(ctx, page)
      pngBlobs.push(await canvasToPngBlob(canvas))
    } finally {
      canvas.width = 0
      canvas.height = 0
    }
  }

  if (pngBlobs.length === 1) {
    return {
      blob: pngBlobs[0]!,
      filename: `${stem}.png`,
      format: 'png',
      pageCount: 1,
    }
  }

  const digits = Math.max(2, String(pngBlobs.length).length)
  const entries = await Promise.all(
    pngBlobs.map(async (blob, index) => ({
      name: `page-${String(index + 1).padStart(digits, '0')}.png`,
      data: new Uint8Array(await blob.arrayBuffer()),
    })),
  )
  const zipBytes = buildStoreZip(entries)
  return {
    blob: new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' }),
    filename: `${stem}.zip`,
    format: 'zip',
    pageCount: pngBlobs.length,
  }
}
