#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile } from 'node:fs/promises'
import {
  createAnchor,
  offsetAt,
  normalizeSource,
  commentContext,
  exportComments,
  locateAnchor
} from './comments-core.mjs'
import { readComments, mutateComments, commentPath } from './comments-store.mjs'

const HELP = `YarkText Markdown comments (Node.js >=20.19)
Usage: node yarktext-comments.mjs <command> --file <absolute.md> [options]
Commands:
  pending    Open threads whose last reply is not from an Agent (default Agent entry point)
  list       List threads; add --brief for one short line per thread
  context    Full context for --id (repeatable) or for --unanswered threads
  check      Report orphaned/ambiguous anchors; ok=false when problems exist
  stats      Count threads by status, unanswered, orphaned and ambiguous
  add        Create a question anchored by --quote or a --line/--column range
  reply      Append an Agent or user reply (idempotent with --request-id)
  edit       Replace the question text of a thread
  resolve    Mark a thread resolved
  reopen     Reopen a resolved thread
  reanchor   Move a thread to a new --quote or range
  delete     Delete a thread and its replies (requires --confirm)
  export     Write a Markdown conversation digest to stdout
Options:
  --id <thread-id>             Repeatable; filters list/context/export
  --body <text>                Question or reply (Markdown supported)
  --body-file <utf8-file>      Read a multiline body; use - for stdin
  --line <n> --column <n> --end-line <n> --end-column <n>
                               Half-open 1-based range for add/reanchor
  --quote <exact-text>         Alternative unique quote anchor
  --author <name> --role <agent|user> --tags <comma-separated>
  --status <open|resolved> --search <text> --unanswered --brief
  --revision <number>          Optimistic write guard from list/context
  --request-id <unique-key>    Idempotent reply retry key
  --confirm                    Required for delete
All commands emit JSON except export (Markdown). Errors emit JSON on stderr, exit 1.
Positions use normalized LF and UTF-16 columns, not byte offsets.
No network calls; only the adjacent .yark-comments.json is modified.
`

const COMMANDS = [
  'pending',
  'list',
  'context',
  'check',
  'stats',
  'add',
  'reply',
  'edit',
  'resolve',
  'reopen',
  'reanchor',
  'delete',
  'export'
]
const READ_ONLY = new Set(['pending', 'list', 'context', 'check', 'stats', 'export'])
const ID_OPTIONAL = new Set(['list', 'context', 'export'])

const STRING_OPTIONS = [
  'file',
  'body',
  'body-file',
  'line',
  'column',
  'end-line',
  'end-column',
  'quote',
  'author',
  'role',
  'tags',
  'status',
  'search',
  'revision',
  'request-id'
]
const BOOLEAN_OPTIONS = ['help', 'confirm', 'unanswered', 'brief']

const isUnanswered = (thread) => thread.replies.at(-1)?.role !== 'agent'

const fail = (message, code = 1) => {
  process.stderr.write(JSON.stringify({ error: message }) + '\n')
  process.exit(code)
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(STRING_OPTIONS.map((key) => [key, { type: 'string' }])),
      ...Object.fromEntries(BOOLEAN_OPTIONS.map((key) => [key, { type: 'boolean' }])),
      id: { type: 'string', multiple: true }
    }
  })

  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP)
    process.exit(0)
  }

  const command = positionals[0]
  if (positionals.length !== 1 || !COMMANDS.includes(command)) {
    fail('Unknown command; use --help')
  }
  if (!values.file) {
    fail('--file is required')
  }
  if (values.status !== undefined && !['open', 'resolved'].includes(values.status)) {
    fail('Invalid --status')
  }

  const ids = values.id ?? []
  if (!READ_ONLY.has(command) && command !== 'add' && ids.length !== 1) {
    fail('Pass exactly one --id')
  }
  if (READ_ONLY.has(command) && ids.length > 0 && !ID_OPTIONAL.has(command)) {
    fail(`--id is not supported for ${command}`)
  }

  const sidecar = await commentPath(values.file)
  const source = normalizeSource(await readFile(values.file, 'utf8'))
  let data = await readComments(values.file)

  const revision = values.revision === undefined ? undefined : Number(values.revision)
  if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 0)) {
    fail('Invalid --revision')
  }

  let body = values.body
  if (values['body-file']) {
    if (body !== undefined) {
      fail('Use either --body or --body-file')
    }
    if (values['body-file'] === '-') {
      const chunks = []
      for await (const chunk of process.stdin) chunks.push(chunk)
      body = Buffer.concat(chunks).toString('utf8')
    } else {
      body = await readFile(values['body-file'], 'utf8')
    }
  }
  if (['add', 'reply', 'edit'].includes(command) && !body?.trim()) {
    fail('--body or --body-file is required')
  }

  if (['add', 'reanchor'].includes(command)) {
    let start, end
    if (values.quote !== undefined) {
      if (!values.quote) {
        fail('--quote cannot be empty')
      }
      const quote = normalizeSource(values.quote)
      start = source.indexOf(quote)
      if (start < 0 || source.indexOf(quote, start + 1) >= 0) {
        fail('Quote is missing or ambiguous; provide an explicit line/column range')
      }
      end = start + quote.length
    } else {
      start = offsetAt(source, Number(values.line), Number(values.column || 1))
      end = offsetAt(source, Number(values['end-line']), Number(values['end-column']))
    }
    data = await mutateComments(
      values.file,
      {
        action: command,
        id: ids[0],
        body,
        anchor: createAnchor(source, start, end),
        author: values.author,
        tags: values.tags
          ?.split(',')
          .map((tag) => tag.trim())
          .filter(Boolean)
      },
      revision
    )
  } else if (!READ_ONLY.has(command)) {
    if (command === 'delete' && !values.confirm) {
      fail('delete requires --confirm')
    }
    data = await mutateComments(
      values.file,
      {
        action: command,
        id: ids[0],
        body,
        author: values.author,
        role: values.role,
        requestId: values['request-id']
      },
      revision
    )
  }

  const wantsOpen = values.status ?? (command === 'pending' ? 'open' : undefined)
  const wantsUnanswered = values.unanswered || command === 'pending'
  const search = values.search?.toLowerCase()
  const selected = data.threads.filter(
    (thread) =>
      (ids.length === 0 || ids.includes(thread.id)) &&
      (wantsOpen === undefined || thread.status === wantsOpen) &&
      (!wantsUnanswered || isUnanswered(thread)) &&
      (!search || JSON.stringify(thread).toLowerCase().includes(search))
  )

  if (command === 'context' && ids.length > 0) {
    const missing = ids.filter((id) => !data.threads.some((thread) => thread.id === id))
    if (missing.length) fail(`Comments not found: ${missing.join(', ')}`)
  }

  if (command === 'export') {
    process.stdout.write(exportComments(source, selected))
    process.exit(0)
  }

  const threads = selected.map((thread) => commentContext(source, thread))
  const base = { schemaVersion: 1, revision: data.revision, file: values.file, sidecar }

  if (command === 'check') {
    const problems = []
    const relocated = []
    for (const thread of threads) {
      const { status, line, column } = thread.location
      if (status === 'orphaned') {
        problems.push({
          id: thread.id,
          kind: 'orphaned',
          detail: 'Quoted text was deleted; ask the user to reanchor before answering'
        })
      } else if (status === 'ambiguous') {
        problems.push({
          id: thread.id,
          kind: 'ambiguous',
          detail: 'Quoted text matches several places; reanchor with a unique quote or range'
        })
      } else if (status === 'relocated') {
        relocated.push({ id: thread.id, line, column })
      }
    }
    process.stdout.write(
      JSON.stringify(
        { ...base, ok: problems.length === 0, checked: threads.length, problems, relocated },
        null,
        2
      ) + '\n'
    )
  } else if (command === 'stats') {
    const count = (predicate) => data.threads.filter(predicate).length
    process.stdout.write(
      JSON.stringify(
        {
          ...base,
          total: data.threads.length,
          open: count((thread) => thread.status === 'open'),
          resolved: count((thread) => thread.status === 'resolved'),
          unanswered: count(isUnanswered),
          orphaned: count((thread) => locateAnchor(source, thread.anchor).status === 'orphaned'),
          ambiguous: count((thread) => locateAnchor(source, thread.anchor).status === 'ambiguous')
        },
        null,
        2
      ) + '\n'
    )
  } else if (values.brief && command !== 'context') {
    process.stdout.write(
      JSON.stringify(
        {
          ...base,
          threads: threads.map((thread) => ({
            id: thread.id,
            status: thread.status,
            line: thread.location.line ?? null,
            column: thread.location.column ?? null,
            anchorStatus: thread.location.status,
            unanswered: isUnanswered(thread),
            question: thread.body.split('\n')[0].slice(0, 120)
          }))
        },
        null,
        2
      ) + '\n'
    )
  } else {
    process.stdout.write(JSON.stringify({ ...base, threads }, null, 2) + '\n')
  }
} catch (error) {
  fail(error.message)
}
