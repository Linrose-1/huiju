import { ref, watch, onUnmounted } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import { mediaUrl } from './api/environment'
import { useSessionStore } from '@/stores/session'

export function useScopedMedia() {
  const session = useSessionStore()
  const paths = ref<Record<string,string>>({})
  const pending = new Set<string>()
  let generation = 0
  function reset() { paths.value = {}; pending.clear(); generation++ }
  watch(() => session.epoch, reset, {flush:'sync'})
  onHide(reset)
  onUnmounted(reset)
  function authorizedSource(url: string) { return paths.value[url] || '' }
  function source(url: string) { return authorizedSource(url) || mediaUrl(url) }
  function recover(url: string, failed?: () => void) {
    if (!session.token || paths.value[url] || !/^\/api\/v1\/(circle\/images\/[\da-f-]{36}|media\/covers\/[\da-f-]{36}_[\da-f-]{36}(_review)?\.(png|jpg))$/.test(url)) {
      failed?.()
      return
    }
    if (pending.has(url)) return
    pending.add(url)
    const id = generation, token = session.token
    uni.downloadFile({ url:mediaUrl(url),header:{Authorization:'Bearer ' + token},
      success(res) {
        if (generation !== id || token !== session.token) return
        if (res.statusCode === 200) paths.value[url] = res.tempFilePath
        else failed?.()
      },
      fail() { if (generation === id) failed?.() },
      complete() { if (generation === id) pending.delete(url) },
    })
  }
  return { source, authorizedSource, recover, reset }
}
