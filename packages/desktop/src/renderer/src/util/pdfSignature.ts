import type { PDFPageProxy } from 'pdfjs-dist'
import type { PdfAnnotation } from '@shared/pdf'
import type { PdfSignatureImage } from './pdfSignatureImage'

export type PdfSignaturePoint = [x: number, y: number]
export type PdfSignatureStroke = PdfSignaturePoint[]
export type PdfSignature =
  | { kind: 'ink'; strokes: PdfSignatureStroke[] }
  | { kind: 'image'; image: PdfSignatureImage }
export const pdfSignatureWidth = 1.6

type SignatureGeometry = Required<Pick<PdfAnnotation, 'rect' | 'inkList'>>
export type PdfSignatureViewport = Pick<ReturnType<PDFPageProxy['getViewport']>,
  'width' | 'height' | 'convertToPdfPoint' | 'viewBox'>

export const placePdfSignature = (
  strokes: PdfSignatureStroke[],
  viewport: PdfSignatureViewport,
  center: PdfSignaturePoint
): SignatureGeometry | undefined => {
  const lines = strokes.filter((stroke) => stroke.length > 0)
  if (!lines.length) return
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const stroke of lines) {
    for (const [x, y] of stroke) {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }
  const [pageX0, pageY0, pageX1, pageY1] = viewport.viewBox
  // The viewport may be rotated or have a non-unit PDF user unit.
  const [originX, originY] = viewport.convertToPdfPoint(0, 0)
  const [unitX, unitY] = viewport.convertToPdfPoint(1, 0)
  const padding = pdfSignatureWidth / Math.hypot(unitX - originX, unitY - originY)
  const availableWidth = Math.min(150, viewport.width - 2 * padding)
  const availableHeight = Math.min(56, viewport.height - 2 * padding)
  if (availableWidth <= 0 || availableHeight <= 0) return
  const width = maxX - minX, height = maxY - minY
  const scale = width || height ? Math.min(availableWidth / width, availableHeight / height) : 1
  if (!Number.isFinite(scale) || scale <= 0) return
  const w = width * scale, h = height * scale
  const left = Math.max(padding, Math.min(viewport.width - padding - w, center[0] - w / 2))
  const top = Math.max(padding, Math.min(viewport.height - padding - h, center[1] - h / 2))
  const inkList = lines.map((line) => {
    const points = line.flatMap(([x, y]) =>
      viewport.convertToPdfPoint(left + (x - minX) * scale, top + (y - minY) * scale)
    )
    if (points.length > 2) return points
    // A short round-capped segment keeps the tap visible in readers that discard zero-length paths.
    const [x, y] = points
    const halfLength = pdfSignatureWidth / 100
    return [x - halfLength, y, x + halfLength, y]
  })
  const [x0, y0] = viewport.convertToPdfPoint(left, top)
  const [x1, y1] = viewport.convertToPdfPoint(left + w, top + h)
  return {
    inkList,
    rect: [
      Math.max(pageX0, Math.min(x0, x1) - pdfSignatureWidth),
      Math.max(pageY0, Math.min(y0, y1) - pdfSignatureWidth),
      Math.min(pageX1, Math.max(x0, x1) + pdfSignatureWidth),
      Math.min(pageY1, Math.max(y0, y1) + pdfSignatureWidth)
    ]
  }
}
