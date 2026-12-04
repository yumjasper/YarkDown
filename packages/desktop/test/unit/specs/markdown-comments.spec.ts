import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, writeFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import {
  createAnchor,
  locateAnchor,
  normalizeSource,
  offsetAt,
  exportComments
} from '../../../../../skills/yarktext-md-comments/scripts/comments-core.mjs'
import {
  commentPath,
  readComments,
  mutateComments,
  anchorForFile
} from '../../../../../skills/yarktext-md-comments/scripts/comments-store.mjs'

const execute = promisify(execFile)
const cli = path.resolve(
  process.cwd(),
  '../../skills/yarktext-md-comments/scripts/yarktext-comments.mjs'
)
const source = '# 概念\n\nAlpha beta gamma\n\n第二段。\n'
let directory: string
let file: string
beforeEach(async() => {
  directory = await mkdtemp(path.join(tmpdir(), 'yark-comments-'))
  file = path.join(directory, 'note.md')
  await writeFile(file, source)
})
afterEach(async() => {
  await rm(directory, { recursive: true, force: true })
})
const add = async(body = 'beta 是什么意思？') => {
  const start = source.indexOf('beta')
  return mutateComments(file, {
    action: 'add',
    body,
    anchor: createAnchor(source, start, start + 4),
    tags: ['概念']
  })
}

describe('Markdown comment anchors', () => {
  it('provides 1-based lines, UTF-16 columns, heading and numbered context', () => {
    const start = source.indexOf('beta')
    const location = locateAnchor(source, createAnchor(source, start, start + 4))
    expect(location).toMatchObject({
      status: 'exact',
      start,
      line: 3,
      column: 7,
      endLine: 3,
      endColumn: 11,
      heading: '概念'
    })
    expect(location.context).toContain('3: Alpha beta gamma')
  })
  it('relocates a quote when lines are inserted above it', () => {
    const anchor = createAnchor(source, source.indexOf('beta'), source.indexOf('beta') + 4)
    expect(locateAnchor('新段落\n\n' + source, anchor)).toMatchObject({
      status: 'relocated',
      line: 5,
      column: 7
    })
  })
  it('reports removed text rather than jumping to stale offsets', () => {
    const anchor = createAnchor(source, source.indexOf('beta'), source.indexOf('beta') + 4)
    expect(locateAnchor(source.replace('beta', 'other'), anchor)).toEqual({ status: 'orphaned' })
  })
  it('uses context to distinguish repeated quotes and rejects true ambiguity', () => {
    const doc = 'first quote\nsecond quote\n'
    const start = doc.lastIndexOf('quote')
    const anchor = createAnchor(doc, start, start + 5)
    expect(locateAnchor(doc, anchor)).toMatchObject({ line: 2, column: 8 })
    expect(locateAnchor('quote\nquote', { ...anchor, prefix: '', suffix: '' })).toEqual({
      status: 'ambiguous'
    })
  })
  it('supports multiline, CRLF and Unicode without byte-based positions', () => {
    const doc = normalizeSource('汉字😀\r\nnext\r\n')
    expect(offsetAt(doc, 1, 5)).toBe(4)
    const anchor = createAnchor(doc, 2, 7)
    expect(anchor.quote).toBe('😀\nne')
    expect(locateAnchor(doc, anchor)).toMatchObject({
      line: 1,
      column: 3,
      endLine: 2,
      endColumn: 3
    })
    expect(() => offsetAt(doc, 0)).toThrow()
    expect(() => offsetAt(doc, 1, 20)).toThrow()
    expect(() => createAnchor(doc, 4, 4)).toThrow()
  })
  it('does not mistake headings inside fenced code for a document chapter', () => {
    const doc = '# Real\n```\n# Fake\n```\nquote'
    expect(locateAnchor(doc, createAnchor(doc, doc.indexOf('quote'), doc.length)).heading).toBe(
      'Real'
    )
  })
})

describe('Markdown comment storage', () => {
  it('leaves Markdown untouched and persists user/Agent replies in order', async() => {
    const first = await add()
    const id = first.threads[0].id
    await mutateComments(file, {
      action: 'reply',
      id,
      body: '这是一个概念。',
      role: 'agent',
      author: '测试 Agent'
    })
    const final = await mutateComments(file, {
      action: 'reply',
      id,
      body: '能举例吗？',
      role: 'user'
    })
    expect(final.revision).toBe(3)
    expect(final.threads[0].replies.map((reply) => reply.role)).toEqual(['agent', 'user'])
    expect(await readFile(file, 'utf8')).toBe(source)
    expect(await readComments(file)).toEqual(final)
  })
  it('rejects stale revisions without losing either draft or saved answers', async() => {
    const first = await add()
    const id = first.threads[0].id
    await mutateComments(file, { action: 'reply', id, body: 'Agent answer' }, first.revision)
    await expect(
      mutateComments(file, { action: 'edit', id, body: 'Stale question' }, first.revision)
    ).rejects.toThrow('changed externally')
    const data = await readComments(file)
    expect(data.threads[0].body).toBe('beta 是什么意思？')
    expect(data.threads[0].replies).toHaveLength(1)
  })
  it('deduplicates reply retries and rejects a request ID used for different content', async() => {
    const first = await add()
    const op = {
      action: 'reply' as const,
      id: first.threads[0].id,
      body: 'answer',
      requestId: 'retry-1'
    }
    const next = await mutateComments(file, op, 1)
    expect(await mutateComments(file, op, 1)).toEqual(next)
    await expect(mutateComments(file, { ...op, body: 'different' })).rejects.toThrow(
      'different reply'
    )
  })
  it('serializes simultaneous writers so all replies survive', async() => {
    const first = await add()
    const id = first.threads[0].id
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        mutateComments(file, { action: 'reply', id, body: `answer ${index}` })
      )
    )
    const final = await readComments(file)
    expect(final.threads[0].replies).toHaveLength(8)
    expect(final.revision).toBe(9)
    await expect(stat((await commentPath(file)) + '.lock')).rejects.toThrow()
  })
  it('edits, resolves, reopens and deletes only the requested thread', async() => {
    const first = await add()
    const second = await add('第二个问题')
    const id = first.threads[0].id
    await mutateComments(file, { action: 'edit', id, body: '新的问题' })
    expect((await mutateComments(file, { action: 'resolve', id })).threads[0].status).toBe(
      'resolved'
    )
    expect((await mutateComments(file, { action: 'reopen', id })).threads[0].status).toBe('open')
    const next = await mutateComments(file, { action: 'delete', id })
    expect(next.threads).toHaveLength(1)
    expect(next.threads[0].id).toBe(second.threads[1].id)
  })
  it('rejects stale or invalid anchors and invalid schema without overwriting data', async() => {
    await expect(
      mutateComments(file, {
        action: 'add',
        body: 'question',
        anchor: createAnchor('different', 0, 4)
      })
    ).rejects.toThrow('selection differs')
    const sidecar = await commentPath(file)
    const invalid = '{"schemaVersion":99,"revision":0,"threads":[]}'
    await writeFile(sidecar, invalid)
    await expect(add()).rejects.toThrow('unsupported')
    expect(await readFile(sidecar, 'utf8')).toBe(invalid)
    await expect(stat(sidecar + '.lock')).rejects.toThrow()
  })
  it('fails safely on malformed content and unknown operations', async() => {
    const first = await add()
    await expect(
      mutateComments(file, { action: 'reply', id: first.threads[0].id, body: '' })
    ).rejects.toThrow('Invalid reply')
    await expect(
      mutateComments(file, { action: 'reply', id: 'absent', body: 'answer' })
    ).rejects.toThrow('not found')
    expect((await readComments(file)).revision).toBe(1)
  })
  it('maps canonical editor selections back onto original Markdown formatting', async() => {
    const original = 'Intro\n\n* Alpha beta gamma\r\n'
    const rendered = 'Intro\n\n- Alpha beta gamma\n'
    await writeFile(file, original)
    const start = rendered.indexOf('beta')
    const anchor = await anchorForFile(file, createAnchor(rendered, start, start + 4))
    const data = await mutateComments(file, { action: 'add', anchor, body: 'question' })
    expect(data.threads[0].anchor.prefix).toContain('* Alpha ')
    expect(await readFile(file, 'utf8')).toBe(original)
  })
  it('reanchors explicitly and exports a standalone Markdown conversation', async() => {
    const first = await add()
    const id = first.threads[0].id
    const start = source.indexOf('第二段')
    const next = await mutateComments(file, {
      action: 'reanchor',
      id,
      anchor: createAnchor(source, start, start + 3)
    })
    const output = exportComments(source, next.threads)
    expect(output).toContain('> 第二段')
    expect(output).toContain('L5:1')
    expect(output).toContain('beta 是什么意思？')
  })
})

describe('Standalone Agent CLI', () => {
  const run = (...args: string[]) => execute(process.execPath, [cli, ...args, '--file', file])
  it('executes add/context/reply/filter/export without Electron', async() => {
    const added = JSON.parse((await run('add', '--quote', 'beta', '--body', 'Explain beta')).stdout)
    const id = added.threads[0].id
    const bodyFile = path.join(directory, 'answer.md')
    await writeFile(bodyFile, '## Answer\n\nUnicode 回答\n')
    await run(
      'reply',
      '--id',
      id,
      '--body-file',
      bodyFile,
      '--author',
      'Agent',
      '--request-id',
      'cli-test'
    )
    const context = JSON.parse((await run('context', '--id', id)).stdout)
    expect(context.threads[0].location).toMatchObject({ line: 3, column: 7 })
    expect(context.threads[0].replies[0].body).toContain('Unicode 回答')
    expect(JSON.parse((await run('list', '--unanswered')).stdout).threads).toHaveLength(0)
    expect((await run('export')).stdout).toContain('## Answer')
    await run('reply', '--id', id, '--body', 'Follow up?', '--role', 'user')
    expect(JSON.parse((await run('list', '--unanswered')).stdout).threads).toHaveLength(1)
    await expect(run('delete', '--id', id)).rejects.toThrow('requires --confirm')
    await run('delete', '--id', id, '--confirm')
    expect((await readComments(file)).threads).toHaveLength(0)
  })
  it('rejects ambiguous quotes and accepts explicit line/column anchors', async() => {
    await writeFile(file, 'same\nsame\n')
    await expect(run('add', '--quote', 'same', '--body', 'question')).rejects.toThrow('ambiguous')
    const added = JSON.parse(
      (
        await run(
          'add',
          '--line',
          '2',
          '--column',
          '1',
          '--end-line',
          '2',
          '--end-column',
          '5',
          '--body',
          'question'
        )
      ).stdout
    )
    expect(added.threads[0].location.line).toBe(2)
  })
  it('surfaces pending questions, anchor health and counts', async() => {
    const first = JSON.parse(
      (await run('add', '--quote', 'Alpha', '--body', 'First question')).stdout
    )
    const second = JSON.parse(
      (await run('add', '--quote', 'gamma', '--body', 'Second question')).stdout
    )
    await run('reply', '--id', first.threads[0].id, '--body', 'Answer', '--request-id', 'pending-1')

    const pending = JSON.parse((await run('pending', '--brief')).stdout)
    expect(pending.threads.map((thread: { id: string }) => thread.id)).toEqual([
      second.threads[1].id
    ])
    expect(pending.threads[0]).toMatchObject({ anchorStatus: 'exact', unanswered: true, line: 3 })

    const stats = JSON.parse((await run('stats')).stdout)
    expect(stats).toMatchObject({
      total: 2,
      open: 2,
      resolved: 0,
      unanswered: 1,
      orphaned: 0,
      ambiguous: 0
    })

    const healthy = await run('check')
    expect(JSON.parse(healthy.stdout)).toMatchObject({ ok: true, problems: [] })

    const context = JSON.parse(
      (await run('context', '--id', first.threads[0].id, '--id', second.threads[1].id)).stdout
    )
    expect(context.threads.map((thread: { body: string }) => thread.body)).toEqual([
      'First question',
      'Second question'
    ])
    await expect(run('context', '--id', 'missing')).rejects.toThrow('Comments not found')
  })
  it('reports a deleted quote as an orphaned anchor', async() => {
    const added = JSON.parse((await run('add', '--quote', 'gamma', '--body', 'Question')).stdout)
    await writeFile(file, source.replace('Alpha beta gamma', 'Alpha beta delta'))
    const checked = await run('check')
    const report = JSON.parse(checked.stdout)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual([
      expect.objectContaining({ id: added.threads[0].id, kind: 'orphaned' })
    ])
  })
})
