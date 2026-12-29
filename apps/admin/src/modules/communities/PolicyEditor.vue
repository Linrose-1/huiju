<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import DeskIcon from './DeskIcon.vue'
import { invites, joins, modes, policyPreview, usePolicyEditor, validHome, type Policy, type PolicyScope } from './policy-rules'

const props=defineProps<PolicyScope & {base:Policy}>()
const emit=defineEmits<{saved:[value:Policy];busy:[value:boolean];refresh:[];denied:[status:number]}>()
const {
  form,stale,warning,changed,reviewed,saving,error,blocked,conflict,enabled,canSave,review,save,discard,
}=usePolicyEditor(props,props.base,result=>emit('saved',result),status=>emit('denied',status))
const undo=ref(false)
const original=policyPreview(props.base)
const preview=computed(()=>policyPreview(form.value))
const comparison=computed(()=>{
  if (!reviewed.value) return []
  return policyPreview(reviewed.value).rows.map((next,i)=>{
    const current=original.rows[i]!
    return {current,next,different:current.value!==next.value || current.source!==next.source}
  })
})
const switching=computed(()=>form.value.mode!==props.base.mode)
const title=computed(()=>conflict.value?'运营设置已有更新':undo.value?'撤销本次更改？':
  switching.value?'确认切换为'+modes[form.value.mode]:'确认修改社群设置')
const sourceHint=(value:string)=>value==='default'?'切换运营模式时，使用对应模式的默认规则。':'已手动指定，切换模式后保留本项选择。'
const invalid=computed(()=>!validHome(form.value.circleName))
function cancel() {
  if (saving.value) return
  undo.value=conflict.value=false
  reviewed.value=undefined
}
watch(saving,value=>emit('busy',value),{flush:'sync'})
</script>

<template>
  <div v-if="stale" class="desk-card policy-error" role="alert">
    草稿内容不完整，请放弃旧草稿后再修改。
    <button class="desk-link" type="button" @click="discard">放弃草稿</button>
  </div>
  <div v-else class="policy-layout">
    <form class="desk-card policy-form" @submit.prevent="review">
      <div class="policy-block" role="radiogroup" aria-labelledby="policy-mode">
        <h2 id="policy-mode">运营模式</h2>
        <div class="policy-modes">
          <label v-for="(label,key) in modes" :key="key" :class="{active:form.mode===key}">
            <input v-model="form.mode" type="radio" name="mode" :value="key" :disabled="!enabled">
            <span><b>{{ label }}</b><small>{{ key==='open'?'平台用户可以发现本社群':'不在平台公开推荐或列出' }}</small></span>
          </label>
        </div>
      </div>
      <div class="policy-block" role="radiogroup" aria-labelledby="policy-join">
        <h2 id="policy-join">加入方式</h2>
        <div class="policy-options">
          <label v-for="(label,key) in joins" :key="key" :class="{active:form.join===key}">
            <input v-model="form.join" type="radio" name="join" :value="key" :disabled="!enabled">{{ label }}
          </label>
        </div>
        <small>{{ sourceHint(form.join) }}</small>
      </div>
      <div class="policy-block" role="radiogroup" aria-labelledby="policy-invite">
        <h2 id="policy-invite">邀请权限</h2>
        <div class="policy-options">
          <label v-for="(label,key) in invites" :key="key" :class="{active:form.invite===key}">
            <input v-model="form.invite" type="radio" name="invite" :value="key" :disabled="!enabled">{{ label }}
          </label>
        </div>
        <small>{{ sourceHint(form.invite) }}</small>
      </div>
      <div class="policy-block">
        <h2><label for="policy-home">首页名称</label></h2>
        <div class="policy-home">
          <input id="policy-home" v-model.trim="form.circleName" autocomplete="off" placeholder="留空跟随平台" maxlength="6"
            :disabled="!enabled" :aria-invalid="invalid" aria-describedby="policy-home-hint">
          <small id="policy-home-hint" :class="{'policy-error':invalid}">3 个汉字或 1 至 6 个英文字母。仅修改小程序首页名称。</small>
        </div>
      </div>
      <div v-if="warning || error" role="alert" class="policy-error">
        {{ error }} {{ warning }}
        <button v-if="blocked" type="button" class="desk-link" @click="emit('refresh')">载入最新设置</button>
      </div>
      <footer class="policy-actions">
        <small v-if="invalid" class="policy-error">名称格式不正确，请修改。</small>
        <small v-else-if="changed">{{ warning?'修改尚未生效。':'草稿已保留，当前设置尚未改变。' }}</small>
        <small v-else>当前设置已生效</small>
        <button class="policy-btn" type="button" :disabled="!enabled || !changed" @click="undo=true">撤销更改</button>
        <button class="policy-btn primary" type="submit" :disabled="!canSave">保存设置</button>
      </footer>
    </form>
    <aside>
      <section class="desk-card policy-preview" aria-live="polite">
        <header><h2>规则预览</h2><span :class="{pending:changed}">{{ changed?'待保存':'当前生效' }}</span></header>
        <dl>
          <div v-for="row in preview.rows" :key="row.label"><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></div>
        </dl>
        <p>{{ preview.joining }}入群后先成为普通成员。</p>
      </section>
      <section class="desk-card policy-visibility">
        <h2>{{ switching?'切换后，谁能看到内容？':'内容可见范围' }}</h2>
        <p>{{ switching?preview.effect:preview.visibility }}</p>
        <small>旧分享链接按打开时的权限判断。{{ switching?'切换将保留操作记录。':'报名资格单独设置。' }}</small>
      </section>
    </aside>
    <el-dialog v-if="reviewed || undo || conflict" :model-value="true" :title="title" align-center class="policy-modal"
      modal-class="policy-overlay" width="min(566px,94vw)" :close-on-click-modal="false" :show-close="!saving"
      :close-on-press-escape="!saving" @close="cancel">
      <p v-if="conflict">当前页面保留了你的修改，尚未生效。请重新载入最新规则后再核对，避免覆盖其他窗口的更改。</p>
      <p v-else-if="undo">恢复当前已生效的设置，并放弃这份未提交的草稿。</p>
      <template v-else-if="reviewed">
        <div class="policy-target"><b>{{ name }}</b> · 仅影响当前社群</div>
        <table class="policy-compare">
          <thead><tr><th>项目</th><th>当前</th><th>保存后</th></tr></thead>
          <tbody>
            <tr v-for="{current,next,different} in comparison" :key="current.label">
              <th scope="row">{{ current.label }}</th>
              <td>{{ current.value }}<small v-if="current.source">{{ current.source }}</small></td>
              <td :class="{different}"><b>{{ next.value }}</b><small v-if="next.source">{{ next.source }}</small></td>
            </tr>
          </tbody>
        </table>
        <div class="policy-tip" :class="{switching}">
          <DeskIcon name="info" />
          <span>{{ switching?preview.effect+'旧链接按当前权限访问，系统会保留本次操作记录。':'本次只修改上述设置，现有社群成员及邀请关系不变。' }}</span>
        </div>
      </template>
      <template #footer>
        <div class="policy-actions">
          <button type="button" class="policy-btn" :disabled="saving" @click="cancel">{{ conflict?'返回查看':undo?'取消':'返回修改' }}</button>
          <button v-if="conflict" type="button" class="policy-btn primary" @click="emit('refresh')">载入最新设置</button>
          <button v-else-if="undo" type="button" class="policy-btn primary" @click="discard();cancel()">撤销更改</button>
          <button v-else type="button" class="policy-btn primary" :disabled="saving" @click="save">{{ saving?'保存中…':'确认生效' }}</button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style src="./policy-editor.css"></style>
