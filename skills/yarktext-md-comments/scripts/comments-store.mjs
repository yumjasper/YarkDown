import { open, readFile, rename, unlink, realpath } from 'node:fs/promises'
import { extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { createAnchor, locateAnchor } from './comments-core.mjs'

const MAX_BYTES = 16 * 1024 * 1024
const LOCK_ATTEMPTS = 50
const LOCK_RETRY_MS = 100

const validText = (value) => typeof value === 'string' && value.length <= 100000 && !!value.trim()

const validAnchor = (anchor) =>
  anchor &&
  Number.isInteger(anchor.start) &&
  Number.isInteger(anchor.end) &&
  anchor.start >= 0 &&
  anchor.end > anchor.start &&
  validText(anchor.quote) &&
  anchor.end - anchor.start === anchor.quote.length &&
  typeof anchor.prefix === 'string' &&
  anchor.prefix.length <= 80 &&
  typeof anchor.suffix === 'string' &&
  anchor.suffix.length <= 80 &&
  Number.isInteger(anchor.line) &&
  anchor.line > 0 &&
  Number.isInteger(anchor.column) &&
  anchor.column > 0

const validReply = (reply) =>
  reply &&
  validText(reply.id) &&
  validText(reply.body) &&
  validText(reply.author) &&
  ['agent', 'user'].includes(reply.role) &&
  validText(reply.createdAt) &&
  (reply.requestId === undefined || validText(reply.requestId))

const validThread = (thread) =>
  thread &&
  validText(thread.id) &&
  validText(thread.body) &&
  validText(thread.author) &&
  validAnchor(thread.anchor) &&
  ['open', 'resolved'].includes(thread.status) &&
  Array.isArray(thread.tags) &&
  thread.tags.every(validText) &&
  validText(thread.createdAt) &&
  validText(thread.updatedAt) &&
  Array.isArray(thread.replies) &&
  thread.replies.every(validReply)

export async function commentPath (pathname) {
  if (typeof pathname !== 'string' || !pathname) {
    throw new Error('Save the Markdown file before adding comments')
  }
  const file = await realpath(pathname)
  if (!/^\.(md|markdown|mdown|mkdn|mkd|mdwn|mdtxt|mdtext|mdx|mmd)$/i.test(extname(file))) {
    throw new Error('A Markdown file is required')
  }
  return file + '.yark-comments.json'
}

export async function anchorForFile (pathname, anchor) {
  await commentPath(pathname)
  if (!validAnchor(anchor)) {
    throw new Error('Invalid source anchor')
  }
  const source = (await readFile(pathname, 'utf8')).replace(/\r\n?/g, '\n')
  const location = locateAnchor(source, anchor)
  if (location.start === undefined || location.end === undefined) {
    throw new Error('The source is missing or ambiguous. Save and select the text again.')
  }
  return createAnchor(source, location.start, location.end)
}

export async function readComments (pathname) {
  const file = await commentPath(pathname)
  let raw
  try {
    raw = await readFile(file)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { schemaVersion: 1, revision: 0, threads: [] }
    }
    throw error
  }
  if (raw.length > MAX_BYTES) {
    throw new Error('Comment file exceeds 16 MiB')
  }
  const data = JSON.parse(raw.toString('utf8'))
  if (
    data.schemaVersion !== 1 ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 0 ||
    !Array.isArray(data.threads) ||
    !data.threads.every(validThread) ||
    new Set(data.threads.map((thread) => thread.id)).size !== data.threads.length
  ) {
    throw new Error('Invalid or unsupported comment file; it has not been overwritten')
  }
  return data
}

const acquireLock = async (lockFile) => {
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt++) {
    try {
      return await open(lockFile, 'wx')
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error
      }
      await delay(LOCK_RETRY_MS)
    }
  }
  throw new Error(
    'Comments are locked by another writer. Retry later; after a crash remove the .lock file only when no writer is active.'
  )
}

const assertAnchorMatchesSource = async (pathname, anchor) => {
  if (!validAnchor(anchor)) {
    throw new Error('Invalid source anchor')
  }
  const source = (await readFile(pathname, 'utf8')).replace(/\r\n?/g, '\n')
  const verified = createAnchor(source, anchor.start, anchor.end)
  if (JSON.stringify(verified) !== JSON.stringify(anchor)) {
    throw new Error('The selection differs from the saved Markdown. Save the document and select again.')
  }
}

const assertValidText = (operation) => {
  if (!validText(operation.body)) {
    throw new Error('Invalid comment text')
  }
  if (operation.author !== undefined && !validText(operation.author)) {
    throw new Error('Invalid comment author')
  }
  if (
    operation.tags !== undefined &&
    (!Array.isArray(operation.tags) || !operation.tags.every(validText))
  ) {
    throw new Error('Invalid comment tags')
  }
}

const applyReply = (thread, operation, now) => {
  if (
    !validText(operation.body) ||
    (operation.author !== undefined && !validText(operation.author)) ||
    (operation.role !== undefined && !['agent', 'user'].includes(operation.role)) ||
    (operation.requestId !== undefined && !validText(operation.requestId))
  ) {
    throw new Error('Invalid reply')
  }
  const role = operation.role || 'agent'
  thread.replies.push({
    id: randomUUID(),
    body: operation.body,
    author: operation.author || (role === 'user' ? '用户' : 'Agent'),
    role,
    createdAt: now,
    ...(operation.requestId ? { requestId: operation.requestId } : {})
  })
}

const findReplay = (thread, operation) => {
  const replayed = thread?.replies.find((reply) => reply.requestId === operation.requestId)
  if (!replayed) {
    return undefined
  }
  const role = operation.role || 'agent'
  const author = operation.author || (role === 'user' ? '用户' : 'Agent')
  if (replayed.body !== operation.body || replayed.role !== role || replayed.author !== author) {
    throw new Error('requestId was already used for a different reply')
  }
  return replayed
}

// A retried reply must return the stored result even when the caller still holds
// the revision it read before the first attempt, so replay is resolved ahead of
// the revision guard. A mismatched body still fails through findReplay.
const replayOf = (data, operation) => {
  if (operation?.action !== 'reply' || !operation.requestId) {
    return undefined
  }
  const thread = data.threads.find((item) => item.id === operation.id)
  return findReplay(thread, operation) ? data : undefined
}

const applyMutation = async (pathname, data, operation, now) => {
  if (!operation || typeof operation !== 'object') {
    throw new Error('Invalid comment operation')
  }
  const thread = data.threads.find((item) => item.id === operation.id)

  if (operation.action === 'add' || operation.action === 'reanchor') {
    await assertAnchorMatchesSource(pathname, operation.anchor)
  }

  if (operation.action === 'add') {
    assertValidText(operation)
    data.threads.push({
      id: randomUUID(),
      anchor: operation.anchor,
      body: operation.body,
      author: operation.author || '用户',
      tags: operation.tags || [],
      status: 'open',
      createdAt: now,
      updatedAt: now,
      replies: []
    })
    return true
  }

  if (!thread) {
    throw new Error('Comment not found')
  }

  if (operation.action === 'reply') {
    applyReply(thread, operation, now)
  } else if (operation.action === 'edit') {
    if (!validText(operation.body)) {
      throw new Error('Invalid comment text')
    }
    thread.body = operation.body
  } else if (operation.action === 'resolve' || operation.action === 'reopen') {
    thread.status = operation.action === 'resolve' ? 'resolved' : 'open'
  } else if (operation.action === 'reanchor') {
    thread.anchor = operation.anchor
  } else if (operation.action === 'delete') {
    data.threads = data.threads.filter((item) => item.id !== thread.id)
  } else {
    throw new Error('Unknown comment operation')
  }
  thread.updatedAt = now
  return true
}

export async function mutateComments (pathname, operation, expectedRevision) {
  const file = await commentPath(pathname)
  const lockFile = file + '.lock'
  const lock = await acquireLock(lockFile)
  let temporary
  try {
    const data = await readComments(pathname)
    const replayed = replayOf(data, operation)
    if (replayed) {
      return replayed
    }
    if (expectedRevision !== undefined && expectedRevision !== data.revision) {
      throw new Error('Comments changed externally. Refresh and retry; your draft is preserved.')
    }
    const changed = await applyMutation(pathname, data, operation, new Date().toISOString())
    if (!changed) {
      return data
    }
    data.revision++
    const serialized = JSON.stringify(data, null, 2) + '\n'
    if (Buffer.byteLength(serialized) > MAX_BYTES) {
      throw new Error('Comment file exceeds 16 MiB')
    }
    temporary = file + '.' + randomUUID() + '.tmp'
    const handle = await open(temporary, 'wx')
    try {
      await handle.writeFile(serialized, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temporary, file)
    temporary = undefined
    return data
  } finally {
    if (temporary) {
      await unlink(temporary).catch(() => {})
    }
    await lock.close()
    await unlink(lockFile)
  }
}
