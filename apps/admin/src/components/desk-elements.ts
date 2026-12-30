import type { App } from 'vue'
import {
  ElAlert,
  ElButton,
  ElCheckbox,
  ElDialog,
  ElDrawer,
  ElDropdown,
  ElForm,
  ElInput,
  ElMessage,
  ElMessageBox,
  ElPopover,
  ElRadio,
  ElSwitch,
} from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/checkbox/style/css'
import 'element-plus/es/components/checkbox-group/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/drawer/style/css'
import 'element-plus/es/components/dropdown/style/css'
import 'element-plus/es/components/form/style/css'
import 'element-plus/es/components/form-item/style/css'
import 'element-plus/es/components/input/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/popover/style/css'
import 'element-plus/es/components/radio/style/css'
import 'element-plus/es/components/radio-button/style/css'
import 'element-plus/es/components/radio-group/style/css'
import 'element-plus/es/components/switch/style/css'

// The sign-in forms and community workspace do not need the platform table and media components.
export function installDeskElements(app: App) {
  app.use(ElAlert)
  app.use(ElButton)
  app.use(ElCheckbox)
  app.use(ElDialog)
  app.use(ElDrawer)
  app.use(ElDropdown)
  app.use(ElForm)
  app.use(ElInput)
  app.use(ElMessage)
  app.use(ElMessageBox)
  app.use(ElPopover)
  app.use(ElRadio)
  app.use(ElSwitch)
}
