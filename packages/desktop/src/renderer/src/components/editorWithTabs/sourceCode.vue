<template>
  <div
    ref="sourceCodeContainer"
    class="source-code"
    :class="{ virtualized }"
  >
    <editor-search />
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef, markRaw, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { isPlainTextFile } from '@shared/plainText'
import { type CommentSelectionRequest, type CommentLocation } from '@shared/markdownComments'
import { isPdfFile } from '@shared/pdf'
import { useEditorStore } from '@/store/editor'
import { usePreferencesStore } from '@/store/preferences'
import { findMarkdownHeadingLine, scrollSourceEditorToLine } from '@/util/sourceModeToc'
import { storeToRefs } from 'pinia'
import type CodeMirror from 'codemirror'
import codeMirror, { setCursorAtFirstLine, setTextDirection } from '../../codeMirror'
import { wordCount as getWordCount } from '@muyajs/core/utils/wordCount'
import { adjustCursor } from '../../util'
import bus from '../../bus'
import { oneDarkThemes, railscastsThemes } from '@/config'
import EditorSearch from '../search/index.vue'
import { bindSourceSearch } from './sourceSearch'
import { sourceHeadings } from '@muyajs/core/utils/sourceHeadings'
import '@/assets/themes/codemirror/one-dark.css'

interface MuyaIndexCursorLike {
  anchor: CodeMirror.Position
  focus: CodeMirror.Position
}

const props = defineProps<{
  markdown?: string
  muyaIndexCursor?: unknown
  textDirection: string
}>()

const editorStore = useEditorStore()
const preferencesStore = usePreferencesStore()

const sourceCodeContainer = ref<HTMLDivElement | null>(null)

const editor = shallowRef<CodeMirror.Editor | null>(null)
const commitTimer = ref<ReturnType<typeof setTimeout> | null>(null)
const viewDestroyed = ref(false)
const tabId = ref<string | null>(null)
/** Pending "build CodeMirror" frame chain. See `mountCodeMirror`. */
let mountFrame = 0
/** CodeMirror builds one DOM node per rendered line. Unvirtualized it renders the
 *  whole document, which for a formula-dense page means thousands of line
 *  elements plus the markdown-math mode's per-token spans: the 59 KB / 1407-line
 *  math tutorial produced 2062 line nodes and 44521 nodes overall, and entering
 *  source mode measured an 890 ms task. Virtualizing it took that to 304 ms.
 *  The threshold is on characters because that is cheap to measure, but the cost
 *  tracks line count, hence the small value: any document big enough to be worth
 *  reading virtualizes, which only means CodeMirror keeps a window of lines
 *  around the viewport instead of all of them. */
const VIRTUALIZE_ABOVE_CHARS = 20000
const virtualized = ref((props.markdown?.length || 0) > VIRTUALIZE_ABOVE_CHARS)
let disposeSearch: (() => void) | undefined
const updateSourceToc = (markdown: string) => {
  if (sourceCode.value && currentTab.value?.id === tabId.value) editorStore.UPDATE_TOC(sourceHeadings(markdown))
}

const {
  theme,
  sourceCode,
  sourceCodeLineNumbers,
  texMathDollars,
  texMathGfm,
  texMathSingleBackslash,
  texMathDoubleBackslash
} = storeToRefs(preferencesStore)
const { currentFile: currentTab } = storeToRefs(editorStore)

const isValidMuyaIndexCursor = (cursor: unknown): cursor is MuyaIndexCursorLike => {
  const c = cursor as MuyaIndexCursorLike | null | undefined
  return !!(c && c.anchor && c.focus)
}

watch(
  () => props.textDirection,
  (value, oldValue) => {
    if (value !== oldValue && editor.value) {
      setTextDirection(editor.value, value)
    }
  }
)

watch(sourceCodeLineNumbers, (value) => {
  editor.value?.setOption('lineNumbers', value)
})

// A fresh instance reads these at mount; the watch is for a preference changed
// while the source view is already open (#5446).
const markdownMathMode = () => ({
  name: 'markdown-math',
  texMathDollars: texMathDollars.value,
  texMathGfm: texMathGfm.value,
  texMathSingleBackslash: texMathSingleBackslash.value,
  texMathDoubleBackslash: texMathDoubleBackslash.value
})

watch([texMathDollars, texMathGfm, texMathSingleBackslash, texMathDoubleBackslash], () => {
  editor.value?.setOption('mode', markdownMathMode())
})

const getMarkdownAndCursor = (cm: CodeMirror.Editor) => {
  let focus = cm.getCursor('head')
  let anchor = cm.getCursor('anchor')

  const markdown: string = cm.getValue()
  const convertToMuyaCursor = (cursor: CodeMirror.Position) => {
    const line = cm.getLine(cursor.line)
    const preLine = cm.getLine(cursor.line - 1)
    const nextLine = cm.getLine(cursor.line + 1)
    return adjustCursor(
      cursor,
      preLine,
      line,
      nextLine,
      (lineNumber) => {
        return cm.getLine(lineNumber)
      },
      cm.lineCount()
    )
  }

  anchor = convertToMuyaCursor(anchor) // Selection start as Muya cursor
  focus = convertToMuyaCursor(focus) // Selection end as Muya cursor

  // Normalize cursor that `anchor` is always before `focus` because
  // this is the expected behavior in Muya.
  if (anchor && focus && anchor.line > focus.line) {
    const tmpCursor = focus
    focus = anchor
    anchor = tmpCursor
  }
  return { cursor: { focus, anchor }, markdown }
}

/**
 * This is to write the OLD content of the editor before switching to another tab
 * @param id
 */
const prepareTabSwitch = () => {
  if (commitTimer.value) clearTimeout(commitTimer.value)
  if (tabId.value && editor.value) {
    const { cursor, markdown: newMarkdown } = getMarkdownAndCursor(editor.value)
    editorStore.LISTEN_FOR_CONTENT_CHANGE({
      id: tabId.value,
      markdown: newMarkdown,
      muyaIndexCursor: cursor
    })
    tabId.value = null
  }
}

interface FileChangePayloadLike {
  id: string
  markdown?: string
  muyaIndexCursor?: unknown
}

const handleFileChange = (payload: unknown) => {
  const { id, markdown: newMarkdown, muyaIndexCursor } = payload as FileChangePayloadLike
  if (!editor.value) return
  if (isPlainTextFile(currentTab.value?.filename || '') || isPdfFile(currentTab.value?.filename || '')) {
    prepareTabSwitch()
    return
  }

  // On same-tab reload (external file change), preserve scroll across
  // setValue. Snapshot every plausible scroll element (the outer
  // .source-code div, CodeMirror's own scroller, and the nearest scrollable
  // ancestor) and restore each, since which one is actually active depends
  // on CodeMirror's height:auto + outer overflow:auto interplay. Re-apply
  // on nextTick and the next animation frame to outlast layout side-effects
  // from sibling handlers: muya editor.vue also listens for file-changed.
  // A cross-tab switch must instead commit the outgoing tab's state; the
  // fresh markdown from disk would otherwise overwrite uncommitted edits.
  const isSameTabReload = tabId.value && tabId.value === id
  const scrollTargets: Array<{ el: HTMLElement; top: number }> = []
  if (isSameTabReload) {
    const seen = new Set<HTMLElement>()
    const consider = (el: HTMLElement | null | undefined) => {
      if (el && !seen.has(el)) {
        seen.add(el)
        scrollTargets.push({ el, top: el.scrollTop })
      }
    }
    consider(sourceCodeContainer.value)
    consider(editor.value.getScrollerElement?.() as HTMLElement | null | undefined)
    let node: HTMLElement | null = sourceCodeContainer.value?.parentElement ?? null
    while (node && node !== document.body) {
      const overflowY = window.getComputedStyle(node).overflowY
      if (
        (overflowY === 'auto' || overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight
      ) {
        consider(node)
        break
      }
      node = node.parentElement
    }
  } else {
    prepareTabSwitch()
    tabId.value = id
  }

  if (typeof newMarkdown === 'string') {
    virtualized.value = newMarkdown.length > VIRTUALIZE_ABOVE_CHARS
    editor.value.setOption('viewportMargin', virtualized.value ? 30 : Infinity)
    editor.value.setValue(newMarkdown)
    updateSourceToc(newMarkdown)
  }

  // t('editor.sourceCode.cursorNullComment')
  if (isValidMuyaIndexCursor(muyaIndexCursor)) {
    const { anchor, focus } = muyaIndexCursor

    editor.value.setSelection(anchor, focus, { scroll: true }) // Scroll the focus into view.
  } else if (scrollTargets.length) {
    const restoreScroll = () => {
      for (const { el, top } of scrollTargets) el.scrollTop = top
    }
    restoreScroll()
    nextTick(restoreScroll)
    requestAnimationFrame(restoreScroll)
  } else {
    setCursorAtFirstLine(editor.value)
  }
}

const handleSelectAll = () => {
  if (!sourceCode.value) {
    return
  }

  if (editor.value && editor.value.hasFocus()) {
    editor.value.execCommand('selectAll')
  } else {
    const activeElement = document.activeElement as HTMLElement | null
    const nodeName = activeElement?.nodeName
    if (nodeName === 'INPUT' || nodeName === 'TEXTAREA') {
      const selectable = activeElement as HTMLInputElement | HTMLTextAreaElement | null
      if (selectable && typeof selectable.select === 'function') {
        selectable.select()
      }
    }
  }
}

const handleUndo = () => {
  if (!sourceCode.value) {
    return
  }

  if (editor.value) {
    editor.value.execCommand('undo')
  }
}

const handleRedo = () => {
  if (!sourceCode.value) {
    return
  }

  if (editor.value) {
    editor.value.execCommand('redo')
  }
}

interface ImageActionPayload {
  id: string
  result: string
  alt: string
}

const handleImageAction = (payload: unknown) => {
  const cm = editor.value
  if (!cm) return

  const { id, result, alt } = payload as ImageActionPayload
  const value: string = cm.getValue()
  const focus = cm.getCursor('focus')
  const anchor = cm.getCursor('anchor')
  const lines: string[] = value.split('\n')
  const index = lines.findIndex((line: string) => line.indexOf(id) > 0)

  if (index > -1) {
    const oldLine = lines[index]
    lines[index] = oldLine.replace(new RegExp(`!\\[${id}\\]\\(.*\\)`), `![${alt}](${result})`)
    const newValue = lines.join('\n')
    cm.setValue(newValue)
    const match = /(!\[.*\]\(.*\))/.exec(oldLine)
    if (!match) {
      // t('editor.sourceCode.imageStructureDeletedComment')
      return
    }
    const range = {
      start: match.index,
      end: match.index + match[1].length
    }
    const delta = alt.length + result.length + 5 - match[1].length

    const adjustPointer = (pointer: CodeMirror.Position) => {
      if (!pointer) {
        return
      }
      if (pointer.line !== index) {
        return
      }
      if (pointer.ch <= range.start) {
        // do nothing.
      } else if (pointer.ch > range.start && pointer.ch < range.end) {
        pointer.ch = range.start + alt.length + result.length + 5
      } else {
        pointer.ch += delta
      }
    }

    adjustPointer(focus)
    adjustPointer(anchor)
    if (focus && anchor) {
      cm.setSelection(anchor, focus, { scroll: true })
    } else {
      setCursorAtFirstLine(cm)
    }
  }
}

// `cursorActivity` fires per drag step, so key the dedup on the ranges rather
// than on `getSelection()`, which copies the whole selection.
let lastSelectionKey = ''

const selectionKey = (cm: CodeMirror.Editor): string =>
  cm
    .listSelections()
    .map(({ anchor, head }) => `${anchor.line}:${anchor.ch}-${head.line}:${head.ch}`)
    .join(',')

const updateSelectionWordCount = (cm: CodeMirror.Editor) => {
  const key = selectionKey(cm)
  if (key === lastSelectionKey && editorStore.selectionWordCount != null) return
  lastSelectionKey = key

  const selectedText = cm.getSelection()
  const hasSelection = selectedText.trim().length > 0
  if (!hasSelection && editorStore.selectionWordCount == null) return

  editorStore.SET_SELECTION_WORD_COUNT(hasSelection ? getWordCount(selectedText) : null)
}

const saveContent = (cm: CodeMirror.Editor) => {
  const { cursor, markdown: newMarkdown } = getMarkdownAndCursor(cm)
  // Attention: the cursor may be `{focus: null, anchor: null}` when press `backspace`
  const wordCount = getWordCount(newMarkdown)
  // See "beforeDestroy" note
  if (!viewDestroyed.value) {
    if (tabId.value) {
      editorStore.LISTEN_FOR_CONTENT_CHANGE({
        id: tabId.value,
        markdown: newMarkdown,
        wordCount,
        muyaIndexCursor: cursor
      })
      updateSourceToc(newMarkdown)
    } else {
      // This may occur during tab switching but should not occur otherwise.
      console.warn('LISTEN_FOR_CONTENT_CHANGE: Cannot commit changes because not tab id was set!')
    }
  }
}

const listenChange = (cm: CodeMirror.Editor) => {
  cm.on('cursorActivity', (instance: CodeMirror.Editor) => {
    if (currentTab.value?.id === tabId.value) {
      currentTab.value.muyaIndexCursor = { anchor: instance.getCursor('anchor'), focus: instance.getCursor('head') }
    }
    updateSelectionWordCount(instance)
  })
  cm.on('changes', saveContent)
}
const captureCommentSelection = (payload: unknown) => {
  const cm = editor.value
  if (!cm || !sourceCode.value) return
  const start = cm.indexFromPos(cm.getCursor('from'))
  const end = cm.indexFromPos(cm.getCursor('to'))
  ;(payload as CommentSelectionRequest).receive({ source: cm.getValue(), start, end })
}
const locateComment = (payload: unknown) => {
  const cm = editor.value
  const location = payload as CommentLocation
  if (!cm || !sourceCode.value || !location.line || !location.endLine) return
  const start = { line: location.line - 1, ch: (location.column || 1) - 1 }
  const end = { line: location.endLine - 1, ch: (location.endColumn || 1) - 1 }
  cm.setSelection(start, end)
  cm.scrollIntoView({ from: start, to: end }, 60)
  cm.focus()
}
const flushSource = () => {
  if (editor.value && sourceCode.value && currentTab.value?.id === tabId.value) saveContent(editor.value)
}

// #3580: in Source Code mode the WYSIWYG container is hidden, so the
// `scroll-to-header` bus event (emitted when a TOC entry is clicked) must scroll
// CodeMirror instead. Resolve the TOC entry to its heading line in the source.
const handleScrollToHeader = (slug: unknown) => {
  if (!editor.value) return
  const index = editorStore.listToc.findIndex(item => item.slug === slug)
  if (index < 0) return
  const sourceLine = typeof slug === 'string' ? /^source-line-(\d+)$/.exec(slug) : null
  const line = sourceLine ? Number(sourceLine[1]) : findMarkdownHeadingLine(editor.value.getValue(), index)
  if (line < 0) return
  // Large sources scroll inside CodeMirror; short sources retain the outer page scroller.
  scrollSourceEditorToLine(editor.value, line, virtualized.value ? editor.value.getScrollerElement() : sourceCodeContainer.value)
}

onMounted(() => {
  if (!currentTab.value) return
  const { id } = currentTab.value
  // reset currentTab scrollTop position because the codeMirror scroll position is completely different from the muya scroll position
  // reset blocks as well because the blocks are only valid in muya
  // reset cursor because this is a direct "key-cursor", not a muyaIndexCursor, which is {focus: number, anchor: number}
  currentTab.value.scrollTop = 0
  currentTab.value.blocks = undefined
  currentTab.value.cursor = undefined

  const { markdown, muyaIndexCursor, textDirection } = props
  const codeMirrorConfig: Record<string, unknown> = {
    value: markdown,
    lineNumbers: sourceCodeLineNumbers.value,
    autofocus: true,
    lineWrapping: true,
    styleActiveLine: true,
    direction: textDirection,
    viewportMargin: virtualized.value ? 30 : Infinity,
    // Passed at construction rather than through a follow-up `setOption`. Setting
    // the mode after the fact re-highlights every visible line a second time:
    // measured 9-19 ms per source-mode entry on the 2062-line math tutorial,
    // which lands inside the same frame as the mount.
    mode: markdownMathMode()
  }

  if (railscastsThemes.includes(theme.value)) {
    codeMirrorConfig.theme = 'railscasts'
  } else if (oneDarkThemes.includes(theme.value)) {
    codeMirrorConfig.theme = 'one-dark'
  }

  bus.on('file-loaded', handleFileChange)
  bus.on('file-changed', handleFileChange)
  bus.on('selectAll', handleSelectAll)
  bus.on('undo', handleUndo)
  bus.on('redo', handleRedo)
  bus.on('image-action', handleImageAction)
  bus.on('scroll-to-header', handleScrollToHeader)
  bus.on('flush-active-editor', flushSource)
  bus.on('comments:capture-selection', captureCommentSelection)
  bus.on('comments:locate', locateComment)

  mountCodeMirror(id, codeMirrorConfig, muyaIndexCursor)
})

/**
 * Build CodeMirror one frame after entering source mode.
 *
 * The class swap to `.editor-wrapper.source` relayouts the whole muya subtree, and
 * the CodeMirror constructor builds every rendered line; together they measured a
 * 150 ms frame on the 33k-character math tutorial. A single `requestAnimationFrame`
 * does not separate them - frame callbacks run BEFORE style recalc and layout, so
 * the mount would still land in the frame that owes the relayout. Two frames do:
 * the first paints the hidden editor, the second builds the source pane.
 */
const mountCodeMirror = (
  id: string,
  codeMirrorConfig: Record<string, unknown>,
  muyaIndexCursor: unknown
) => {
  const container = sourceCodeContainer.value
  if (!container) return
  mountFrame = requestAnimationFrame(() => {
    mountFrame = requestAnimationFrame(() => {
      mountFrame = 0
      if (viewDestroyed.value) return
      buildCodeMirror(id, container, codeMirrorConfig, muyaIndexCursor)
    })
  })
}

const buildCodeMirror = (
  id: string,
  container: HTMLElement,
  codeMirrorConfig: Record<string, unknown>,
  muyaIndexCursor: unknown
) => {
  // CodeMirror's line tree relies on object identity and must not be proxied by Vue.
  const codeMirrorInstance = markRaw(codeMirror(container, codeMirrorConfig))

  codeMirrorInstance.on('contextmenu', async(cm: CodeMirror.Editor, event: Event) => {
    event.preventDefault()
    event.stopPropagation()
    if (!(event instanceof MouseEvent)) return
    const x = event.clientX
    const y = event.clientY
    const selectionText = cm.getSelection()
    const clipboardText = await window.electron.clipboard.readText()
    bus.emit('source-context-menu', {
      x,
      y,
      selectionText,
      canCut: !!selectionText,
      canCopy: !!selectionText,
      canPaste: !!clipboardText,
      nativeItems: []
    })
  })

  if (isValidMuyaIndexCursor(muyaIndexCursor)) {
    const { anchor, focus } = muyaIndexCursor
    codeMirrorInstance.setSelection(anchor, focus, { scroll: true })
  } else {
    setCursorAtFirstLine(codeMirrorInstance)
  }

  editor.value = codeMirrorInstance
  tabId.value = id
  updateSourceToc(codeMirrorInstance.getValue())
  disposeSearch = bindSourceSearch(codeMirrorInstance, editorStore, () => sourceCode.value && currentTab.value?.id === tabId.value)
  updateSelectionWordCount(codeMirrorInstance)

  listenChange(codeMirrorInstance)
}

onBeforeUnmount(() => {
  if (mountFrame) cancelAnimationFrame(mountFrame)
  mountFrame = 0
  disposeSearch?.()
  viewDestroyed.value = true
  if (commitTimer.value) clearTimeout(commitTimer.value)

  bus.off('file-loaded', handleFileChange)
  bus.off('file-changed', handleFileChange)
  bus.off('selectAll', handleSelectAll)
  bus.off('undo', handleUndo)
  bus.off('redo', handleRedo)
  bus.off('image-action', handleImageAction)
  editorStore.SET_SELECTION_WORD_COUNT(null)
  lastSelectionKey = ''
  bus.off('scroll-to-header', handleScrollToHeader)
  bus.off('flush-active-editor', flushSource)
  bus.off('comments:capture-selection', captureCommentSelection)
  bus.off('comments:locate', locateComment)

  if (editor.value && tabId.value === currentTab.value?.id && !isPlainTextFile(currentTab.value?.filename || '') && !isPdfFile(currentTab.value?.filename || '')) {
    const { cursor, markdown: newMarkdown } = getMarkdownAndCursor(editor.value)
    bus.emit('file-changed', {
      id: tabId.value,
      markdown: newMarkdown,
      muyaIndexCursor: cursor,
      renderCursor: true
    })
  }
  editor.value?.getWrapperElement().remove()
  editor.value = null
})
</script>

<style>
.source-code {
  position: relative;
  height: 100%;
  box-sizing: border-box;
  overflow: auto;
}
.source-code .CodeMirror {
  height: auto;
  margin: 50px auto;
  max-width: var(--editorAreaWidth);
  background: transparent;
}
.source-code.virtualized { overflow: hidden; }
.source-code.virtualized .CodeMirror { height: calc(100% - 40px); margin: 20px auto; }
.source-code .CodeMirror-gutters {
  border-right: none;
  background-color: transparent;
}
.source-code .CodeMirror-activeline-background,
.source-code .CodeMirror-activeline-gutter {
  background: var(--floatHoverColor);
}
/* Fade the delimiters against the formula. Dimming the inherited colour rather
   than naming one is what carries across every theme; 0.65 is the lowest value
   still clearing 3:1 in all of them, with one-dark at 3.67 setting the floor. */
.source-code .CodeMirror .cm-formatting-math {
  opacity: 0.65;
}
.source-code > .search-bar { z-index: 5; }
.source-code .source-search-match { background: var(--selection-color, rgb(45 170 219 / 30%)); }
</style>
