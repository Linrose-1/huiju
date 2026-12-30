import type { App } from 'vue'
import {
  ElAvatar,
  ElCard,
  ElCollapse,
  ElDescriptions,
  ElEmpty,
  ElImage,
  ElInputNumber,
  ElLoading,
  ElResult,
  ElSelect,
  ElTable,
  ElTabs,
  ElTag,
} from 'element-plus'
import 'element-plus/es/components/avatar/style/css'
import 'element-plus/es/components/card/style/css'
import 'element-plus/es/components/collapse/style/css'
import 'element-plus/es/components/collapse-item/style/css'
import 'element-plus/es/components/descriptions/style/css'
import 'element-plus/es/components/descriptions-item/style/css'
import 'element-plus/es/components/empty/style/css'
import 'element-plus/es/components/image/style/css'
import 'element-plus/es/components/input-number/style/css'
import 'element-plus/es/components/loading/style/css'
import 'element-plus/es/components/result/style/css'
import 'element-plus/es/components/select/style/css'
import 'element-plus/es/components/option/style/css'
import 'element-plus/es/components/table/style/css'
import 'element-plus/es/components/table-column/style/css'
import 'element-plus/es/components/tabs/style/css'
import 'element-plus/es/components/tag/style/css'

// Register parent components once. Element Plus also installs their options, columns and panes.
export function installPlatformElements(app: App) {
  app.use(ElAvatar)
  app.use(ElCard)
  app.use(ElCollapse)
  app.use(ElDescriptions)
  app.use(ElEmpty)
  app.use(ElImage)
  app.use(ElInputNumber)
  app.use(ElLoading)
  app.use(ElResult)
  app.use(ElSelect)
  app.use(ElTable)
  app.use(ElTabs)
  app.use(ElTag)
}
