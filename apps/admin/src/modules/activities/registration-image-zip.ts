export interface ZipEntry {
  name: string
  data: Uint8Array
}

export interface ZipLimits {
  maxEntries?: number
  maxTotalSize?: number
}

export const MAX_ZIP32_ENTRIES = 0xffff
export const MAX_ZIP32_SIZE = 0xffffffff

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let bit = 0; bit < 8; bit++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = crcTable[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function encodeAsciiName(name: string): Uint8Array {
  const cleaned = name.replace(/^[/\\]+/, '')
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\')) {
    throw new Error('无效的压缩包文件名。')
  }
  const bytes = new Uint8Array(cleaned.length)
  for (let i = 0; i < cleaned.length; i++) {
    const code = cleaned.charCodeAt(i)
    if (code < 0x20 || code > 0x7e) {
      throw new Error('压缩包内部文件名仅支持 ASCII 字符。')
    }
    bytes[i] = code
  }
  return bytes
}

function dosTimestamp(date: Date) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()))
  const dosTime = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() >> 1) & 0x1f)
  const dosDate = (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f)
  return { dosTime, dosDate }
}

/**
 * Builds an uncompressed (STORE) ZIP archive in memory using standard
 * local file headers, central directory headers, EOCD record and CRC-32.
 */
export function buildStoreZip(entries: ZipEntry[], now = new Date(), limits: ZipLimits = {}): Uint8Array {
  if (!entries.length) throw new Error('没有可打包的图片文件。')
  const maxEntries = Math.min(MAX_ZIP32_ENTRIES, limits.maxEntries ?? MAX_ZIP32_ENTRIES)
  const maxTotalSize = Math.min(MAX_ZIP32_SIZE, limits.maxTotalSize ?? MAX_ZIP32_SIZE)
  if (entries.length > maxEntries) {
    throw new Error(`导出图片页数超过 ZIP 压缩包上限（最多 ${maxEntries} 页），请减少导出列或筛选后重试。`)
  }
  const { dosTime, dosDate } = dosTimestamp(now)
  const prepared = entries.map(entry => {
    if (entry.data.length > MAX_ZIP32_SIZE) {
      throw new Error('单张导出图片超过 ZIP 压缩包上限，请减少导出列或筛选后重试。')
    }
    return {
      nameBytes: encodeAsciiName(entry.name),
      data: entry.data,
      crc: crc32(entry.data),
      offset: 0,
    }
  })

  let localTotal = 0
  let centralTotal = 0
  for (const item of prepared) {
    if (localTotal > MAX_ZIP32_SIZE) {
      throw new Error('导出图片总大小超过 ZIP 压缩包上限，请减少导出列或筛选后重试。')
    }
    item.offset = localTotal
    localTotal += 30 + item.nameBytes.length + item.data.length
    centralTotal += 46 + item.nameBytes.length
  }

  const totalSize = localTotal + centralTotal + 22
  if (localTotal > MAX_ZIP32_SIZE || centralTotal > MAX_ZIP32_SIZE || totalSize > maxTotalSize) {
    throw new Error('导出图片总大小超过 ZIP 压缩包上限，请减少导出列或筛选后重试。')
  }
  const output = new Uint8Array(totalSize)
  const view = new DataView(output.buffer)

  // Local file headers + file data
  let cursor = 0
  for (const item of prepared) {
    view.setUint32(cursor, 0x04034b50, true)
    view.setUint16(cursor + 4, 20, true) // version needed: 2.0
    view.setUint16(cursor + 6, 0, true) // general purpose bit flag
    view.setUint16(cursor + 8, 0, true) // compression method: STORE
    view.setUint16(cursor + 10, dosTime, true)
    view.setUint16(cursor + 12, dosDate, true)
    view.setUint32(cursor + 14, item.crc, true)
    view.setUint32(cursor + 18, item.data.length, true)
    view.setUint32(cursor + 22, item.data.length, true)
    view.setUint16(cursor + 26, item.nameBytes.length, true)
    view.setUint16(cursor + 28, 0, true) // extra field length
    output.set(item.nameBytes, cursor + 30)
    output.set(item.data, cursor + 30 + item.nameBytes.length)
    cursor += 30 + item.nameBytes.length + item.data.length
  }

  // Central directory headers
  const centralOffset = cursor
  for (const item of prepared) {
    view.setUint32(cursor, 0x02014b50, true)
    view.setUint16(cursor + 4, 20, true) // version made by
    view.setUint16(cursor + 6, 20, true) // version needed
    view.setUint16(cursor + 8, 0, true) // flags
    view.setUint16(cursor + 10, 0, true) // compression: STORE
    view.setUint16(cursor + 12, dosTime, true)
    view.setUint16(cursor + 14, dosDate, true)
    view.setUint32(cursor + 16, item.crc, true)
    view.setUint32(cursor + 20, item.data.length, true)
    view.setUint32(cursor + 24, item.data.length, true)
    view.setUint16(cursor + 28, item.nameBytes.length, true)
    view.setUint16(cursor + 30, 0, true) // extra length
    view.setUint16(cursor + 32, 0, true) // comment length
    view.setUint16(cursor + 34, 0, true) // disk number start
    view.setUint16(cursor + 36, 0, true) // internal file attributes
    view.setUint32(cursor + 38, 0, true) // external file attributes
    view.setUint32(cursor + 42, item.offset, true)
    output.set(item.nameBytes, cursor + 46)
    cursor += 46 + item.nameBytes.length
  }

  // End of central directory record
  view.setUint32(cursor, 0x06054b50, true)
  view.setUint16(cursor + 4, 0, true)
  view.setUint16(cursor + 6, 0, true)
  view.setUint16(cursor + 8, prepared.length, true)
  view.setUint16(cursor + 10, prepared.length, true)
  view.setUint32(cursor + 12, centralTotal, true)
  view.setUint32(cursor + 16, centralOffset, true)
  view.setUint16(cursor + 20, 0, true)

  return output
}
