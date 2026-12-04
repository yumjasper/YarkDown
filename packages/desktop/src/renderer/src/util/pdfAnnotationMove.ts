import type { PdfAnnotation } from '@shared/pdf'

// Deltas are in unrotated PDF points; paths and text quads must move with the bounding box.
export const movePdfAnnotation = (item: PdfAnnotation, dx: number, dy: number): PdfAnnotation => {
  const translate = (points: number[]) =>
    points.map((value, index) => value + (index % 2 === 0 ? dx : dy))
  return {
    ...item,
    rect: translate(item.rect) as PdfAnnotation['rect'],
    ...(item.quadPoints ? { quadPoints: translate(item.quadPoints) } : {}),
    ...(item.inkList ? { inkList: item.inkList.map(translate) } : {})
  }
}

export const resizePdfAnnotation = (
  item: PdfAnnotation,
  rect: PdfAnnotation['rect']
): PdfAnnotation => {
  const [x, y, right, top] = item.rect
  const sx = (rect[2] - rect[0]) / Math.max(0.01, right - x)
  const sy = (rect[3] - rect[1]) / Math.max(0.01, top - y)
  const transform = (points: number[]) =>
    points.map((value, index) =>
      index % 2 === 0 ? rect[0] + (value - x) * sx : rect[1] + (value - y) * sy
    )
  return {
    ...item,
    rect: [...rect],
    ...(item.quadPoints ? { quadPoints: transform(item.quadPoints) } : {}),
    ...(item.inkList ? { inkList: item.inkList.map(transform) } : {})
  }
}

export const annotationResizeRect = (
  rect: PdfAnnotation['rect'],
  dx: number,
  dy: number,
  handle: string,
  bounds: number[]
): PdfAnnotation['rect'] => {
  const next: PdfAnnotation['rect'] = [...rect]
  if (handle.includes('w')) next[0] = Math.max(bounds[0], Math.min(rect[2] - 4, rect[0] + dx))
  if (handle.includes('e')) next[2] = Math.min(bounds[2], Math.max(rect[0] + 4, rect[2] + dx))
  if (handle.includes('s')) next[1] = Math.max(bounds[1], Math.min(rect[3] - 4, rect[1] + dy))
  if (handle.includes('n')) next[3] = Math.min(bounds[3], Math.max(rect[1] + 4, rect[3] + dy))
  return next
}

export const pdfAnnotationViewportRect = (
  rect: PdfAnnotation['rect'],
  transform: number[]
): [number, number, number, number] => {
  const [a, b, c, d, e, f] = transform
  const points = [
    [rect[0], rect[1]],
    [rect[2], rect[1]],
    [rect[2], rect[3]],
    [rect[0], rect[3]]
  ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f])
  return [
    Math.min(...points.map((point) => point[0])),
    Math.min(...points.map((point) => point[1])),
    Math.max(...points.map((point) => point[0])),
    Math.max(...points.map((point) => point[1]))
  ]
}
