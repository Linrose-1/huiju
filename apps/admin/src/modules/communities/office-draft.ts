import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { ElMessageBox } from 'element-plus'

// Mount the form after checking access and loading the current record. Scope is
// captured once so a late confirmation cannot write to the next person's form.
export function useOfficeDraft<T>(owner:{actor:string;group:string;readOnly?:boolean},key:string,value:Ref<T>,context?:string) {
  const ready=ref(false), warning=ref('')
  // A read-only viewer must see the saved record, not replace it with a draft or discard a pending edit.
  if (owner.readOnly) {
    ready.value = true
    return { ready, warning, clear: () => {} }
  }
  const storageKey=owner.actor && owner.group
    ? 'office-form-v1:'+JSON.stringify([owner.actor,owner.group,key]) : ''
  const initial=JSON.stringify(value.value)
  let active=true, last:string|null=null
  function unavailable() { warning.value='当前草稿无法保存在本机，请在离开前完成提交。' }
  function persist(next:string|null) {
    if (!storageKey) return
    try {
      const storage=globalThis.localStorage
      if (storage.getItem(storageKey)!==last) {
        warning.value='另一窗口已更新草稿，本页不会覆盖。'
        return
      }
      if (next===null) storage.removeItem(storageKey)
      else storage.setItem(storageKey,next)
      last=next
    } catch { unavailable() }
  }
  function clear() {
    if (!ready.value) return
    persist(null)
  }
  async function prepare() {
    if (!storageKey) unavailable()
    else {
      try { last=globalThis.localStorage.getItem(storageKey) } catch { unavailable() }
    }
    if (last!==null) {
      const message=context ? context+'。恢复后可以继续编辑，确认保存前，已生效的设置保持不变。' : '上次填写的内容还未提交，是否恢复草稿？'
      const title=context ? '恢复上次未提交的草稿？' : '发现未提交的草稿'
      const restore=await ElMessageBox.confirm(message,title,{
        dangerouslyUseHTMLString:false,
        confirmButtonText:'恢复草稿',cancelButtonText:'放弃草稿',closeOnClickModal:false,
        showClose:false,closeOnPressEscape:false,
      }).then(()=>true,()=>false)
      if (!active) return
      if (restore) {
        try { value.value=JSON.parse(last) as T }
        catch { warning.value='草稿无法读取，已保留当前资料。' }
      } else persist(null)
    }
    ready.value=true
  }
  // Form values are short text or a set of IDs. Synchronous writes cover a
  // route change in the same tick and leave no delayed work after a save.
  watch(value,()=>{
    if (!ready.value || !active) return
    const next=JSON.stringify(value.value)
    persist(next===initial?null:next)
  },{deep:true,flush:'sync'})
  onScopeDispose(()=>{active=false})
  void prepare()
  return {ready,warning,clear}
}
