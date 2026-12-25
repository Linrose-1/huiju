import { nextTick, ref, shallowRef, watch } from 'vue'
import { onHide, onUnload, onPullDownRefresh, onReachBottom, onShow } from '@dcloudio/uni-app'
import { ApiError, errorMessage } from '@/services/api'
import { useSessionStore } from '@/stores/session'

type Page<T> = { items: T[]; hasMore: boolean }

// Advance by the server slice, independently of pinned rows and duplicates at page boundaries.
export function useSpaceList<T>(
  fetchPage: (offset: number, current: () => boolean, limit?: number) => Promise<Page<T> | undefined>,
  key: (item: T) => string,
  clearFilters?: () => void,
) {
  const rows = shallowRef<T[]>([])
  const busy = ref(true), error = ref(''), more = ref(false), loaded = ref(false)
  let revision = 0, offset = 0
  let top = 0, saved: { top: number; offset: number; epoch: number } | undefined
  if (clearFilters) {
    const session = useSessionStore()
    watch(() => [session.member?.id, session.epoch] as const, ([member, epoch], [before, previous]) => {
      if (epoch === previous && (!before || before === member)) return
      revision++
      saved = undefined
      reset()
      clearFilters()
      busy.value = false
      error.value = '身份已变化，请重新加载'
    }, { flush: 'sync' })
  }
  function reset() {
    offset = 0
    top = 0
    rows.value = []
    loaded.value = more.value = false
    error.value = ''
  }
  function hide() {
    revision++
    // Keep the position, never the private data. Re-check the list on return.
    if (clearFilters && offset && top > 0) saved = { top, offset, epoch: useSessionStore().epoch }
    reset()
    busy.value = true
  }
  async function load(append = false, resume = false) {
    if (append && (busy.value || !more.value)) return
    const restore = resume && saved && saved.epoch === useSessionStore().epoch ? saved : undefined
    saved = undefined
    const id = ++revision
    const current = () => id === revision
    if (!append) reset()
    busy.value = true
    error.value = ''
    try {
      const merged = new Map(rows.value.map(item => [key(item), item]))
      do {
        const limit = restore ? Math.min(100, Math.max(20, restore.offset - offset)) : undefined
        const page = await fetchPage(offset, current, limit)
        if (!current() || !page) return
        for (const item of page.items) merged.set(key(item), item)
        offset += page.items.length
        rows.value = Array.from(merged.values())
        more.value = page.hasMore && page.items.length > 0
        loaded.value = true
      } while (restore && more.value && offset < restore.offset && restore.epoch === useSessionStore().epoch)
      if (restore) {
        await nextTick()
        if (current() && restore.epoch === useSessionStore().epoch) uni.pageScrollTo({ scrollTop: restore.top, duration: 0 })
      }
    } catch (e) {
      if (!current()) return
      if (e instanceof ApiError && ([401, 403, 404].includes(e.status) || e.code === 'STALE_REQUEST')) reset()
      error.value = errorMessage(e)
    } finally {
      if (current()) busy.value = false
    }
  }
  onShow(() => load(false, true))
  onPullDownRefresh(() => load().finally(() => uni.stopPullDownRefresh()))
  onReachBottom(() => { if (!error.value) void load(true) })
  onHide(hide)
  onUnload(hide)
  // uni-app only enables the WeChat scroll hook when registered directly on the page.
  function rememberScroll(scrollTop: number) { top = scrollTop }
  return { rows, busy, error, more, loaded, load, rememberScroll }
}

export { spaceIcon } from '@/components/business/space-icon'
