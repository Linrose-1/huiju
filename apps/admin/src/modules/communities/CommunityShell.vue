<script setup lang="ts">
import DeskIcon from './DeskIcon.vue'
import logo from './youjudian.svg'
defineProps<{
  platform?: boolean
  choosing?: boolean
  brand?: { visible: boolean; displayName: string; logoUrl: string | null }
  name: string
  role?: string
}>()
</script>

<template>
  <div class="community-shell" :class="{ 'office-shell':!platform, choosing }">
    <header class="desk-header">
      <div class="desk-brand">
        <template v-if="!brand || brand.visible">
          <img v-if="!brand || (!brand.logoUrl && brand.displayName==='有聚点')" :src="logo" alt="有聚点">
          <strong v-else :title="brand.displayName">
            <img v-if="brand.logoUrl" :src="brand.logoUrl" alt="">{{ brand.displayName }}
          </strong>
          <i />
        </template>
        {{ platform ? '平台后台' : '社群后台' }}
      </div>
      <div class="desk-context"><slot name="context" /></div>
      <el-dropdown trigger="click" placement="bottom-end" :popper-class="platform?'':'office-account-menu'">
        <button class="desk-identity" type="button" aria-label="账号菜单">
          <span v-if="role">{{ role }}</span>
          <b>{{ Array.from(name)[0] }}</b>
          <strong :title="name">{{ name }}</strong>
          <DeskIcon name="down" />
        </button>
        <template #dropdown><el-dropdown-menu>
          <div v-if="!platform" class="office-account-name"><b>{{ name }}</b><small>{{ role }}</small></div>
          <slot name="account" />
        </el-dropdown-menu></template>
      </el-dropdown>
    </header>
    <aside v-if="!choosing" class="desk-sidebar">
      <nav :aria-label="platform ? '平台社群管理导航' : '社群管理导航'"><slot name="navigation" /></nav>
      <el-dropdown trigger="click" placement="top-start" :popper-class="platform?'':'office-account-menu'">
        <button class="desk-nav desk-account" type="button">
          <DeskIcon :name="platform ? 'user' : 'computer'" />
          {{ platform ? '平台账号' : '个人账号' }}
          <DeskIcon name="right" />
        </button>
        <template #dropdown><el-dropdown-menu>
          <div v-if="!platform" class="office-account-name"><b>{{ name }}</b><small>{{ role }}</small></div>
          <slot name="account" />
        </el-dropdown-menu></template>
      </el-dropdown>
    </aside>
    <main class="desk-main"><slot /></main>
  </div>
</template>

<style>
.community-shell {
  --pine: #086945;
  --ink: #101f24;
  --secondary: #415363;
  --edge: #dce7e4;
  --mint: #eaf6f2;
  --el-color-primary: var(--pine);
  --el-color-primary-light-9: var(--mint);
  --head-height: 68px;
  --side-width: clamp(198px,16.32vw,254px);
  display: grid; grid-template-columns: var(--side-width) minmax(0, 1fr); grid-template-rows: auto 1fr;
  min-height: 100dvh; background: #f2f8f6; color: var(--ink); font-size: 16px;
  font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.community-shell :is(button,a) { -webkit-tap-highlight-color: transparent; }
.community-shell button:enabled { cursor:pointer; }
.community-shell :is(a,button):focus-visible { outline: 2px solid #158261; outline-offset: 2px; }
.desk-header {
  position: sticky; z-index: 15; top: 0; grid-column: 1/-1; display: grid;
  grid-template-columns: var(--side-width) minmax(0,1fr) auto; align-items: center;
  height: var(--head-height); background: white; border-bottom: 1px solid var(--edge); padding-right: 22px;
}
.desk-brand, .desk-context, .desk-identity, .desk-nav, .desk-link {
  display: flex; align-items: center; gap: 12px; min-width: 0;
}
.desk-brand { padding-left: clamp(12px,1.4vw,22px); font-weight: 600; white-space: nowrap; }
.desk-brand > img { width: clamp(94px,8.2vw,128px); }
.desk-brand i { width: 1px; height: 22px; background: var(--edge); }
.desk-brand strong, .desk-identity strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.desk-brand strong { color: var(--pine); font-size: 19px; }
.desk-brand strong img { width: 30px; height: 30px; vertical-align: middle; object-fit: contain; margin-right: 6px; }
.desk-context { padding: 0 24px 0 clamp(28px,4vw,66px); }
.desk-identity, .desk-nav, .desk-link {
  background: none; padding: 0; border: 0; font: inherit; text-decoration: none; color: var(--ink); text-align: left;
}
.desk-identity { font-size: 15px; gap: 9px; }
.desk-identity span { padding-right: 16px; margin-right: 4px; border-right: 1px solid var(--edge); color: var(--secondary); }
.desk-identity b { display: grid; place-content: center; width: 34px; height: 34px; border-radius: 50%; background: var(--mint); }
.desk-identity strong { max-width: 9em; }
.desk-identity .desk-icon, .desk-account .desk-icon:last-child, .desk-link .desk-icon { width: 1em; height: 1em; }
.desk-sidebar {
  position: sticky; top: var(--head-height); background: white; border-right: 1px solid var(--edge); align-self: start;
  display: flex; flex-direction: column; height: calc(100dvh - var(--head-height)); overflow-y: auto;
  padding: 22px 14px 10px;
}
.desk-sidebar nav { flex: 1; }
.desk-sidebar .desk-group + .desk-group { margin-top: 30px; }
.desk-group > span { display: block; color: var(--secondary); font-size: 13px; margin: 0 0 8px 14px; }
.desk-nav { width: 100%; min-height: 45px; margin-bottom: 5px; padding: 10px 15px; border-radius: 7px; }
.desk-nav:hover, .desk-identity:hover { background: var(--mint); }
.desk-nav.active { background: var(--pine); color: white; font-weight: 600; }
.desk-nav .desk-icon { color: var(--secondary); }
.desk-nav.active .desk-icon { color: currentColor; }
.desk-sidebar > .el-dropdown { display:flex; margin: 24px 8px 0; border-top: 1px solid var(--edge); padding-top: 12px; }
.desk-account { font-size: 15px; margin: 0; padding: 10px 7px; }
.desk-account .desk-icon:last-child { margin-left: auto; }
.desk-main { padding: 22px clamp(20px,2.25vw,36px) 26px; min-width: 0; }
.desk-main h1 { margin: 0; font-size: 27px; line-height: 1.5; color: #102c26; font-weight: 700; }
.desk-card { background: white; border: 1px solid var(--edge); box-shadow: 0 4px 13px #224e4209; border-radius: 10px; min-width: 0; padding: 20px 22px; }
.desk-link { gap: 4px; color: var(--pine); font-size: 15px; font-weight: 500; }
.desk-link:hover { text-decoration: underline; }
.desk-tabs { display: flex; align-items: stretch; gap: clamp(19px,2.6vw,42px); border-bottom: 1px solid var(--edge); overflow-x: auto; }
.desk-tabs button {
  color: var(--secondary); background: transparent; border: 0; white-space: nowrap; font-size: 16px;
  padding: 0 0 11px; min-height: 38px; position: relative;
}
.desk-tabs button:hover { color: var(--pine); }
.desk-tabs .chosen { color: #0e3126; font-weight: 700; }
.desk-tabs .chosen::after { content: ''; position: absolute; bottom: 0; left: 0; right: 0; height: 4px; background: var(--pine); border-radius: 2px; }
@media (max-width: 1150px) {
  .desk-context { padding-left: 18px; }
  .desk-identity span { font-size: 13px; }
  .desk-sidebar { padding-inline: 10px; }
  .desk-main { padding-inline: 18px; }
  .desk-tabs { gap: 20px; }
  .desk-tabs button { font-size: 15px; }
}
@media (max-width: 930px) {
  .community-shell { display: block; }
  .desk-header { position: static; padding: 10px 16px; grid-template-columns: 1fr auto; height: auto; gap: 12px; }
  .desk-brand { padding-left: 0; }
  .desk-context { padding: 0; grid-column: 1/-1; grid-row: 2; }
  .desk-sidebar { position: static; height: auto; flex-direction: row; overflow-x:auto; border: 0; border-bottom: 1px solid var(--edge); padding: 6px 12px; }
  .desk-sidebar nav, .desk-sidebar .desk-group { display: flex; align-items: center; }
  .desk-sidebar .desk-group + .desk-group { margin: 0; }
  .desk-group > span { display: none; }
  .desk-nav { flex:none; width:auto; min-height: 38px; margin: 0; padding: 7px 12px; white-space: nowrap; font-size: 14px; }
  .desk-sidebar > .el-dropdown { margin: 0; padding: 0; border:0; }
  .desk-main { padding: 16px; }
  .desk-card { padding: 14px; }
  .desk-main h1 { font-size: 23px; }
}
@media (max-width: 620px) {
  .desk-identity span { display:none; }
  .desk-identity strong { max-width: 4em; }
  .desk-brand { font-size: 13px; gap: 6px; }
  .desk-brand > img { width: 78px; }
  .desk-main { padding: 12px; }
}
.office-shell { --side-width:clamp(198px,16.3vw,254px); --mint:#e7f5ee; --ink:#111f2b; --pine:#066844; background:#f3f9f7; }
.office-shell.choosing .desk-main { grid-column:1/-1; }
.office-shell .desk-tabs .chosen { color:var(--pine); }
.office-shell .desk-nav .desk-icon { color:inherit; }
.office-shell .desk-card { box-shadow:0 4px 14px #1d554509; }
.office-shell .desk-identity b { color:var(--pine); }
.office-account-menu .el-dropdown-menu { min-width:240px; padding:9px; }
.office-account-menu .el-dropdown-menu__item { border-radius:6px; gap:14px; font-size:15px; padding:11px 16px; }
.office-account-menu .desk-icon { color:#456456; }
.office-account-name { padding:8px 16px 16px; border-bottom:1px solid #dde7e4; margin-bottom:6px; max-width:265px; overflow-wrap:anywhere; font-size:17px; }
.office-account-name small { display:block; color:#415363; margin-top:4px; }
@media(min-width:1151px) {
  .office-shell .desk-brand { font-size:18px; padding-left:25px; gap:14px; }
  .office-shell .desk-brand > img { width:108px; }
  .office-shell .desk-context { padding-left:31px; }
  .office-shell .desk-identity { font-size:17px; }
  .office-shell .desk-identity span { font-size:16px; }
  .office-shell .desk-nav { font-size:18px; min-height:47px; padding:10px 17px; gap:15px; }
  .office-shell .desk-group > span { font-size:15px; }
  .office-shell .desk-tabs { gap:clamp(18px,2.4vw,36px); }
  .office-shell .desk-tabs button { font-size:clamp(16px,1.25vw,18px); min-height:43px; }
  .office-shell .desk-main { padding:24px clamp(24px,2.16vw,36px) 26px; }
}
@media(max-width:620px) {
  .office-shell .desk-context { gap:8px; }
  .office-shell .desk-identity { gap:5px; }
  .office-shell .desk-identity strong { max-width:3em; }
  .office-shell .desk-context:empty { display:none; }
}
</style>
