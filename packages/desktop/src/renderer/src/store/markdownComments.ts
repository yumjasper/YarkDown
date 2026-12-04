import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { Muya } from '@muyajs/core'
import bus from '@/bus'
import {
  commentContext,
  createAnchor,
  normalizeSource,
  type CommentAnchor,
  type CommentDocument,
  type CommentMutation,
  type CommentSelection,
  type CommentSelectionRequest,
  type CommentThread,
  type CommentWithContext
} from '@shared/markdownComments'

const POLL_INTERVAL_MS = 2000

interface ICommentsFile {
  id: string
  pathname: string
  markdown: string
  isSaved: boolean
}

/**
 * The comment sidecar is read by three surfaces (side panel, in-document
 * overlay, selection entry). They must agree on one document snapshot and one
 * revision: a reply typed in the overlay bubble would otherwise be rejected by
 * the side panel's stale revision. Hence a single owner for the sidecar state.
 */
export const useMarkdownCommentsStore = defineStore('markdownComments', () => {
  const data = ref<CommentDocument>({ schemaVersion: 1, revision: 0, threads: [] })
  const pathname = ref('')
  const fileId = ref('')
  const markdown = ref('')
  const isSaved = ref(false)
  const loaded = ref(false)
  const busy = ref(false)
  const feedback = ref('')
  const selection = ref<CommentSelection | null>(null)
  const visible = ref(false)
  const annotationMode = ref(false)
  const activeThreadId = ref('')
  // Only a jump started from the document should reset the side panel's filter
  // and scroll the card into view; clicking a card there must keep the filter.
  const revealSeq = ref(0)
  const revealThread = (id: string) => {
    activeThreadId.value = id
    revealSeq.value++
  }
  // Panel -> overlay hover mirror: pointing at a thread in the list lights up its
  // text in the document, which is what makes the two surfaces feel like one.
  const hoveredThreadId = ref('')
  // Bumped whenever the rendered geometry can change (edit, scroll, tab
  // switch). The overlay repaints on this instead of polling layout.
  const layoutVersion = ref(0)
  const editor = shallowRef<Muya | null>(null)

  let reading = false
  let timer: ReturnType<typeof setInterval> | undefined

  const attachEditor = (next: Muya | null) => {
    editor.value = next
    layoutVersion.value++
  }

  const notifyLayout = () => {
    layoutVersion.value++
  }

  const setFile = (next: ICommentsFile) => {
    const switched = next.pathname !== pathname.value
    fileId.value = next.id
    pathname.value = next.pathname
    markdown.value = next.markdown
    isSaved.value = next.isSaved
    if (switched) {
      loaded.value = false
      activeThreadId.value = ''
      hoveredThreadId.value = ''
      selection.value = null
      feedback.value = ''
      data.value = { schemaVersion: 1, revision: 0, threads: [] }
      layoutVersion.value++
    }
  }

  const refresh = async() => {
    const target = pathname.value
    if (!target || busy.value || reading) return
    reading = true
    try {
      const next = (await window.electron.ipcRenderer.invoke(
        'mt::comments::read',
        target
      )) as CommentDocument
      if (pathname.value !== target || busy.value) return
      if (!loaded.value || next.revision !== data.value.revision) {
        data.value = next
        loaded.value = true
        layoutVersion.value++
      }
    } catch (error) {
      feedback.value = String(error)
    } finally {
      reading = false
    }
  }

  const mutate = async(operation: CommentMutation): Promise<boolean> => {
    if (busy.value || !pathname.value || !loaded.value) return false
    busy.value = true
    try {
      if (operation.action === 'add' || operation.action === 'reanchor') {
        if (!isSaved.value) {
          throw new Error('Save the Markdown before adding or reanchoring a comment')
        }
        // The main process re-locates the quote against the on-disk file, so its
        // answer is authoritative when the in-memory buffer has drifted.
        const anchor = (await window.electron.ipcRenderer.invoke(
          'mt::comments::anchor',
          pathname.value,
          operation.anchor as CommentAnchor
        )) as CommentAnchor

        return await commit({ ...operation, anchor })
      }
      return await commit(operation)
    } finally {
      busy.value = false
    }
  }

  const commit = async(operation: CommentMutation): Promise<boolean> => {
    try {
      const updated = (await window.electron.ipcRenderer.invoke(
        'mt::comments::mutate',
        pathname.value,
        operation,
        data.value.revision
      )) as CommentDocument
      data.value = updated
      return true
    } catch (error) {
      feedback.value = String(error)
      return false
    }
  }

  const captureSelection = (): CommentSelection | null => {
    let value: CommentSelection | null = null
    bus.emit('comments:capture-selection', {
      receive: (next: CommentSelection) => {
        value = next
      }
    } satisfies CommentSelectionRequest)
    return value
  }

  const openComposer = () => {
    const value = captureSelection()
    if (!value || value.end <= value.start) return false
    selection.value = {
      source: normalizeSource(value.source),
      start: value.start,
      end: value.end
    }
    visible.value = true
    return true
  }

  const addComment = async(body: string, tags: string[]) => {
    const current = selection.value
    if (!current) return false
    const anchor = createAnchor(current.source, current.start, current.end)
    if (!await mutate({ action: 'add', body, anchor, tags })) return false
    selection.value = null
    return true
  }

  const reply = (id: string, body: string, role: 'user' | 'agent' = 'user') =>
    mutate({ action: 'reply', id, body, role })

  const edit = (id: string, body: string) => mutate({ action: 'edit', id, body })

  const setStatus = (thread: CommentThread) =>
    mutate({ action: thread.status === 'open' ? 'resolve' : 'reopen', id: thread.id })

  const remove = (id: string) => mutate({ action: 'delete', id })

  const contextOf = (thread: CommentThread): CommentWithContext =>
    commentContext(markdown.value, thread)

  const startPolling = () => {
    if (timer) return
    timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      void refresh()
    }, POLL_INTERVAL_MS)
  }

  const stopPolling = () => {
    if (timer) clearInterval(timer)
    timer = undefined
  }

  return {
    data,
    pathname,
    fileId,
    markdown,
    isSaved,
    loaded,
    busy,
    feedback,
    selection,
    visible,
    annotationMode,
    activeThreadId,
    hoveredThreadId,
    revealSeq,
    revealThread,
    layoutVersion,
    editor,
    attachEditor,
    notifyLayout,
    setFile,
    refresh,
    mutate,
    captureSelection,
    openComposer,
    addComment,
    reply,
    edit,
    setStatus,
    remove,
    contextOf,
    startPolling,
    stopPolling
  }
})
