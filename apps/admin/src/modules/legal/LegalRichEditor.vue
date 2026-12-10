<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { blocksFromDom, legalBlocks, legalLink, legalRichPrefix, renderLegalBlocks, serializeLegalBlocks } from './legal-rich-text'

const props = defineProps<{ modelValue: string; label: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const editor = ref<globalThis.HTMLElement>()
const composing = ref(false)
const linkOpen = ref(false)
const linkInput = ref<globalThis.HTMLInputElement>()
const linkUrl = ref('')
const linkError = ref('')
let lastEmitted: string | undefined
let selection: globalThis.Range | undefined

watchEffect(() => {
  if (!editor.value || props.modelValue === lastEmitted) return
  renderLegalBlocks(editor.value, legalBlocks(props.modelValue))
  lastEmitted = props.modelValue
  selection = undefined
})

function rememberSelection() {
  const current = globalThis.getSelection()
  if (!editor.value || !current?.rangeCount) return
  const range = current.getRangeAt(0)
  if (editor.value.contains(range.commonAncestorContainer)) selection = range.cloneRange()
}
onMounted(() => globalThis.document.addEventListener('selectionchange', rememberSelection))
onBeforeUnmount(() => globalThis.document.removeEventListener('selectionchange', rememberSelection))

function restoreSelection() {
  const host = editor.value
  if (!host) return
  const current = globalThis.getSelection()
  if (!current) return
  host.focus({ preventScroll: true })
  const range = selection && host.contains(selection.commonAncestorContainer) ? selection : globalThis.document.createRange()
  if (range !== selection) { range.selectNodeContents(host); range.collapse(false) }
  current.removeAllRanges()
  current.addRange(range)
  return range
}

function update() {
  const host = editor.value
  if (!host || composing.value) return
  const value = serializeLegalBlocks(blocksFromDom(host))
  if (value === lastEmitted) return
  lastEmitted = value
  emit('update:modelValue', value)
}

function format(command: string, value?: string) {
  if (props.disabled || !restoreSelection()) return
  globalThis.document.execCommand(command, false, value)
  rememberSelection()
  update()
}

function openLink() {
  if (props.disabled) return
  const node = selection?.startContainer
  const anchor = (node?.nodeType === 1 ? node as globalThis.Element : node?.parentElement)?.closest('a')
  linkUrl.value = anchor?.getAttribute('href') ?? ''
  linkOpen.value = true
  linkError.value = ''
  if (anchor && selection?.collapsed) selection.selectNodeContents(anchor)
}
watchEffect(() => { if (linkOpen.value) linkInput.value?.focus() })

function closeLink() {
  linkOpen.value = false
  restoreSelection()
}

function setLink() {
  const href = legalLink(linkUrl.value.trim())
  if (!href) { linkError.value = '请输入完整的 HTTPS 网址'; return }
  if (!selection || selection.collapsed) {
    const link = globalThis.document.createElement('a')
    link.href = href
    link.textContent = href
    format('insertHTML', link.outerHTML)
  } else format('createLink', href)
  closeLink()
}

function paste(event: globalThis.ClipboardEvent) {
  const clipboard = event.clipboardData
  const host = editor.value
  if (!host || !clipboard || props.disabled) return
  rememberSelection()
  const text = clipboard.getData('text/plain').replace(/\r\n/g, '\n')
  const html = clipboard.getData('text/html')
  // A copied document or clipboard markup is reduced to the same allowed blocks as a server response.
  if (text.startsWith(legalRichPrefix) || html) {
    const template = globalThis.document.createElement('template')
    template.innerHTML = html
    const blocks = text.startsWith(legalRichPrefix) ? legalBlocks(text) : blocksFromDom(template.content)
    const clean = globalThis.document.createElement('div')
    renderLegalBlocks(clean, blocks)
    if (!clean.textContent?.trim()) return
    if (!host.textContent?.trim()) {
      renderLegalBlocks(host, blocks)
      selection = undefined
      restoreSelection()
      update()
    } else format('insertHTML', clean.innerHTML)
  } else if (text) format('insertText', text)
}
</script>

<template>
  <div class="legal-editor">
    <div
      class="legal-toolbar"
      role="group"
      aria-label="正文格式"
    >
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('formatBlock', 'p')"
      >
        正文
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('formatBlock', 'h2')"
      >
        标题
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('formatBlock', 'h3')"
      >
        小标题
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('bold')"
      >
        <strong>加粗</strong>
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('insertUnorderedList')"
      >
        项目列表
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('insertOrderedList')"
      >
        编号列表
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="openLink"
      >
        链接
      </button>
    </div>
    <form
      v-if="linkOpen"
      class="legal-link-form"
      @submit.prevent="setLink"
      @keydown.esc.prevent="closeLink"
    >
      <input
        ref="linkInput"
        v-model="linkUrl"
        type="text"
        inputmode="url"
        aria-label="链接网址"
        placeholder="https://example.com"
        :disabled="disabled"
      >
      <button
        type="submit"
        :disabled="disabled"
      >
        应用链接
      </button>
      <button
        type="button"
        :disabled="disabled"
        @click="format('unlink'); closeLink()"
      >
        移除链接
      </button>
      <button
        type="button"
        @click="closeLink"
      >
        取消
      </button>
      <span
        v-if="linkError"
        role="alert"
      >{{ linkError }}</span>
    </form>
    <div
      ref="editor"
      class="legal-document-body editor"
      :contenteditable="!disabled"
      role="textbox"
      aria-multiline="true"
      :aria-label="label"
      :aria-disabled="disabled"
      @input="update"
      @compositionstart="composing = true"
      @compositionend="composing = false; update()"
      @paste.prevent="paste"
      @drop.prevent
    />
    <p
      v-if="modelValue.length > 20000"
      class="limit"
      role="status"
    >
      正文及格式已超出可保存的长度，请缩减内容后再保存。
    </p>
  </div>
</template>

<style scoped>
.legal-editor{border:1px solid #d5ded7;border-radius:8px;background:#fff}
.legal-editor:focus-within{border-color:#297354}
.legal-toolbar,.legal-link-form{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-bottom:1px solid #e3e9e3;background:#f5f8f5}
.legal-toolbar{border-radius:8px 8px 0 0}
button{padding:5px 10px;border:1px solid transparent;border-radius:4px;background:none;color:#183f30;font:inherit;font-size:13px;cursor:pointer}
button:hover,button:focus-visible{background:#e1eee4;border-color:#d0e1d4}
button:disabled{opacity:.6;cursor:default}
.legal-link-form{background:#fff;align-items:center}
.legal-link-form input{flex:1;min-width:160px;border:1px solid #c9d8ce;border-radius:4px;padding:6px 8px;font:inherit}
.legal-link-form span,.limit{color:#852c28;font-size:13px}
.editor{min-height:280px;max-height:58vh;overflow:auto;padding:16px;outline:none}
.editor[aria-disabled=true]{background:#f7f9f7}
.limit{margin:0;padding:0 16px 10px}
</style>
