<template>
  <div
    ref="rootRef"
    class="md-comment-overlay"
  >
    <template
      v-for="thread in placed"
      :key="thread.id"
    >
      <div
        v-for="box in thread.boxes"
        :key="`${thread.id}-${box.key}`"
        class="md-comment-highlight"
        :class="{ active: isActive(thread.id) }"
        :style="{
          top: `${box.top}px`,
          left: `${box.left}px`,
          width: `${box.width}px`,
          height: `${box.height}px`
        }"
      />
      <button
        type="button"
        class="md-comment-badge"
        :class="{ active: isActive(thread.id), pinned: pinnedId === thread.id }"
        :data-status="thread.awaiting ? 'awaiting' : 'answered'"
        :style="{ top: `${thread.badge.top}px`, left: `${thread.badge.left}px` }"
        :aria-label="label(`批注 ${thread.index}：${thread.body}`, `Comment ${thread.index}: ${thread.body}`)"
        :aria-expanded="isOpen(thread.id)"
        @click.stop="pin(thread.id)"
        @mouseenter="hover(thread.id)"
        @mouseleave="unhover(thread.id)"
      >
        {{ thread.index }}
      </button>
      <div
        v-if="isOpen(thread.id)"
        class="md-comment-bubble"
        :style="{
          top: `${thread.bubble.top}px`,
          left: `${thread.bubble.left}px`,
          maxHeight: `${thread.bubble.maxHeight}px`
        }"
        @mouseenter="hover(thread.id)"
        @mouseleave="unhover(thread.id)"
      >
        <div class="md-comment-bubble-head">
          <span class="md-comment-bubble-index">#{{ thread.index }}</span>
          <span class="md-comment-bubble-meta">{{ thread.author }}</span>
          <button
            type="button"
            class="md-comment-bubble-close"
            :aria-label="label('关闭', 'Close')"
            @click.stop="closeBubble"
          >
            ×
          </button>
        </div>
        <blockquote>{{ thread.quote }}</blockquote>
        <p class="md-comment-bubble-body">
          {{ thread.body }}
        </p>
        <div
          v-if="thread.answer"
          class="md-comment-bubble-answer"
        >
          <span class="md-comment-bubble-label">Agent</span>
          <p>{{ thread.answer }}</p>
        </div>
        <textarea
          v-model="drafts[thread.id]"
          rows="2"
          maxlength="100000"
          :placeholder="label('继续追问 Agent…', 'Ask the Agent a follow-up…')"
          :aria-label="label('继续追问', 'Follow-up question')"
          @keydown.ctrl.enter.prevent="sendReply(thread.id)"
          @keydown.meta.enter.prevent="sendReply(thread.id)"
        />
        <div class="md-comment-bubble-actions">
          <button
            type="button"
            class="primary"
            :disabled="store.busy || !drafts[thread.id]?.trim()"
            @click.stop="sendReply(thread.id)"
          >
            {{ label('追问', 'Ask') }}
          </button>
          <button
            type="button"
            @click.stop="locateInDocument(thread.id)"
          >
            {{ label('定位原文', 'Locate') }}
          </button>
          <button
            type="button"
            @click.stop="openPanel(thread.id)"
          >
            {{ label('在侧栏查看', 'Open in panel') }}
          </button>
          <button
            type="button"
            :disabled="store.busy"
            @click.stop="toggleStatus(thread.id)"
          >
            {{ label('解决', 'Resolve') }}
          </button>
        </div>
      </div>
    </template>
    <button
      v-if="store.annotationMode && selectionEntry"
      type="button"
      class="md-comment-add"
      :style="{ top: `${selectionEntry.top}px`, left: `${selectionEntry.left}px` }"
      :title="label(`为选中文字添加批注 (${shortcutLabel})`, `Comment on selection (${shortcutLabel})`)"
      @mousedown.prevent
      @click="commentOnSelection"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
      ><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" /><path d="M12 8v6M9 11h6" /></svg>
      {{ label('批注', 'Comment') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import bus from '@/bus'
import { useMarkdownCommentsStore } from '@/store/markdownComments'

interface IBox {
  key: string
  top: number
  left: number
  width: number
  height: number
}

interface IPlacedThread {
  id: string
  index: number
  author: string
  quote: string
  body: string
  answer: string
  awaiting: boolean
  boxes: IBox[]
  badge: { top: number; left: number }
  bubble: { top: number; left: number; maxHeight: number }
}

const store = useMarkdownCommentsStore()
const { activeThreadId, hoveredThreadId } = storeToRefs(store)
const { locale } = useI18n()
const label = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)
const shortcutLabel = window.electron.process.platform === 'linux' ? 'Ctrl+Alt+Shift+M' : 'Ctrl+Alt+M'

const rootRef = ref<HTMLElement | null>(null)
const hoveredId = ref('')
const pinnedId = ref('')
const placed = ref<IPlacedThread[]>([])
const selectionEntry = ref<{ top: number; left: number } | null>(null)
const drafts = reactive<Record<string, string>>({})

const BADGE_SIZE = 20
const BADGE_STEP = BADGE_SIZE + 4
const GAP = 6
const BUBBLE_WIDTH = 296
const BUBBLE_HEIGHT = 216

// `getMarkdown()` serializes the whole document, so the block span table is
// rebuilt only when the document or the sidecar changes; scrolling and resizing
// reuse the stored Ranges and merely re-read their client rects.
let spanVersion = -1
let spanTable: {
  id: string
  author: string
  quote: string
  body: string
  answer: string
  awaiting: boolean
  start: number
  ranges: Range[]
}[] = []

function rebuildSpans() {
  const muya = store.editor
  if (!muya) {
spanTable = []

    return
  }

  const entries = store.data.threads
    .filter(thread => thread.status === 'open')
    .map(thread => ({ thread, context: store.contextOf(thread) }))
    .filter(item => typeof item.context.location.start === 'number' && typeof item.context.location.end === 'number')
    .sort((a, b) => (a.context.location.start ?? 0) - (b.context.location.start ?? 0))

  const offsets = entries.map(item => ({
    start: item.context.location.start!,
    end: item.context.location.end!
  }))
  const resolved = muya.getRenderedRanges(offsets)

  spanTable = entries.map((item, index) => ({
    id: item.thread.id,
    author: item.thread.author,
    quote: item.thread.anchor.quote,
    body: item.thread.body,
    answer: item.thread.replies.filter(reply => reply.role === 'agent').at(-1)?.body ?? '',
    awaiting: item.thread.replies.at(-1)?.role !== 'agent',
    start: item.context.location.start ?? 0,
    ranges: resolved[index] ?? []
  }))
}

/**
 * Badges for adjacent comments would otherwise land on the same spot. Push each
 * one below the badges already placed, keeping the reading order intact.
 */
function deconflict(badges: { top: number; left: number }[]) {
  const taken: { top: number; left: number }[] = []
  for (const badge of badges) {
    let top = badge.top
    for (let guard = 0; guard < 20; guard++) {
      const clash = taken.find(item => Math.abs(item.top - top) < BADGE_STEP - 2 && Math.abs(item.left - badge.left) < BADGE_SIZE + 8)
      if (!clash) break
      top = clash.top + BADGE_STEP
    }
    badge.top = top
    taken.push({ top, left: badge.left })
  }
}

function measure() {
  const root = rootRef.value
  if (!root || !store.editor) {
    placed.value = []

    return
  }

  if (spanVersion !== store.layoutVersion) {
    rebuildSpans()
    spanVersion = store.layoutVersion
  }

  const rootRect = root.getBoundingClientRect()
  const drafts_ = spanTable.map(entry => {
    const boxes: IBox[] = []
    for (const range of entry.ranges) {
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width <= 0 || rect.height <= 0) continue

        const top = rect.top - rootRect.top
        if (top + rect.height <= 0 || top >= rootRect.height) continue

        boxes.push({
          key: `${boxes.length}-${Math.round(top)}`,
          top,
          left: rect.left - rootRect.left,
          width: rect.width,
          height: rect.height
        })
      }
    }

    return { entry, boxes }
}).filter(item => item.boxes.length > 0)

  const badges = drafts_.map(({ boxes }) => {
    const first = boxes[0]!
    const left = first.left - BADGE_SIZE - GAP >= 0
      ? first.left - BADGE_SIZE - GAP
      : Math.min(first.left + first.width + GAP, Math.max(rootRect.width - BADGE_SIZE - GAP, 0))

    return { top: first.top + first.height / 2 - BADGE_SIZE / 2, left }
  })
  deconflict(badges)

placed.value = drafts_.map(({ entry, boxes }, index) => {
    const badge = badges[index]!
    const belowTop = badge.top + BADGE_SIZE + GAP
    const spaceBelow = rootRect.height - belowTop - GAP
    const spaceAbove = badge.top - GAP * 2
    const preferBelow = spaceBelow >= BUBBLE_HEIGHT || spaceBelow >= spaceAbove
    const maxHeight = Math.max(120, Math.min(BUBBLE_HEIGHT + 52, preferBelow ? spaceBelow : spaceAbove))

    return {
      id: entry.id,
      index: index + 1,
      author: entry.author,
      quote: entry.quote,
      body: entry.body,
      answer: entry.answer,
      awaiting: entry.awaiting,
      boxes,
      badge,
      bubble: {
        top: preferBelow ? belowTop : Math.max(badge.top - maxHeight - GAP, 8),
        left: Math.min(Math.max(badge.left, 8), Math.max(rootRect.width - BUBBLE_WIDTH - GAP, 8)),
        maxHeight
      }
    }
  })
}

let frame = 0
function schedule() {
  if (frame) return
  frame = window.requestAnimationFrame(() => {
    frame = 0
    measure()
  })
}

function readSelectionRange(): Range | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null

  const range = selection.getRangeAt(0)
  if (!range.toString().trim()) return null

  return range
}

function updateSelectionEntry() {
  if (!store.annotationMode) {
    selectionEntry.value = null
    return
  }
  const root = rootRef.value
  const editorNode = store.editor?.domNode
  const range = readSelectionRange()
  if (!root || !editorNode || !range) {
    selectionEntry.value = null

    return
  }

  // Selections made in the side panel or in other chrome must not offer a
  // comment entry; only real document selections qualify.
  const anchorNode = range.commonAncestorContainer
  if (anchorNode !== editorNode && !editorNode.contains(anchorNode)) {
    selectionEntry.value = null

    return
  }

  const rect = range.getBoundingClientRect()
  if (!rect.width && !rect.height) {
    selectionEntry.value = null

    return
  }

  const rootRect = root.getBoundingClientRect()
  selectionEntry.value = {
    top: Math.min(Math.max(rect.top - rootRect.top + rect.height / 2 - 13, 4), Math.max(rootRect.height - 30, 4)),
    left: Math.min(rect.right - rootRect.left + GAP, Math.max(rootRect.width - 96, 4))
  }
}

function isActive(id: string) {
  return activeThreadId.value === id || hoveredId.value === id || pinnedId.value === id || hoveredThreadId.value === id
}

function isOpen(id: string) {
  return hoveredId.value === id || pinnedId.value === id
}

function hover(id: string) {
  if (unhoverTimer) {
    window.clearTimeout(unhoverTimer)
    unhoverTimer = 0
  }
  hoveredId.value = id
}

// The badge and its bubble are separated by a small gap; clearing on the raw
// mouseleave would unmount the bubble before the pointer can cross it.
let unhoverTimer = 0
function unhover(id: string) {
  if (hoveredId.value !== id) return
  if (unhoverTimer) window.clearTimeout(unhoverTimer)
  unhoverTimer = window.setTimeout(() => {
    hoveredId.value = ''
    unhoverTimer = 0
  }, 160)
}

function pin(id: string) {
  pinnedId.value = pinnedId.value === id ? '' : id
  store.revealThread(id)
}

function closeBubble() {
  pinnedId.value = ''
  hoveredId.value = ''
}

function openPanel(id: string) {
  closeBubble()
  store.revealThread(id)
  store.visible = true
}

function locateInDocument(id: string) {
  const thread = store.data.threads.find(item => item.id === id)
  if (!thread) return
  const { location } = store.contextOf(thread)
  if (location.line) bus.emit('comments:locate', location)
  closeBubble()
}

async function sendReply(id: string) {
  const body = drafts[id]?.trim()
  if (!body) return
  if (await store.reply(id, body)) drafts[id] = ''
}

async function toggleStatus(id: string) {
  const thread = store.data.threads.find(item => item.id === id)
  if (thread) await store.setStatus(thread)
}

async function commentOnSelection() {
  const captured = store.captureSelection()
  if (!captured || captured.end <= captured.start) return

  selectionEntry.value = null
  // The panel and this overlay share one store, so seeding the selection here is
  // enough. The panel is an async component, though, so its compose box can mount
  // a few frames after `visible` flips; retry briefly instead of a single tick.
  store.selection = { source: captured.source, start: captured.start, end: captured.end }
  store.visible = true
  for (let attempt = 0; attempt < 20; attempt++) {
    await nextTick()
    const compose = document.querySelector<HTMLTextAreaElement>('.md-comments .comment-compose textarea')
    if (compose) {
      compose.focus()

      return
    }
    await new Promise(resolve => window.setTimeout(resolve, 30))
  }
}

function onDocumentPointerDown(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (!target) return
  if (target.closest('.md-comment-overlay') || target.closest('.md-comments')) return

  pinnedId.value = ''
  // Returning focus to the document should also dim the last highlighted thread;
  // otherwise a thread added a moment ago stays at full strength forever.
  if (activeThreadId.value) activeThreadId.value = ''
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (!pinnedId.value && !hoveredId.value) return

  closeBubble()
}

let scroller: HTMLElement | null = null
const onScroll = () => schedule()
const onSelectionChange = () => updateSelectionEntry()

watch(() => store.annotationMode, updateSelectionEntry)

watch(() => store.layoutVersion, () => {
  schedule()
  updateSelectionEntry()
})

watch(() => store.data.revision, () => {
  // The rendered ranges depend on the sidecar as well as on the document, so a
  // revision bump must invalidate the span cache even when the Markdown text did
  // not change (reply, resolve, reanchor).
  spanVersion = -1
  schedule()
})

watch(() => store.editor, (muya) => {
  scroller?.removeEventListener('scroll', onScroll)
  scroller = muya?.domNode ?? null
  scroller?.addEventListener('scroll', onScroll, { passive: true })
  pinnedId.value = ''
  schedule()
})

onMounted(() => {
  scroller = store.editor?.domNode ?? null
  scroller?.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('selectionchange', onSelectionChange)
  document.addEventListener('mousedown', onDocumentPointerDown)
  document.addEventListener('keydown', onKeyDown)
  window.addEventListener('resize', schedule)
  schedule()
})

onBeforeUnmount(() => {
  if (frame) window.cancelAnimationFrame(frame)
  scroller?.removeEventListener('scroll', onScroll)
  scroller = null
  document.removeEventListener('selectionchange', onSelectionChange)
  document.removeEventListener('mousedown', onDocumentPointerDown)
  document.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('resize', schedule)
})
</script>

<style scoped>
.md-comment-overlay { position: absolute; inset: 0; pointer-events: none; z-index: 30; overflow: hidden; }

.md-comment-highlight {
  position: absolute;
  pointer-events: none;
  border-radius: 3px;
  background: color-mix(in srgb, var(--themeColor) 16%, transparent);
  box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--themeColor) 40%, transparent);
  transition: background-color .12s ease, box-shadow .12s ease;
}
.md-comment-highlight.active {
  background: color-mix(in srgb, var(--themeColor) 32%, transparent);
  box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--themeColor) 75%, transparent);
}

.md-comment-badge {
  position: absolute;
  pointer-events: auto;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 10px 10px 10px 2px;
  background: color-mix(in srgb, var(--themeColor) 72%, transparent);
  color: var(--editorBgColor);
  font-size: 11px;
  font-weight: 600;
  line-height: 20px;
  text-align: center;
  cursor: pointer;
  box-shadow: 0 1px 4px rgba(0, 0, 0, .2);
  transition: background-color .12s ease, transform .12s ease, box-shadow .12s ease;
}
.md-comment-badge:hover { transform: scale(1.08); }
.md-comment-badge.active { background: var(--themeColor); }
.md-comment-badge[data-status="awaiting"] { box-shadow: 0 0 0 2px color-mix(in srgb, var(--themeColor) 30%, transparent), 0 1px 4px rgba(0, 0, 0, .2); }
.md-comment-badge.pinned { box-shadow: 0 0 0 2px color-mix(in srgb, var(--themeColor) 35%, transparent), 0 1px 4px rgba(0, 0, 0, .2); }
.md-comment-badge:focus-visible { outline: 2px solid var(--themeColor); outline-offset: 2px; }

.md-comment-bubble {
  position: absolute;
  pointer-events: auto;
  width: 296px;
  max-height: 268px;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 9px 11px 10px;
  border-radius: 8px;
  border: 1px solid var(--editorColor10);
  background: var(--editorBgColor);
  box-shadow: 0 8px 26px rgba(0, 0, 0, .16);
  font-size: 12px;
  line-height: 1.6;
  color: var(--editorColor);
  animation: md-comment-pop .12s ease-out;
}
@keyframes md-comment-pop {
  from { opacity: 0; transform: translateY(-3px); }
  to { opacity: 1; transform: none; }
}

.md-comment-bubble-head { position: sticky; top: -9px; z-index: 1; display: flex; align-items: center; gap: 6px; margin: -9px -11px 6px; padding: 9px 11px 5px; background: var(--editorBgColor); }
.md-comment-bubble-index { flex: none; padding: 0 5px; border-radius: 8px; background: color-mix(in srgb, var(--themeColor) 14%, transparent); color: var(--themeColor); font-size: 10px; font-weight: 600; line-height: 15px; }
.md-comment-bubble-meta { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--editorColor40); font-size: 10px; }
.md-comment-bubble-close { flex: none; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--editorColor40); font-size: 14px; line-height: 1; cursor: pointer; }
.md-comment-bubble-close:hover { background: var(--editorColor04); color: var(--editorColor); }

.md-comment-bubble blockquote { margin: 0 0 6px; padding: 0 0 0 8px; border-left: 2px solid color-mix(in srgb, var(--themeColor) 55%, transparent); color: var(--editorColor50); max-height: 60px; overflow: auto; }
.md-comment-bubble-body { margin: 0 0 7px; white-space: pre-wrap; overflow-wrap: anywhere; }
.md-comment-bubble-answer { margin: 0 0 8px; padding: 5px 8px; border-radius: 5px; background: var(--editorColor04); }
.md-comment-bubble-answer .md-comment-bubble-label { display: block; margin-bottom: 2px; color: var(--themeColor); font-size: 10px; font-weight: 600; letter-spacing: .3px; }
.md-comment-bubble-answer p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }

.md-comment-bubble textarea { width: 100%; box-sizing: border-box; padding: 6px 7px; font: inherit; color: inherit; border: 1px solid var(--editorColor10); border-radius: 5px; background: transparent; resize: vertical; min-height: 40px; }
.md-comment-bubble textarea:focus-visible { outline: 2px solid var(--themeColor); outline-offset: 1px; }

.md-comment-bubble-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.md-comment-bubble-actions button { padding: 3px 9px; border: 1px solid var(--editorColor10); border-radius: 5px; background: transparent; color: var(--editorColor); font-size: 11px; cursor: pointer; }
.md-comment-bubble-actions button:hover:not(:disabled) { background: var(--editorColor04); }
.md-comment-bubble-actions button.primary { border-color: transparent; background: var(--themeColor); color: var(--editorBgColor); font-weight: 600; }
.md-comment-bubble-actions button.primary:hover:not(:disabled) { background: var(--themeColor90); }
.md-comment-bubble-actions button:disabled { opacity: .45; cursor: default; }

.md-comment-add {
  position: absolute;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 13px;
  background: var(--themeColor);
  color: var(--editorBgColor);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, .2);
  animation: md-comment-pop .1s ease-out;
}
.md-comment-add svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.md-comment-add:hover { background: var(--themeColor90); }
.md-comment-add:focus-visible { outline: 2px solid var(--themeColor); outline-offset: 2px; }
</style>
