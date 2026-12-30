<script setup lang="ts">
import { computed, ref } from 'vue'
import { titleTabs } from './title-tools'
import DeskIcon from './DeskIcon.vue'
import TitleAssignment from './TitleAssignment.vue'
import TitleSettingsPanel from './TitleSettingsPanel.vue'
import './title-desk.css'

const props = defineProps<{ readOnly?:boolean; group:string; token:string; actor:string; name:string; permissions:string[]; chair:boolean }>()
const emit = defineEmits<{ denied:[status:number] }>()
const tabs = computed(()=>titleTabs(props.chair,props.permissions))
const selected = ref(tabs.value[0]?.key)
const current = computed(()=>tabs.value.find(tab=>tab.key===selected.value) ?? tabs.value[0])
const revision = ref(0)
const scope = computed(()=>({readOnly:props.readOnly,group:props.group,token:props.token,actor:props.actor,name:props.name}))
const busy = ref(false)
function select(key:typeof selected.value) {
  if (key!==current.value?.key) {
    busy.value=false
    selected.value=key
  }
}
</script>

<template>
  <section class="td-desk">
    <div class="td-head">
      <h1>职务管理</h1>
      <button v-if="current" class="td-btn" :disabled="busy" @click="revision++">
        <DeskIcon name="refresh" />刷新
      </button>
    </div>
    <nav class="desk-tabs" aria-label="职务管理">
      <button v-for="tab in tabs" :key="tab.key" :aria-pressed="current===tab" :class="{chosen:current===tab}"
        @click="select(tab.key)">
        {{ tab.label }}
      </button>
    </nav>
    <div v-if="current" :key="[group,actor,current.key,revision].join('/')" class="desk-card td-paper">
      <TitleAssignment v-if="current.key==='assign'" v-bind="scope" @busy="busy=$event" @denied="emit('denied',$event)" />
      <TitleSettingsPanel v-else v-bind="scope" :view="current.key" @busy="busy=$event" @denied="emit('denied',$event)" />
    </div>
    <p v-else>暂无职务管理权限，请联系会长管理员。</p>
  </section>
</template>
