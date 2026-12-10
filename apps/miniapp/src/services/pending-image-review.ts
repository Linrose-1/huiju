import { shallowRef } from 'vue'
import { ApiError } from '@/services/api'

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
