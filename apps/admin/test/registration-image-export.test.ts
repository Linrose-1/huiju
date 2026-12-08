import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import {
  layoutRegistrationPages,
  renderRegistrationTableExport,
  wrapTextLines,
  type CanvasContext2DLike,
  type CanvasLike,
} from '../src/modules/activities/registration-image-export'
import { buildStoreZip, crc32 } from '../src/modules/activities/registration-image-zip'

interface DrawnRecord {
  texts: string[]
  width: number
  height: number
  released: boolean
}

function createFakeCanvasFactory(records: DrawnRecord[]) {
  return (): CanvasLike => {
    const texts: string[] = []
    let maxWidth = 0
    let maxHeight = 0
    const ctx: CanvasContext2DLike = {
      font: '400 14px sans-serif',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      textBaseline: 'top',
      textAlign: 'left',
      scale() {},
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      fillText(text: string) { texts.push(text) },
      measureText(text: string) {
        let width = 0
        for (const char of text) width += char.charCodeAt(0) > 127 ? 14 : 8
        return { width }
      },
    }
    const record: DrawnRecord = { texts, width: 0, height: 0, released: false }
    records.push(record)
    let width = 0
    let height = 0
    return {
      get width() { return width },
      set width(value: number) {
        width = value
        if (value > maxWidth) maxWidth = value
        record.width = maxWidth
        if (width === 0 && height === 0) record.released = true
      },
      get height() { return height },
      set height(value: number) {
        height = value
        if (value > maxHeight) maxHeight = value
        record.height = maxHeight
        if (width === 0 && height === 0) record.released = true
      },
      getContext(type: '2d') { return type === '2d' ? ctx : null },
      toBlob(callback: (blob: Blob | null) => void, type = 'image/png') {
        const marker = `PNG:${maxWidth}x${maxHeight}:${texts.join('|')}`
        callback(new Blob([marker], { type }))
      },
    }
  }
}

function parseStoreZip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const eocdOffset = bytes.byteLength - 22
  expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50)
  const entryCount = view.getUint16(eocdOffset + 10, true)
  const centralSize = view.getUint32(eocdOffset + 12, true)
  const centralOffset = view.getUint32(eocdOffset + 16, true)
  expect(centralOffset + centralSize).toBe(eocdOffset)

  const decoder = new TextDecoder('ascii')
  const entries: { name: string; data: Uint8Array; crc: number }[] = []
  let cursor = centralOffset
  for (let i = 0; i < entryCount; i++) {
    expect(view.getUint32(cursor, true)).toBe(0x02014b50)
    expect(view.getUint16(cursor + 10, true)).toBe(0) // STORE
    const crc = view.getUint32(cursor + 16, true)
    const size = view.getUint32(cursor + 20, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const localOffset = view.getUint32(cursor + 42, true)
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen))
    expect(view.getUint32(localOffset, true)).toBe(0x04034b50)
    const localNameLen = view.getUint16(localOffset + 26, true)
    const dataStart = localOffset + 30 + localNameLen
    const data = bytes.subarray(dataStart, dataStart + size)
    expect(crc32(data)).toBe(crc)
    entries.push({ name, data, crc })
    cursor += 46 + nameLen
  }
  return entries
}

describe('registration image ZIP helper', () => {
  it('computes IEEE CRC-32 and writes valid STORE ZIP headers and central directory', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    const p1 = new TextEncoder().encode('fake-png-page-1')
    const p2 = new TextEncoder().encode('fake-png-page-2-longer')
    const archive = buildStoreZip([
      { name: 'page-01.png', data: p1 },
      { name: 'page-02.png', data: p2 },
    ])
    const entries = parseStoreZip(archive)
    expect(entries.map(e => e.name)).toEqual(['page-01.png', 'page-02.png'])
    expect(new TextDecoder().decode(entries[0]!.data)).toBe('fake-png-page-1')
    expect(new TextDecoder().decode(entries[1]!.data)).toBe('fake-png-page-2-longer')
    expect(() => buildStoreZip([{ name: '中文.png', data: p1 }])).toThrow(/ASCII/)
    expect(() => buildStoreZip([{ name: '../escape.png', data: p1 }])).toThrow(/无效/)
    expect(() => buildStoreZip([
      { name: 'page-01.png', data: p1 },
      { name: 'page-02.png', data: p2 },
    ], new Date(), { maxEntries: 1 })).toThrow(/页数超过 ZIP 压缩包上限/)
    expect(() => buildStoreZip([
      { name: 'page-01.png', data: p1 },
      { name: 'page-02.png', data: p2 },
    ], new Date(), { maxTotalSize: 64 })).toThrow(/总大小超过 ZIP 压缩包上限/)
  })
})

describe('registration image renderer and pagination', () => {
  it('wraps long text and explicit newlines without ellipsis truncation', () => {
    const longText = '第一行超长内容需要自动换行展示没有任何省略号截断\n第二行ABCDEFG1234567890'
    const lines = wrapTextLines(longText, 96, s => [...s].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 127 ? 14 : 8), 0))
    expect(lines.length).toBeGreaterThan(2)
    expect(lines.join('').includes('…')).toBe(false)
    expect(lines.join('')).toBe(longText.replace(/\n/g, ''))
    expect(wrapTextLines('', 96, () => 10)).toEqual([])
  })

  it('renders empty results as a single PNG with selected headers, blank-safe layout, and releases canvas', async () => {
    const records: DrawnRecord[] = []
    const result = await renderRegistrationTableExport(
      { filenameStem: '春季沙龙-全部', headers: ['用户名称', '本次联系手机号'], rows: [] },
      { title: '春季沙龙', statusLabel: '全部', createCanvas: createFakeCanvasFactory(records) },
    )
    expect(result.format).toBe('png')
    expect(result.pageCount).toBe(1)
    expect(result.filename).toBe('春季沙龙-全部.png')
    expect(records.every(r => r.released)).toBe(true)
    const pageTexts = records[1]!.texts
    expect(pageTexts).toContain('春季沙龙')
    expect(pageTexts).toContain('用户名称')
    expect(pageTexts).toContain('本次联系手机号')
    expect(pageTexts).toContain('暂无符合条件的报名记录')
    expect(pageTexts.some(t => t.includes('第 1 / 1 页'))).toBe(true)
  })

  it('paginates complete rows at 30 per page, repeats headers on every page, keeps last row and blank cells, and packs into a ZIP', async () => {
    const rows: (string | null)[][] = Array.from({ length: 65 }, (_, index) => [
      `成员${index + 1}`,
      index === 1 ? null : index === 2 ? '' : `公司${index + 1}`,
      index === 64 ? '最后一行完整备注不可丢失' : `备注${index + 1}`,
    ])
    const records: DrawnRecord[] = []
    const result = await renderRegistrationTableExport(
      { filenameStem: '年度峰会-有效报名', headers: ['姓名', '公司', '备注'], rows },
      { title: '年度峰会', statusLabel: '有效报名', createCanvas: createFakeCanvasFactory(records) },
    )
    expect(result.format).toBe('zip')
    expect(result.pageCount).toBe(3)
    expect(result.filename).toBe('年度峰会-有效报名.zip')
    // 1 measure canvas + 3 page canvases, all released
    expect(records).toHaveLength(4)
    expect(records.every(r => r.released)).toBe(true)

    // Every page repeats all selected headers
    for (const pageIdx of [1, 2, 3]) {
      const texts = records[pageIdx]!.texts
      expect(texts).toContain('姓名')
      expect(texts).toContain('公司')
      expect(texts).toContain('备注')
      expect(texts.some(t => t.includes(`第 ${pageIdx} / 3 页`))).toBe(true)
    }
    // Null and empty cells are left blank (never drawn as 'null' or '—')
    expect(records[1]!.texts).not.toContain('null')
    expect(records[1]!.texts).not.toContain('—')
    // Last row is present intact on page 3
    expect(records[3]!.texts).toContain('成员65')
    expect(records[3]!.texts.join('')).toContain('最后一行完整备注不可丢失')

    // ZIP contains page-01.png .. page-03.png with valid CRC32
    const entries = parseStoreZip(new Uint8Array(await result.blob.arrayBuffer()))
    expect(entries.map(e => e.name)).toEqual(['page-01.png', 'page-02.png', 'page-03.png'])
  })

  it('splits a single oversized 10000-char answer in a 108-column wide table across continuation pages without exceeding canvas limits or repeating other fields', async () => {
    const headers = Array.from({ length: 108 }, (_, i) => `列${i + 1}`)
    // Reachable backend input: 10000-char long_text answer in a 108-column wide table
    const hugeAnswer = Array.from({ length: 1000 }, (_, i) => `段${String(i).padStart(4, '0')}超长回答内容`).join('')
    expect(hugeAnswer.length).toBe(11000)
    const rows: (string | null)[][] = [
      headers.map((_, i) => (i === 0 ? '前一行成员' : i === 107 ? '前一行末列' : null)),
      headers.map((_, i) => (i === 0 ? '超长成员' : i === 5 ? hugeAnswer : i === 107 ? '末列短值' : null)),
      headers.map((_, i) => (i === 0 ? '后一行成员' : null)),
    ]
    const records: DrawnRecord[] = []
    const result = await renderRegistrationTableExport(
      { filenameStem: '超宽超长答案', headers, rows },
      { title: '超宽超长测试', createCanvas: createFakeCanvasFactory(records) },
    )
    expect(result.format).toBe('zip')
    expect(result.pageCount).toBeGreaterThan(3)
    expect(records.every(r => r.released)).toBe(true)

    // Verify layout dimensions strictly stay within canvas width, height, and area limits
    const pages = layoutRegistrationPages(
      { filenameStem: '超宽超长答案', headers, rows },
      (_font, text) => [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 127 ? 14 : 8), 0),
    )
    for (const page of pages) {
      const pixelW = Math.ceil(page.width * page.scale)
      const pixelH = Math.ceil(page.height * page.scale)
      expect(pixelW).toBeLessThanOrEqual(16000)
      expect(pixelH).toBeLessThanOrEqual(12000)
      expect(pixelW * pixelH).toBeLessThanOrEqual(64_000_000)
      expect(page.headerCells).toHaveLength(108)
    }

    // Ordinary row 0 stays intact on page 1; ordinary row 2 stays intact on last page
    expect(pages[0]!.rows).toHaveLength(1)
    expect(pages[0]!.rows[0]!.rowIndex).toBe(0)
    expect(pages[0]!.continuation).toBe(false)
    expect(pages.at(-1)!.rows).toHaveLength(1)
    expect(pages.at(-1)!.rows[0]!.rowIndex).toBe(2)
    expect(pages.at(-1)!.continuation).toBe(false)

    // Oversized row 1 spans multiple consecutive pages: first slice has all fields, continuation slices mark「续」and never repeat other columns or previous text
    const row1Pages = pages.filter(p => p.rows.some(r => r.rowIndex === 1))
    expect(row1Pages.length).toBeGreaterThan(1)
    expect(row1Pages[0]!.continuation).toBe(false)
    expect(row1Pages[0]!.metaText).not.toContain('续')
    expect(row1Pages[0]!.rows[0]!.cells[0]!.join('')).toBe('超长成员')
    expect(row1Pages[0]!.rows[0]!.cells[107]!.join('')).toBe('末列短值')

    for (let i = 1; i < row1Pages.length; i++) {
      expect(row1Pages[i]!.continuation).toBe(true)
      expect(row1Pages[i]!.metaText).toContain('续')
      expect(row1Pages[i]!.rows[0]!.cells[0]).toEqual([])
      expect(row1Pages[i]!.rows[0]!.cells[107]).toEqual([])
    }

    // Concatenating all slices of column 5 reproduces the exact full 11000-char answer with zero loss or duplication
    const reconstructed = row1Pages.map(p => p.rows[0]!.cells[5]!.join('')).join('')
    expect(reconstructed).toBe(hugeAnswer)

    // ZIP archive is valid and matches page count
    const entries = parseStoreZip(new Uint8Array(await result.blob.arrayBuffer()))
    expect(entries).toHaveLength(result.pageCount)
  })
})

describe('ActivityRegistrationsPage export dialog flow', () => {
  const component = readFileSync(new URL('../src/modules/activities/ActivityRegistrationsPage.vue', import.meta.url), 'utf8')
  const script = component.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]!
  const code = ts.transpileModule(
    script + '\nexport { load, openExport, closeExport, exportRows, exportOpen, exportFormat, imageExportAvailable, exportStatus, exportOptions, selectedColumns, exporting, exportError, registrationStatus, canOpenExport, canExport };',
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText

  afterEach(() => { vi.unstubAllGlobals() })

  function mountPage(overrides: {
    imageAvailable?: boolean
    exportExcel?: ReturnType<typeof vi.fn>
    exportImageData?: ReturnType<typeof vi.fn>
    renderImage?: ReturnType<typeof vi.fn>
  } = {}) {
    const messages: string[] = []
    const downloads: { filename: string; size: number }[] = []
    const exportExcel = overrides.exportExcel ?? vi.fn().mockResolvedValue({ blob: new Blob(['xlsx']), filename: '名单.xlsx' })
    const exportImageData = overrides.exportImageData ?? vi.fn().mockResolvedValue({
      filenameStem: '活动A-有效报名',
      headers: ['用户名称', '公司'],
      rows: [['张三', '有聚科技']],
    })
    const renderImage = overrides.renderImage ?? vi.fn().mockResolvedValue({
      blob: new Blob(['png-data'], { type: 'image/png' }),
      filename: '活动A-有效报名.png',
      format: 'png',
      pageCount: 1,
    })

    vi.stubGlobal('URL', {
      createObjectURL: (blob: Blob) => {
        downloads.push({ filename: '', size: blob.size })
        return 'blob:mock'
      },
      revokeObjectURL: vi.fn(),
    })
    vi.stubGlobal('document', {
      createElement: () => {
        const link = { href: '', download: '', click() { downloads.at(-1)!.filename = link.download }, remove() {} }
        return link
      },
      body: { append() {} },
    })

    const adminApi = {
      activityDetail: vi.fn().mockResolvedValue({ id: 'act-1', title: '活动A', startsAt: '2026-10-01T01:00:00Z', endsAt: '2026-10-01T03:00:00Z', location: '深圳', lifecycle: 'published' }),
      activityReport: vi.fn().mockResolvedValue({ activeRegistrations: 2, attendedMembers: 1 }),
      activityRegistrations: vi.fn().mockResolvedValue({ items: [], total: 2, hasMore: false }),
      activityRegistrationExportOptions: vi.fn().mockResolvedValue({
        columns: [
          { key: 'displayName', label: '用户名称' },
          { key: 'question:company', label: '公司' },
        ],
        ...(overrides.imageAvailable !== undefined ? { imageAvailable: overrides.imageAvailable } : {}),
      }),
      exportActivityRegistrations: exportExcel,
      exportActivityRegistrationsImageData: exportImageData,
    }

    const page = {} as {
      load(): Promise<void>
      openExport(): void
      closeExport(): void
      exportRows(): Promise<void>
      exportOpen: vue.Ref<boolean>
      exportFormat: vue.Ref<'excel' | 'image'>
      imageExportAvailable: vue.Ref<boolean>
      exportStatus: vue.Ref<'all' | 'active' | 'cancelled'>
      exportOptions: vue.Ref<{ key: string; label: string }[]>
      selectedColumns: vue.Ref<string[]>
      exporting: vue.Ref<boolean>
      exportError: vue.Ref<string>
      registrationStatus: vue.Ref<'all' | 'active' | 'cancelled'>
    }

    new Function('require', 'exports', code)((name: string) => {
      if (name === 'vue') return { ...vue, onMounted() {} }
      if (name === 'vue-router') return { useRoute: () => ({ params: { id: 'act-1' }, query: {} }) }
      if (name === 'element-plus') return { ElMessage: { success: (msg: string) => messages.push(msg) } }
      if (name === '../../services/admin') return { adminApi, errorMessage: (e: unknown) => e instanceof Error ? e.message : String(e), formatDate: (s: string) => s }
      if (name === '../../services/request-scope') return { useRequestScope: () => { let token = 0; return () => { const cur = ++token; return () => cur === token } } }
      if (name === './ActivityStatus.vue') return {}
      if (name === './registration-image-export') return { renderRegistrationTableExport: renderImage }
      throw new Error('Unexpected import: ' + name)
    }, page)

    return { page, adminApi, exportExcel, exportImageData, renderImage, messages, downloads }
  }

  it('defaults to Excel, preserves selected columns and filter when toggling to image, and blocks duplicate clicks', async () => {
    let resolveImage!: (value: unknown) => void
    const exportImageData = vi.fn().mockImplementation(() => new Promise(resolve => { resolveImage = resolve }))
    const { page, exportExcel, renderImage, messages, downloads } = mountPage({ imageAvailable: true, exportImageData })

    page.registrationStatus.value = 'active'
    await page.load()
    await new Promise(resolve => setTimeout(resolve, 0))

    page.openExport()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(page.imageExportAvailable.value).toBe(true)
    expect(page.exportFormat.value).toBe('excel')
    expect(page.exportStatus.value).toBe('active')

    // Select columns and toggle format back and forth: selections & filter stay intact
    page.selectedColumns.value = ['question:company', 'displayName']
    page.exportFormat.value = 'image'
    expect(page.selectedColumns.value).toEqual(['question:company', 'displayName'])
    expect(page.exportStatus.value).toBe('active')
    page.exportFormat.value = 'excel'
    page.exportFormat.value = 'image'
    expect(page.selectedColumns.value).toEqual(['question:company', 'displayName'])

    // Trigger export and immediately click again (duplicate click ignored)
    const first = page.exportRows()
    const duplicate = page.exportRows()
    expect(page.exporting.value).toBe(true)
    expect(exportImageData).toHaveBeenCalledTimes(1)
    expect(exportImageData).toHaveBeenCalledWith('act-1', 'active', ['displayName', 'question:company'])
    expect(exportExcel).not.toHaveBeenCalled()

    resolveImage({ filenameStem: '活动A-有效报名', headers: ['用户名称', '公司'], rows: [['张三', '有聚科技']] })
    await Promise.all([first, duplicate])

    expect(renderImage).toHaveBeenCalledTimes(1)
    expect(downloads).toEqual([{ filename: '活动A-有效报名.png', size: 8 }])
    expect(page.exportOpen.value).toBe(false)
    expect(page.exporting.value).toBe(false)
    expect(messages).toContain('已开始下载图片')
  })

  it('surfaces image export failures without closing the dialog and keeps Excel export working', async () => {
    const exportImageData = vi.fn().mockRejectedValueOnce(new Error('你没有执行此操作的权限。'))
    const { page, exportExcel, downloads, messages } = mountPage({ imageAvailable: true, exportImageData })

    await page.load()
    await new Promise(resolve => setTimeout(resolve, 0))
    page.openExport()
    await new Promise(resolve => setTimeout(resolve, 0))
    page.selectedColumns.value = ['displayName']
    page.exportFormat.value = 'image'

    await page.exportRows()
    expect(page.exportError.value).toBe('你没有执行此操作的权限。')
    expect(page.exportOpen.value).toBe(true)
    expect(page.exporting.value).toBe(false)

    // Switch back to Excel: selection stays and Excel download succeeds
    page.exportFormat.value = 'excel'
    await page.exportRows()
    expect(exportExcel).toHaveBeenCalledWith('act-1', 'all', ['displayName'])
    expect(downloads).toEqual([{ filename: '名单.xlsx', size: 4 }])
    expect(page.exportOpen.value).toBe(false)
    expect(messages).toContain('已开始下载 Excel')
  })

  it('hides image option and falls back to Excel when backend export-options omits imageAvailable', async () => {
    for (const imageAvailable of [undefined, false]) {
      const { page, exportExcel, exportImageData, downloads } = mountPage({ imageAvailable })
      await page.load()
      await new Promise(resolve => setTimeout(resolve, 0))
      page.openExport()
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(page.imageExportAvailable.value).toBe(false)
      expect(page.exportFormat.value).toBe('excel')

      // Even if exportFormat were forced, backend without imageAvailable stays on Excel
      page.selectedColumns.value = ['displayName']
      page.exportFormat.value = 'image'
      await page.exportRows()
      expect(exportImageData).not.toHaveBeenCalled()
      expect(exportExcel).toHaveBeenCalledWith('act-1', 'all', ['displayName'])
      expect(downloads).toEqual([{ filename: '名单.xlsx', size: 4 }])
    }
  })
})
