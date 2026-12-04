export const normalizeSource = (source) => source.replace(/\r\n?/g, '\n')

export function positionAt (source, offset) {
  const before = source.slice(0, offset).split('\n')
  return { line: before.length, column: before.at(-1).length + 1 }
}

export function offsetAt (source, line, column = 1) {
  const lines = source.split('\n')
  if (
    !Number.isInteger(line) ||
    line < 1 ||
    line > lines.length ||
    !Number.isInteger(column) ||
    column < 1 ||
    column > lines[line - 1].length + 1
  ) {
    throw new Error('Invalid line or column')
  }
  return lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0) + column - 1
}

export function createAnchor (input, start, end) {
  const source = normalizeSource(input)
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start ||
    end > source.length
  ) {
    throw new Error('Select a non-empty source range')
  }
  return {
    start,
    end,
    quote: source.slice(start, end),
    prefix: source.slice(Math.max(0, start - 80), start),
    suffix: source.slice(end, end + 80),
    ...positionAt(source, start)
  }
}

export function locateAnchor (input, anchor) {
  const source = normalizeSource(input)
  const candidates = []
  let offset = source.indexOf(anchor.quote)
  while (offset >= 0 && candidates.length < 10000) {
    const end = offset + anchor.quote.length
    const before = source.slice(Math.max(0, offset - anchor.prefix.length), offset)
    const after = source.slice(end, end + anchor.suffix.length)
    const score =
      (anchor.prefix && before === anchor.prefix ? 1 : 0) +
      (anchor.suffix && after === anchor.suffix ? 1 : 0)
    candidates.push({ start: offset, end, score })
    offset = source.indexOf(anchor.quote, offset + 1)
  }
  if (!candidates.length) {
    return { status: 'orphaned' }
  }
  const sorted = candidates.sort((a, b) => b.score - a.score)
  if (offset >= 0 || (sorted.length > 1 && sorted[0].score === sorted[1].score)) {
    return { status: 'ambiguous' }
  }
  const { start, end } = sorted[0]
  const { line, column } = positionAt(source, start)
  const last = positionAt(source, end)
  const lines = source.split('\n')
  let heading = ''
  let fence = ''
  for (const text of lines.slice(0, line)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(text)
    if (marker) {
      if (!fence) {
        fence = marker[1][0]
      } else if (marker[1][0] === fence) {
        fence = ''
      }
      continue
    }
    if (!fence && /^ {0,3}#{1,6}\s/.test(text)) {
      heading = text.replace(/^\s*#+\s*/, '')
    }
  }
  return {
    status: start === anchor.start ? 'exact' : 'relocated',
    start,
    end,
    line,
    column,
    endLine: last.line,
    endColumn: last.column,
    heading,
    context: lines
      .slice(Math.max(0, line - 4), Math.min(lines.length, last.line + 3))
      .map((text, index) => `${Math.max(1, line - 3) + index}: ${text}`)
      .join('\n')
  }
}

export function commentContext (source, thread) {
  return { ...thread, location: locateAnchor(source, thread.anchor) }
}

export function exportComments (source, threads) {
  return (
    threads
      .map((thread) => {
        const location = locateAnchor(source, thread.anchor)
        const where = location.line ? `L${location.line}:${location.column}` : location.status
        const quote = thread.anchor.quote
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n')
        const replies = thread.replies
          .map(
            (reply) =>
              `### ${reply.role === 'agent' ? 'Agent' : '用户'} · ${reply.author}\n\n${reply.body}`
          )
          .join('\n\n')
        return `## 批注 ${thread.id} · ${thread.status} · ${where}\n\n${quote}\n\n${thread.body}${replies ? '\n\n' + replies : ''}`
      })
      .join('\n\n') + '\n'
  )
}
