import { ElMessageBox } from 'element-plus'
import { session } from '../../services/admin'
export function billingDraft(scope:string) {
  const key=session.account?.id?'plan:'+session.account.id+':'+scope:undefined
  function save(value:unknown) {
    try {
      if(!key) return false
      if(value===undefined) globalThis.localStorage.removeItem(key)
      else globalThis.localStorage.setItem(key,JSON.stringify(value))
      return true
    } catch {return false}
  }
  async function restore<T>():Promise<T|undefined> {
    if(!key) return
    const text=globalThis.localStorage.getItem(key)
    if(!text) return
    if(await ElMessageBox.confirm('发现未提交的办理内容，是否恢复？','恢复草稿',{
      confirmButtonText:'恢复',cancelButtonText:'放弃',showClose:false,closeOnPressEscape:false,closeOnClickModal:false,
    }).then(()=>true,()=>false)) return JSON.parse(text) as T
    save(undefined)
  }
  return {save,restore}
}
