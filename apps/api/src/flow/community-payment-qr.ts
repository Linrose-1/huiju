import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import sharp from 'sharp'

export const paymentQrDirectory = () =>
  resolve(process.env.LOCAL_COMMUNITY_PAYMENT_QR_DIRECTORY || '.local-uploads/community-payment-qr')

const imageOptions = { limitInputPixels: 16_000_000 } as const

export async function readPaymentQr(file: string | null | undefined) {
  if (!file || !/^[a-f0-9-]{36}\.(png|jpg)$/.test(file)) return null
  const format = file.endsWith('.png') ? 'png' : 'jpeg'
  try {
    const bytes = await readFile(resolve(paymentQrDirectory(), file))
    const image = sharp(bytes, imageOptions)
    if ((await image.metadata()).format !== format) return null
    await image.stats()
    return { bytes, type: format === 'png' ? 'image/png' : 'image/jpeg' }
  } catch {
    return null
  }
}
