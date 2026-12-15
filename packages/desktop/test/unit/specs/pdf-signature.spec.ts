import { describe, expect, it } from 'vitest'
import { placePdfSignature, type PdfSignatureStroke } from '@/util/pdfSignature'

const strokes: PdfSignatureStroke[] = [
  [[20, 80], [80, 40], [120, 90]],
  [[128, 100], [170, 100]]
]

const viewport = {
  width: 400,
  height: 600,
  viewBox: [10, 20, 410, 620],
  convertToPdfPoint: (x: number, y: number) => [10 + x, 620 - y]
}

describe('placePdfSignature', () => {
  it('groups strokes within the crop box when placed near the page edge', () => {
    const signature = placePdfSignature(strokes, viewport, [1, 1])
    if (!signature) throw new Error('Signature was not placed')
    expect(signature.rect[0]).toBeCloseTo(10)
    expect(signature.rect[3]).toBeCloseTo(620)
    expect(signature.inkList).toHaveLength(2)
    expect(signature.inkList[0]).toHaveLength(6)
    expect(signature.inkList[1][1]).toBeCloseTo(620 - 1.6 - 56)
  })

  it('keeps the handwritten orientation relative to a rotated page', () => {
    const rotated = {
      width: 600,
      height: 400,
      viewBox: viewport.viewBox,
      convertToPdfPoint: (x: number, y: number) => [10 + y, 20 + x]
    }
    const signature = placePdfSignature(strokes, rotated, [300, 200])
    if (!signature) throw new Error('Signature was not placed')
    const line = signature.inkList[1]
    expect(line[0]).toBeCloseTo(line[2])
    expect(line[3]).toBeGreaterThan(line[1])
    expect((signature.rect[1] + signature.rect[3]) / 2).toBeCloseTo(320)
    expect((signature.rect[0] + signature.rect[2]) / 2).toBeCloseTo(210)
  })

  it('ignores empty strokes', () => {
    expect(placePdfSignature([], viewport, [100, 100])).toBeUndefined()
    expect(placePdfSignature([[]], viewport, [100, 100])).toBeUndefined()
  })

  it('places a single tap as a short ink segment centered at the chosen location', () => {
    const signature = placePdfSignature([[[50, 50]]], viewport, [100, 100])
    if (!signature) throw new Error('Signature dot was not placed')
    expect(signature.inkList).toHaveLength(1)
    const [x0, y0, x1, y1] = signature.inkList[0]
    expect(x0).toBeLessThan(110)
    expect(x1).toBeGreaterThan(110)
    expect(x1 - x0).toBeLessThan(0.1)
    expect(y0).toBe(520)
    expect(y1).toBe(520)
    expect(signature.rect[0]).toBeLessThan(x0)
    expect(signature.rect[2]).toBeGreaterThan(x1)
  })
})
