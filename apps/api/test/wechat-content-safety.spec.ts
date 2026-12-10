import { createCipheriv, createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseWechatContentCallback, verifyWechatContentHandshake } from '../src/content-safety/wechat-callback.js'
import { WechatAdapter } from '../src/flow/wechat.js'

const appId = 'wxfixture-content'
const token = 'contentcallbackfixture'
const key = Buffer.alloc(32, 0x39)
const timestamp = '1796878617'
const nonce = 'callback123'
const callbackData = { MsgType: 'event', Event: 'wxa_media_check', appid: appId, version: 2,
  trace_id: 'trace-content-01', errcode: 0, result: { suggest: 'pass' } }
const media = 'https://preview.example.invalid/secure-content/file?sig=example'

function signature(...fields: string[]) {
  return createHash('sha1').update([token, timestamp, nonce, ...fields].sort().join('')).digest('hex')
}

function encrypt(payload: unknown, receiveApp = appId) {
  const message = Buffer.from(JSON.stringify(payload), 'utf8')
  const header = Buffer.alloc(20)
  header.writeUInt32BE(message.length, 16)
  const frame = Buffer.concat([header, message, Buffer.from(receiveApp, 'utf8')])
  const padding = 32 - frame.length % 32
  const cipher = createCipheriv('aes-256-cbc', key, key.subarray(0, 16))
  cipher.setAutoPadding(false)
  return Buffer.concat([cipher.update(Buffer.concat([frame, Buffer.alloc(padding, padding)])), cipher.final()]).toString('base64')
}

const callbackQuery = (encrypted: string) => ({ timestamp, nonce, msg_signature: signature(encrypted) })

function network(...replies: Array<Record<string, unknown>>) {
  const fetcher = vi.fn<(url: string, options?: RequestInit) => Promise<Response>>()
  for (const response of replies) fetcher.mockResolvedValueOnce(Response.json(response))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

beforeEach(() => {
  vi.stubEnv('WECHAT_MINIAPP_APP_ID', appId)
  vi.stubEnv('WECHAT_MINIAPP_SECRET', 'fixture-app-secret')
  vi.stubEnv('WECHAT_CONTENT_CALLBACK_TOKEN', token)
  vi.stubEnv('WECHAT_CONTENT_CALLBACK_AES_KEY', key.toString('base64').slice(0, -1))
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('WeChat v2 content security transport', () => {
  it('sends text and image to the separate v2 endpoints with a shared access token', async () => {
    const fetcher = network({ access_token: 'fixture-token', expires_in: 7200 },
      { errcode: 0, result: { suggest: 'pass' } }, { errcode: 0, trace_id: 'test-trace' })
    const wechat = new WechatAdapter()
    await expect(wechat.checkContentText('member-openid', 3, '标题和正文')).resolves.toBe('pass')
    await expect(wechat.submitImageCheck('member-openid', 3, media)).resolves.toBe('test-trace')
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(fetcher.mock.calls[0]![0]).toBe('https://api.weixin.qq.com/cgi-bin/stable_token')
    const [textUrl, textRequest] = fetcher.mock.calls[1]!
    expect(textUrl).toBe('https://api.weixin.qq.com/wxa/msg_sec_check?access_token=fixture-token')
    expect(JSON.parse(textRequest!.body as string)).toEqual({ version: 2, openid: 'member-openid', scene: 3, content: '标题和正文' })
    const [mediaUrl, mediaRequest] = fetcher.mock.calls[2]!
    expect(mediaUrl).toBe('https://api.weixin.qq.com/wxa/media_check_async?access_token=fixture-token')
    expect(JSON.parse(mediaRequest!.body as string)).toEqual({ version: 2, openid: 'member-openid', scene: 3, media_url: media, media_type: 2 })
  })

  it('keeps review and risky distinct and rejects unknown provider outcomes', async () => {
    network({ access_token: 'fixture-token', expires_in: 7200 },
      { errcode: 0, result: { suggest: 'review' } }, { errcode: 87014 },
      { errcode: 0, result: { suggest: 'unknown' } }, { errcode: 0 })
    const wechat = new WechatAdapter()
    await expect(wechat.checkContentText('id', 2, '甲')).resolves.toBe('review')
    await expect(wechat.checkContentText('id', 2, '乙')).resolves.toBe('risky')
    await expect(wechat.checkContentText('id', 2, '丙')).rejects.toMatchObject({ status: 503 })
    await expect(wechat.submitImageCheck('id', 2, media)).rejects.toMatchObject({ status: 503 })
  })

  it('invalidates a rejected token for the next attempt without automatically sending another check', async () => {
    const fetcher = network({ access_token: 'expired-token', expires_in: 7200 },
      { errcode: 42001, errmsg: 'provider-only details' }, { access_token: 'renewed', expires_in: 7200 },
      { errcode: 0, result: { suggest: 'pass' } })
    const wechat = new WechatAdapter()
    await expect(wechat.checkContentText('id', 1, '内容')).rejects.toMatchObject({
      response: { code: 'CONTENT_CHECK_UNAVAILABLE', message: '内容审核暂不可用，请稍后重试' }, status: 503
    })
    expect(fetcher).toHaveBeenCalledTimes(2)
    await expect(wechat.checkContentText('id', 1, '内容')).resolves.toBe('pass')
    expect(fetcher.mock.calls[3]![0]).toContain('access_token=renewed')
  })

  it('refuses content beyond the WeChat text limit and unsigned-protocol image URLs without calling WeChat', async () => {
    const fetcher = network()
    const wechat = new WechatAdapter()
    await expect(wechat.checkContentText('id', 2, '🙂'.repeat(2501))).rejects.toMatchObject({ status: 503 })
    await expect(wechat.submitImageCheck('id', 2, 'http://preview.example.invalid/file')).rejects.toMatchObject({ status: 503 })
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('WeChat encrypted JSON callback', () => {
  it('verifies the documented URL handshake and echoes the original value', () => {
    const query = { timestamp, nonce, signature: signature(), echostr: '0498784' }
    expect(verifyWechatContentHandshake(query)).toBe('0498784')
    expect(() => verifyWechatContentHandshake({ ...query, nonce: ['changed'] })).toThrow('微信审核回调校验失败')
    expect(() => verifyWechatContentHandshake({ ...query, echostr: '<script>' })).toThrow('微信审核回调校验失败')
  })

  it('accepts pass, review and risky only from the authenticated app envelope', () => {
    for (const suggest of ['pass', 'review', 'risky'] as const) {
      const encrypted = encrypt({ ...callbackData, result: { suggest } })
      expect(parseWechatContentCallback(callbackQuery(encrypted), { Encrypt: encrypted })).toEqual({
        traceId: 'trace-content-01', result: suggest
      })
    }
  })

  it('rejects plaintext, swapped ciphertext, wrong recipient, and a forged application field', () => {
    const encrypted = encrypt(callbackData)
    const foreign = encrypt(callbackData, 'wxwrong-recipient')
    const mismatched = encrypt({ ...callbackData, appid: 'wxwrong-app' })
    const query = callbackQuery(encrypted)
    expect(() => parseWechatContentCallback(query, callbackData)).toThrow('微信审核回调校验失败')
    expect(() => parseWechatContentCallback(query, { Encrypt: foreign })).toThrow('微信审核回调校验失败')
    expect(() => parseWechatContentCallback(callbackQuery(foreign), { Encrypt: foreign })).toThrow('微信审核回调校验失败')
    expect(() => parseWechatContentCallback(callbackQuery(mismatched), { Encrypt: mismatched })).toThrow('微信审核回调校验失败')
  })

  it('records provider failures without treating them as pass and ignores unrelated authenticated events', () => {
    const failed = encrypt({ ...callbackData, errcode: -1008 })
    const other = encrypt({ ...callbackData, Event: 'user_enter_tempsession' })
    expect(parseWechatContentCallback(callbackQuery(failed), { Encrypt: failed })).toEqual({
      traceId: 'trace-content-01', result: 'failed'
    })
    expect(parseWechatContentCallback(callbackQuery(other), { Encrypt: other })).toBeNull()
  })
})
