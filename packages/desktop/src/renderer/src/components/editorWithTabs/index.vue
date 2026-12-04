<template>
  <div class="editor-with-tabs">
    <tabs v-show="showTabBar" />
    <div class="editor-comment-layout">
      <div
        class="container"
        :class="{ 'has-minimap': preferences.minimapEnabled && !pdf && !plainText, 'minimap-left': preferences.minimapSide === 'left' }"
        :style="{ '--minimap-width': `${Math.min(160, Math.max(60, preferences.minimapMaxColumn * preferences.minimapScale))}px` }"
        @contextmenu.capture="!pdf && handleScrollContextMenu($event)"
      >
        <editor
          v-if="hasMarkdown"
          v-show="!plainText && !pdf"
          v-ui-motion="!sourceCode && !plainText && !pdf"
          :markdown="markdown"
          :cursor="cursor"
          :text-direction="textDirection"
          :platform="platform"
          @ready="editorMounted"
        />
        <source-code
          v-if="sourceCode && renderedReady && !plainText && !pdf"
          v-ui-motion.appear="sourceCode"
          :markdown="markdown"
          :muya-index-cursor="muyaIndexCursor"
          :text-direction="textDirection"
        />
        <plain-text-editor
          v-if="hasPlainText"
          v-show="plainText"
          v-ui-motion.appear="plainText"
          :active="plainText"
        />
        <editor-minimap
          v-if="preferences.minimapEnabled && !pdf && !plainText"
          :plain-text="plainText"
          :source-code="sourceCode"
        />
        <pdf-reader
          v-if="pdf && currentFile && pdfEnabled"
          :key="currentFile.id"
          :file="currentFile"
        />
        <p
          v-if="pdf && !pdfEnabled"
          role="status"
        >
          {{ t('menu.file.open') }}：PDF 阅读器未安装，请重新运行安装程序并勾选“同时安装 PDF 阅读器”。
        </p>
      </div>
      <markdown-comments
        v-if="commentsStore.visible && currentFile && !pdf && !plainText"
        :key="currentFile.id + currentFile.pathname"
        :file="currentFile"
        @close="commentsStore.visible = false"
      />
    </div>
    <bottom-toolbar
      v-if="!plainText && !pdf"
      :source-code="sourceCode"
    />
    <div
      v-if="!plainText && !pdf"
      class="editor-status-bar"
    >
      <div
        class="editor-mode-switch"
        role="group"
        :aria-label="t('menu.view.sourceCodeMode')"
      >
        <button
          type="button"
          :class="{ active: sourceCode }"
          :aria-label="t('bottomToolbar.sourceMode')"
          :aria-pressed="sourceCode"
          :title="`${t('bottomToolbar.sourceMode')} (Ctrl+/)`"
          @mousedown.prevent
          @click="setSourceMode(true)"
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
          ><path d="m8 6-6 6 6 6m8-12 6 6-6 6" /></svg>
        </button>
        <button
          type="button"
          :class="{ active: !sourceCode }"
          :aria-label="t('bottomToolbar.renderedMode')"
          :aria-pressed="!sourceCode"
          :title="`${t('bottomToolbar.renderedMode')} (Ctrl+/)`"
          @mousedown.prevent
          @click="setSourceMode(false)"
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle
              cx="12"
              cy="12"
              r="3"
            />
          </svg>
        </button>
      </div>
      <button
        class="md-comments-toggle"
        type="button"
        :aria-pressed="commentsStore.visible"
        :title="locale.startsWith('zh') ? `正文批注与 Agent 问答（${commentShortcutLabel}）` : `Comment on the text and ask an Agent (${commentShortcutLabel})`"
        @mousedown.prevent
        @click="toggleComments"
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
        ><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" /><path d="M7 8h10M7 12h7" /></svg>
        {{ commentLabel }}
        <span
          v-if="openCommentCount"
          class="md-comments-count"
        >{{ openCommentCount }}</span>
      </button>
      <div class="editor-status-bar-tail">
        <export-progress />
        <word-counter
          :word-count="currentFile?.wordCount"
          :selection-word-count="selectionWordCount"
        />
      </div>
    </div>
    <editor-context-menu
      v-if="!pdf"
      :source-code="sourceCode || plainText"
    />
    <tab-notifications />
  </div>
</template>

<script setup lang="ts">
import { vUiMotion } from '@/util/uiMotion'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isPdfFile } from '@shared/pdf'
import { useI18n } from 'vue-i18n'
import { isPlainTextFile } from '@shared/plainText'
import { usePreferencesStore } from '@/store/preferences'
import { useMarkdownCommentsStore } from '@/store/markdownComments'
const EditorMinimap = defineAsyncComponent(() => import('../minimap/index.vue'))
import bus from '@/bus'
import { handleScrollContextMenu } from '@/contextMenu/minimap'
const PlainTextEditor = defineAsyncComponent(() => import('./plainTextWorkspace.vue'))
import { useEditorStore } from '@/store/editor'
import { storeToRefs } from 'pinia'
import Tabs from './tabs.vue'
// TXT never crosses this boundary; both MD views share initialization and engine history.
let markdownEditors: Promise<[typeof import('./editor.vue'), typeof import('./sourceCode.vue')]> | undefined
const loadMarkdownEditors = () => markdownEditors ??= Promise.all([import('./editor.vue'), import('./sourceCode.vue')])
const Editor = defineAsyncComponent(async() => (await loadMarkdownEditors())[0])
const SourceCode = defineAsyncComponent(async() => (await loadMarkdownEditors())[1])
import TabNotifications from './notifications.vue'
import BottomToolbar from '../bottomToolbar/index.vue'
import EditorContextMenu from '../editorContextMenu/index.vue'
import ExportProgress from './exportProgress.vue'
import WordCounter from '../wordCounter/index.vue'

const props = defineProps<{
  markdown: string
  // `cursor` originates as `IFileState.cursor` which is `unknown`
  // (see src/shared/types/files.ts); align here instead of forcing every
  // caller to widen.
  cursor: unknown
  muyaIndexCursor?: unknown
  sourceCode: boolean
  showTabBar: boolean
  textDirection: string
  platform: string
}>()
const { t, locale } = useI18n()
const MarkdownComments = defineAsyncComponent(() => import('./markdownComments.vue'))
const commentsStore = useMarkdownCommentsStore()
const commentLabel = computed(() => locale.value.startsWith('zh') ? '批注' : 'Comments')
const openCommentCount = computed(() => commentsStore.data.threads.filter(thread => thread.status === 'open').length)
const toggleComments = () => {
  if (commentsStore.visible) {
    commentsStore.visible = false

    return
  }

  // `openComposer` seeds the compose box from a live document selection; with no
  // selection it is a no-op, so the panel still opens in browse mode.
  commentsStore.openComposer()
  commentsStore.visible = true
}
const commentShortcutLabel = computed(() => props.platform === 'linux' ? 'Ctrl+Alt+Shift+M' : 'Ctrl+Alt+M')
const commentShortcut = (event: KeyboardEvent) => {
  // `Command+Option+M` is already taken by the math formula command on macOS, so
  // the comment shortcut always uses Control. Linux binds Ctrl+Alt+M to math
  // formula, so it gets Shift there. AltGr reports as Ctrl+Alt on Windows/Linux;
  // that is character input, never a shortcut.
  if (event.getModifierState?.('AltGraph')) return
  const wantsShift = props.platform === 'linux'
  if (event.shiftKey !== wantsShift) return
  if (event.ctrlKey && event.altKey && !event.metaKey && event.key.toLowerCase() === 'm' && !pdf.value && !plainText.value) {
    event.preventDefault()
    toggleComments()
  }
}
onMounted(() => window.addEventListener('keydown', commentShortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', commentShortcut))
const setSourceMode = (value: boolean): void => {
  if (props.sourceCode !== value) bus.emit('view:toggle-view-entry', 'sourceCode')
}

const { currentFile, selectionWordCount } = storeToRefs(useEditorStore())
const PdfReader = defineAsyncComponent(() => import('./pdfReader.vue'))
watch(() => currentFile.value?.id, () => { commentsStore.activeThreadId = '' })
const pdfEnabled = window.electron.pdfEnabled
const pdf = computed(() => isPdfFile(currentFile.value?.filename || ''))
const plainText = computed(() => isPlainTextFile(currentFile.value?.filename || ''))
const hasPlainText = ref(false)
const hasMarkdown = ref(false)
const renderedReady = ref(false)
let pendingExport: { options: unknown; fileId: string | undefined } | undefined
const requestExport = (options: unknown) => {
  if (renderedReady.value || plainText.value || pdf.value) return
  pendingExport = { options, fileId: currentFile.value?.id }
  hasMarkdown.value = true
}
const editorMounted = () => {
  renderedReady.value = true
  if (pendingExport && pendingExport.fileId === currentFile.value?.id) bus.emit('export', pendingExport.options)
  pendingExport = undefined
}
bus.on('export', requestExport)
onBeforeUnmount(() => bus.off('export', requestExport))
const preferences = usePreferencesStore()
watch(plainText, value => { if (value) hasPlainText.value = true }, { immediate: true })
watch(() => !plainText.value && !pdf.value, value => { if (value) hasMarkdown.value = true }, { immediate: true })
watch(() => [props.sourceCode, plainText.value, pdf.value] as const, ([source, plain, isPdf]) => {
  const windowId = window.marktext?.env?.windowId ?? -1
  window.electron.ipcRenderer.send('mt::set-editor-format-menus-enabled', windowId, !source && !plain && !isPdf, plain || isPdf, isPdf)
}, { immediate: true })
watch(() => [currentFile.value?.id, plainText.value] as const, ([id, plain], [oldId, oldPlain]) => {
  if (id !== oldId || plain === oldPlain || !currentFile.value) return
  const { markdown, cursor, history, muyaIndexCursor } = currentFile.value
  bus.emit('file-changed', { id, markdown, cursor, history, muyaIndexCursor, renderCursor: true })
})
</script>

<style scoped>
.editor-with-tabs {
  position: relative;
  height: 100%;
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;

  overflow: hidden;
  background: var(--editorBgColor);
  margin: 4px 6px 6px 4px;
  border: 1px solid var(--editorColor10);
  border-radius: var(--shell-panel-radius);
  & > .editor-comment-layout {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  & .container {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
}
.md-comments-toggle { display: inline-flex; align-items: center; gap: 5px; border: 0; padding: 3px 8px; border-radius: 5px; color: var(--editorColor); background: transparent; cursor: pointer; }
.md-comments-toggle:hover, .md-comments-toggle[aria-pressed="true"] { background: var(--editorColor04); }
.md-comments-toggle:focus-visible { outline: 2px solid var(--themeColor); }
.md-comments-toggle svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.7; }
.md-comments-count { min-width: 15px; height: 15px; padding: 0 4px; border-radius: 8px; background: var(--themeColor); color: var(--editorBgColor); font-size: 10px; font-weight: 600; line-height: 15px; text-align: center; box-sizing: border-box; }
.editor-status-bar {
  flex: none;
  height: 28px;
  box-sizing: border-box;
  /* Keep the bottom-right corner clear for the fixed-position arcade launcher
     (32px wide at right:14px), so the word counter never renders underneath it. */
  padding: 0 54px 0 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid var(--editorColor04);
}
.editor-status-bar-tail {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}
.editor-mode-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 14px;
  background: var(--editorColor04);
}
.editor-mode-switch button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 12px;
  color: var(--editorColor50);
  background: transparent;
  cursor: pointer;
}
.editor-mode-switch button.active {
  color: var(--editorColor);
  background: var(--editorBgColor);
  box-shadow: 0 1px 3px var(--editorColor10);
}
.editor-mode-switch button:hover { color: var(--editorColor); }
.editor-mode-switch button:focus-visible { outline: 2px solid var(--themeColor); outline-offset: 1px; }
.editor-mode-switch svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>

<style>
.editor-with-tabs > .container.has-minimap:not(.minimap-left) .editor-component { padding-right: calc(var(--minimap-width) + 12px); }
.editor-with-tabs > .container.has-minimap:not(.minimap-left) .CodeMirror-lines { padding-right: calc(var(--minimap-width) + 12px); }
.editor-with-tabs > .container.minimap-left.has-minimap > .editor-wrapper,
.editor-with-tabs > .container.minimap-left.has-minimap > .source-code,
.editor-with-tabs > .container.minimap-left.has-minimap > .plain-text-editor { margin-left: calc(var(--minimap-width) + 12px); width: calc(100% - var(--minimap-width) - 12px); }
.editor-with-tabs > .container.minimap-left .editor-minimap { left: 0; right: auto; }
</style>
