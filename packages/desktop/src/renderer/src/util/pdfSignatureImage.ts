import { maxPdfSignatureImageEdge, type PdfAnnotation } from '@shared/pdf'
import type { PdfSignaturePoint, PdfSignatureViewport } from './pdfSignature'

export interface PdfSignatureImage {
  bitmap: HTMLCanvasElement
}

export const readPdfSignatureImage = async(file: File): Promise<PdfSignatureImage> => {
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('Invalid image size')
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => byte === bytes[index])
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (!png && !jpeg) throw new Error('Expected a PNG or JPEG image')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, maxPdfSignatureImageEdge / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare signature image')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return { bitmap: canvas }
  } finally {
    bitmap.close()
  }
}

type StampPlacement = Required<Pick<PdfAnnotation, 'rect' | 'appearance'>>

export const placePdfSignatureImage = (
  { bitmap }: PdfSignatureImage,
  viewport: PdfSignatureViewport,
  center: PdfSignaturePoint,
  rotation: number
): StampPlacement | undefined => {
  const scale = Math.min(Math.min(150, viewport.width) / bitmap.width,
    Math.min(80, viewport.height) / bitmap.height)
  if (!Number.isFinite(scale) || scale <= 0) return
  const width = bitmap.width * scale
  const height = bitmap.height * scale
  const left = Math.max(0, Math.min(viewport.width - width, center[0] - width / 2))
  const top = Math.max(0, Math.min(viewport.height - height, center[1] - height / 2))
  const [x0, y0] = viewport.convertToPdfPoint(left, top)
  const [x1, y1] = viewport.convertToPdfPoint(left + width, top + height)
  const [minX, minY, maxX, maxY] = viewport.viewBox
  let appearance = bitmap
  if (rotation % 360 !== 0) {
    // Store the raster upright in unrotated PDF space so the draft and saved stamp share the same orientation.
    appearance = document.createElement('canvas')
    const swap = rotation % 180 !== 0
    appearance.width = swap ? bitmap.height : bitmap.width
    appearance.height = swap ? bitmap.width : bitmap.height
    const context = appearance.getContext('2d')
    if (!context) return
    context.translate(appearance.width / 2, appearance.height / 2)
    context.rotate(-rotation * Math.PI / 180)
    context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  }
  return {
    rect: [
      Math.max(minX, Math.min(x0, x1)), Math.max(minY, Math.min(y0, y1)),
      Math.min(maxX, Math.max(x0, x1)), Math.min(maxY, Math.max(y0, y1))
    ],
    appearance: appearance.toDataURL('image/png')
  }
}
