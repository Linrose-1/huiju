import { ref, shallowRef, watch } from 'vue'
import { ApiError } from '@/services/api'
import { mediaUrl } from '@/services/api/environment'
import { useSessionStore } from '@/stores/session'

type ImageUpload = (current: () => boolean) => Promise<void>

export function usePendingImageReview() {
  const pending = shallowRef<{ index: number; upload: ImageUpload }>()
  async function run(index: number, upload: ImageUpload, current: () => boolean) {
    pending.value = undefined
    try { await upload(current) }
    catch (error) {
      if (current() && error instanceof ApiError && ['CONTENT_REVIEW_PENDING', 'CONTENT_CHECK_UNAVAILABLE'].includes(error.code)) {
        pending.value = { index, upload }
      }
      throw error
    }
  }
  return { pending, run }
}

const stagedCover = /^\/api\/v1\/media\/covers\/([a-f0-9_-]+_review\.(?:png|jpg))$/i

export function useStagedCoverPreview(imageUrls: () => string[]) {
  const session = useSessionStore()
  const local = ref<Record<string, string>>({})
  const loads = new Map<string, Promise<string>>()

  function display(url: string) { return local.value[url] || (stagedCover.test(url) ? '' : mediaUrl(url)) }
  function remember(url: string, path: string) { if (stagedCover.test(url)) local.value[url] = path }
  function resolve(url: string): Promise<string> {
    const name = stagedCover.exec(url)?.[1]
    const ready = display(url)
    if (ready || !name || !session.token) return Promise.resolve(ready)
    const token = session.token, epoch = session.epoch
    const existing = loads.get(url)
    if (existing) return existing
    const pending = new Promise<string>((yes, no) => uni.downloadFile({
      url: mediaUrl('/api/v1/media/covers/for-review/' + name),
      header: { Authorization: 'Bearer ' + token },
      success: result => {
        if (session.token !== token || session.epoch !== epoch || !imageUrls().includes(url)) { yes(''); return }
        if (result.statusCode !== 200) { no(new Error('图片暂时无法预览，请重试')); return }
        remember(url, result.tempFilePath); yes(result.tempFilePath)
      },
      fail: () => no(new Error('图片暂时无法预览，请重试')),
    })).finally(() => { if (loads.get(url) === pending) loads.delete(url) })
    loads.set(url, pending)
    return pending
  }

  watch(() => [session.token, session.epoch], () => { loads.clear(); local.value = {} }, { flush: 'sync' })
  watch(imageUrls, urls => {
    const active = new Set(urls)
    for (const url of Object.keys(local.value)) if (!active.has(url)) delete local.value[url]
    for (const url of active) void resolve(url).catch(() => undefined)
  }, { immediate: true })

  return { display, remember, resolve }
}
