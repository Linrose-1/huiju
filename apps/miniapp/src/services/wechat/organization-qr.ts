import { ApiError } from '@/services/api'
import { API_BASE_URL } from '@/services/api/environment'
import { useSessionStore } from '@/stores/session'

export interface MembershipVoucherDraft {
  previewPath: string
  base64: string
  mimeType: 'image/png' | 'image/jpeg'
}

interface ScopedVoucherDraft {
  apiBase: string
  owner: string
  epoch: number
  communityId: string
  voucher: MembershipVoucherDraft
}

// Keep payment voucher bytes strictly in memory, never in plain persistent storage.
let stagedVoucher: ScopedVoucherDraft | null = null

export function stageMembershipVoucher(owner: string, epoch: number, communityId: string, voucher: MembershipVoucherDraft) {
  if (!owner || !communityId) return
  stagedVoucher = { apiBase: API_BASE_URL, owner, epoch, communityId, voucher }
}

export function readMembershipVoucher(owner: string, epoch: number, communityId: string): MembershipVoucherDraft | null {
  if (!stagedVoucher) return null
  if (stagedVoucher.apiBase !== API_BASE_URL || stagedVoucher.owner !== owner || stagedVoucher.epoch !== epoch) {
    stagedVoucher = null
    return null
  }
  return stagedVoucher.communityId === communityId ? stagedVoucher.voucher : null
}

export function clearMembershipVoucher(communityId?: string) {
  if (!stagedVoucher) return
  if (communityId === undefined || stagedVoucher.communityId === communityId) stagedVoucher = null
}

function isAllowedPaymentQrPath(path: string, communityId: string): boolean {
  if (!path || !communityId || !path.startsWith('/api/v1/')) return false
  if (path.includes('..') || path.includes('\\') || path.includes('//') || /[?#\s]/.test(path)) return false
  const relative = path.slice('/api/v1/'.length)
  const segments = relative.split('/').filter(Boolean)
  if (!segments.length || !segments.includes(communityId)) return false
  return segments.every(segment => /^[A-Za-z0-9._-]+$/.test(segment))
}

export async function downloadOrganizationPaymentQr(path: string, communityId: string): Promise<string> {
  // Never forward the session credential to an arbitrary URL or another organization's path.
  if (!isAllowedPaymentQrPath(path, communityId)) throw new Error('组织收款码链接无效')
  const session = useSessionStore(), token = session.token, epoch = session.epoch
  if (!token) throw new Error('请先登录后查看组织收款码')
  const result = await new Promise<UniApp.DownloadSuccessData>((resolve, reject) => {
    uni.downloadFile({
      url: API_BASE_URL + path.slice('/api/v1'.length),
      header: { Authorization: `Bearer ${token}` },
      success: resolve,
      fail: () => reject(new Error('组织收款码未能加载，请重试')),
    })
  })
  if (token !== session.token || epoch !== session.epoch) throw new Error('身份已变更，请重新加载')
  if (result.statusCode !== 200 || !result.tempFilePath) throw new Error('组织收款码暂不可用，请重试')
  return result.tempFilePath
}

export async function chooseMembershipVoucher(): Promise<MembershipVoucherDraft | null> {
  const session = useSessionStore(), token = session.token, epoch = session.epoch
  const path = await new Promise<string | null>((resolve, reject) => {
    uni.chooseImage({
      count: 1,
      sizeType: ['original'],
      sourceType: ['album', 'camera'],
      success: result => resolve(Array.isArray(result.tempFilePaths) ? result.tempFilePaths[0] || null : result.tempFilePaths || null),
      fail: result => result.errMsg?.includes('cancel') ? resolve(null) : reject(new Error('选图失败，请重试')),
    })
  })
  if (!path) return null
  const base64 = await new Promise<string>((resolve, reject) => {
    uni.getFileSystemManager().readFile({
      filePath: path,
      encoding: 'base64',
      success: result => resolve(String(result.data)),
      fail: () => reject(new Error('图片读取失败，请重新选择')),
    })
  })
  if (base64.length > 2796204) throw new Error('请选择不超过 2 MB 的凭证图片')
  const mimeType = base64.startsWith('iVBOR') ? 'image/png' : base64.startsWith('/9j/') ? 'image/jpeg' : null
  if (!mimeType) throw new Error('缴费凭证仅支持 PNG 或 JPG 图片')
  if (!token || token !== session.token || epoch !== session.epoch) throw new ApiError('STALE_REQUEST', '身份已变更，请重新选择图片')
  return { previewPath: path, base64, mimeType }
}
