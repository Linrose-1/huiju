import { createDecipheriv, createHash, timingSafeEqual } from 'node:crypto'
import { TextDecoder } from 'node:util'
import { fail } from '../common/errors.js'
import type { WechatContentSuggestion } from '../flow/wechat.js'

export type WechatContentCallback = { traceId: string; result: WechatContentSuggestion | 'failed' }

const rejected = () => fail('WECHAT_CONTENT_CALLBACK_REJECTED', '微信审核回调校验失败', 403)
const misconfigured = () => fail('CONTENT_CHECK_UNAVAILABLE', '内容审核暂不可用，请稍后重试', 503)

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return rejected()
  return input as Record<string, unknown>
}

function credentials() {
  const token = process.env.WECHAT_CONTENT_CALLBACK_TOKEN ?? ''
  const encodedKey = process.env.WECHAT_CONTENT_CALLBACK_AES_KEY ?? ''
  const appId = process.env.WECHAT_MINIAPP_APP_ID ?? ''
  if (!/^[a-z0-9]{3,32}$/i.test(token) || !/^[A-Za-z0-9+/]{43}$/.test(encodedKey) || !appId) return misconfigured()
  const key = Buffer.from(encodedKey + '=', 'base64')
  if (key.length !== 32 || key.toString('base64') !== encodedKey + '=') return misconfigured()
  return { token, key, appId }
}

function verifySignature(input: Record<string, unknown>, token: string, encrypted?: string) {
  const { timestamp, nonce } = input
  const signature = encrypted ? input.msg_signature : input.signature
  if (typeof timestamp !== 'string' || !/^\d{1,13}$/.test(timestamp) ||
    typeof nonce !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(nonce) ||
    typeof signature !== 'string' || !/^[a-f0-9]{40}$/.test(signature)) return rejected()
  const fields = [token, timestamp, nonce]
  if (encrypted) fields.push(encrypted)
  const expected = createHash('sha1').update(fields.sort().join('')).digest()
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return rejected()
}

export function verifyWechatContentHandshake(query: unknown): string {
  const values = record(query)
  const { token } = credentials()
  verifySignature(values, token)
  const echo = values.echostr
  if (typeof echo !== 'string' || !/^[a-z0-9_-]{1,256}$/i.test(echo)) return rejected()
  return echo
}

function decrypt(encrypted: string, key: Buffer, appId: string) {
  try {
    const ciphertext = Buffer.from(encrypted, 'base64')
    if (!ciphertext.length || ciphertext.length % 32 || ciphertext.toString('base64') !== encrypted) return rejected()
    const decoder = createDecipheriv('aes-256-cbc', key, key.subarray(0, 16))
    decoder.setAutoPadding(false)
    const plaintext = Buffer.concat([decoder.update(ciphertext), decoder.final()])
    const padding = plaintext[plaintext.length - 1]!
    if (padding < 1 || padding > 32 || !plaintext.subarray(-padding).every(byte => byte === padding)) return rejected()
    const frame = plaintext.subarray(0, plaintext.length - padding)
    if (frame.length < 20) return rejected()
    // WeChat frames contain 16 random bytes, the big-endian message size, the JSON, then the AppID.
    const messageEnd = 20 + frame.readUInt32BE(16)
    const app = Buffer.from(appId, 'utf8')
    if (messageEnd + app.length !== frame.length || !timingSafeEqual(frame.subarray(messageEnd), app)) return rejected()
    return record(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(frame.subarray(20, messageEnd))))
  } catch {
    return rejected()
  }
}

export function parseWechatContentCallback(query: unknown, body: unknown): WechatContentCallback | null {
  const { token, key, appId } = credentials()
  const encrypted = record(body).Encrypt
  if (typeof encrypted !== 'string' || encrypted.length > 64 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encrypted)) {
    return rejected()
  }
  verifySignature(record(query), token, encrypted)
  const payload = decrypt(encrypted, key, appId)
  if (payload.Event !== 'wxa_media_check' || typeof payload.MsgType !== 'string' || payload.MsgType.toLowerCase() !== 'event') {
    return null
  }

  const traceId = payload.trace_id
  if (payload.appid !== appId || payload.version !== 2 || typeof traceId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(traceId)) return rejected()
  const suggestion = (payload.result as { suggest?: unknown } | undefined)?.suggest
  if (payload.errcode !== 0 || (suggestion !== 'pass' && suggestion !== 'review' && suggestion !== 'risky')) {
    return { traceId, result: 'failed' }
  }
  return { traceId, result: suggestion }
}
