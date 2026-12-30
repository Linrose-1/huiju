import { defineAsyncComponent, h, type AsyncComponentLoader, type Component } from 'vue'

// Keep the password/QR page independent of management panels. The board can open
// the same panels as the sidebar, so both paths reuse these loaders.
function panel<T extends Component>(loader: AsyncComponentLoader<T>) {
  return defineAsyncComponent({
    loader,
    loadingComponent: () => h('p', { role: 'status' }, '正在加载页面…'),
    errorComponent: () => h('p', { role: 'alert' }, '页面资源加载失败，请检查网络后重新打开。'),
    onError(_error, retry, fail, attempts) {
      if (attempts === 1 && globalThis.navigator?.onLine) retry()
      else fail()
    },
  })
}

export const BoardPanel = panel(() => import('./BoardPanel.vue'))
export const MemberDesk = panel(() => import('./MemberDesk.vue'))
export const TitleDesk = panel(() => import('./TitleDesk.vue'))
export const DelegatePanel = panel(() => import('./DelegatePanel.vue'))
export const PolicyPanel = panel(() => import('./PolicyPanel.vue'))
export const DailyDesk = panel(() => import('./DailyDesk.vue'))
export const HandoverList = panel(() => import('./HandoverList.vue'))
export const OfficeSubscription = panel(() => import('./OfficeSubscription.vue'))
