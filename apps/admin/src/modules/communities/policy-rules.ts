import { computed, onScopeDispose, ref } from 'vue'
import { officeApi, OfficeError, officeError, type OfficeTypes } from '../../services/office'
import { useOfficeDraft } from './office-draft'

export type Policy = OfficeTypes['PolicyDto']
export type PolicyScope = { readOnly?: boolean; group: string; name: string; actor: string; token: string }
export const modes = { private:'独立私域', open:'开放运营' } as const
export const joins = { default:'跟随模式', free:'自由加入', review:'审核加入', invitation:'仅限邀请' } as const
export const invites = { default:'跟随模式', admins:'仅管理员', registered:'管理员和正式在册会员', members:'全体成员' } as const

export function validHome(name:string) {
  return /^(?:\p{Script=Han}{3}|[a-zA-Z]{1,6})?$/u.test(name.trim())
}

export function policyPreview(input:Policy) {
  const open = input.mode==='open'
  const join = input.join!=='default' ? input.join : open?'free':'invitation'
  const invite = input.invite!=='default' ? input.invite : open?'members':'registered'
  const source = (v:string)=>v==='default'?'跟随模式':'手动指定'
  return {
    rows:[
      {label:'运营模式',value:modes[input.mode],source:''},
      {label:'加入方式',value:joins[join],source:source(input.join)},
      {label:'邀请权限',value:invites[invite],source:source(input.invite)},
      {label:'首页名称',value:validHome(input.circleName)?input.circleName.trim()||'跟随平台':'请检查名称',source:''},
    ],
    joining:join==='review'?'本人确认后提交申请，管理员审核通过才会入群。'
      :join==='invitation'?'收到邀请后，须由本人确认加入。':'用户可以自行加入，仍需本人确认。',
    visibility:open?'活动和帖子可单独设为平台公开，内部内容仍按各自的可见范围展示。'
      :'活动和帖子可选全部成员或仅正式在册会员可见。',
    effect:open?'社群会出现在公开发现列表。已有活动和帖子仍按原范围展示，不会自动公开。'
      :'社群不在平台公开列出。原先公开的活动和帖子将改为社群全部成员可见，再次开放也不会自动公开。',
  }
}

function safeDraft(value:Policy,base:Policy) {
  return value?.version===base.version && typeof value.circleName==='string' &&
    Object.hasOwn(modes,value.mode) && Object.hasOwn(joins,value.join) && Object.hasOwn(invites,value.invite)
}
function snapshot(input:Policy):Policy {
  const {version,mode,join,invite,circleName}=input
  return {version,mode,join,invite,circleName:circleName.trim()}
}

// The editor is mounted only once per actor, community and server revision.
export function usePolicyEditor(scope:PolicyScope,base:Policy,saved:(result:Policy)=>void,denied:(status:number)=>void) {
  const {group,token}=scope
  const form=ref<Policy>({...base})
  const {ready,warning,clear}=useOfficeDraft(scope,'policy.'+base.version,form,scope.name+' · 社群设置')
  const stale=computed(()=>!safeDraft(form.value,base))
  const changed=computed(()=>!stale.value && JSON.stringify(snapshot(form.value))!==JSON.stringify(snapshot(base)))
  const reviewed=ref<Policy>(), saving=ref(false), error=ref(''), blocked=ref(false), conflict=ref(false)
  const enabled=computed(()=>!scope.readOnly && ready.value && !saving.value && !blocked.value && !stale.value)
  const canSave=computed(()=>enabled.value && changed.value && validHome(form.value.circleName))
  let active=true
  onScopeDispose(()=>{active=false})

  function review() {
    if (!active || !canSave.value || reviewed.value) return
    error.value=''
    reviewed.value=snapshot(form.value)
  }
  function discard() {
    if (scope.readOnly || !active || !ready.value || saving.value || blocked.value) return
    reviewed.value=undefined
    form.value={...base}
    clear()
    error.value=''
  }
  async function save() {
    const request=reviewed.value
    if (!active || !canSave.value || !request) return
    if (JSON.stringify(request)!==JSON.stringify(snapshot(form.value))) {
      reviewed.value=undefined
      error.value='内容有变化，请重新核对后保存。'
      return
    }
    saving.value=true
    try {
      const result=await officeApi(token).savePolicy(group,request)
      if (!active) return
      clear()
      saved(result)
    } catch (e) {
      if (!active) return
      if (e instanceof OfficeError && (e.status===403 || e.status===401)) {
        blocked.value=true
        denied(e.status)
        return
      }
      if (e instanceof OfficeError && e.code==='POLICY_CHANGED') {
        blocked.value=conflict.value=true
        error.value='运营设置已有更新。请载入最新设置后重新核对。'
      } else if (!(e instanceof OfficeError) || e.status>=500 || e.status===408) {
        blocked.value=true
        error.value='暂时无法确认保存结果，请载入最新设置后核对。'
      } else error.value=officeError(e)
    } finally {
      if (active) {
        saving.value=false
        reviewed.value=undefined
      }
    }
  }
  return {form,ready,stale,warning,changed,reviewed,saving,error,blocked,conflict,enabled,canSave,review,save,discard}
}
