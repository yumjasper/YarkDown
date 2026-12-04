import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PdfAnnotation } from '../../../src/shared/pdf'
import {
  annotationResizeRect,
  resizePdfAnnotation,
  pdfAnnotationViewportRect
} from '../../../src/renderer/src/util/pdfAnnotationMove'
import { PdfAnnotationOverlay } from '../../../src/renderer/src/util/pdfAnnotationOverlay'
import { PdfViewHistory } from '../../../src/renderer/src/util/pdfViewHistory'
import { matchesPdfShortcut } from '../../../src/shared/pdfShortcuts'

const item: PdfAnnotation = {
  id: 'rectangle',
  kind: 'Highlight',
  page: 1,
  rect: [10, 20, 110, 60],
  quadPoints: [10, 60, 110, 60, 10, 20, 110, 20],
  inkList: [[10, 20, 110, 60]],
  color: '#ffff00',
  opacity: 0.5,
  width: 2,
  text: '',
  author: 'Test',
  modified: '2026-12-04'
}
afterEach(() => document.body.replaceChildren())

describe('PDF editing and navigation', () => {
  it('computes viewport bounds for normal and rotated pages using only the affine matrix', () => {
    expect(pdfAnnotationViewportRect(item.rect, [1, 0, 0, -1, 0, 792])).toEqual([10, 732, 110, 772])
    expect(pdfAnnotationViewportRect(item.rect, [0, 2, 2, 0, 0, 0])).toEqual([40, 20, 120, 220])
  })
  it('resizes text quads and ink paths without mutating the original', () => {
    const resized = resizePdfAnnotation(item, [20, 30, 220, 110])
    expect(resized.quadPoints).toEqual([20, 110, 220, 110, 20, 30, 220, 30])
    expect(resized.inkList).toEqual([[20, 30, 220, 110]])
    expect(item.rect).toEqual([10, 20, 110, 60])
  })
  it('clamps all resize handles to page bounds and a positive minimum size', () => {
    expect(annotationResizeRect(item.rect, -100, -100, 'sw', [0, 0, 612, 792])).toEqual([
      0, 0, 110, 60
    ])
    expect(annotationResizeRect(item.rect, -1000, -1000, 'ne', [0, 0, 612, 792])).toEqual([
      10, 20, 14, 24
    ])
    expect(annotationResizeRect(item.rect, 1000, 1000, 'ne', [0, 0, 612, 792])).toEqual([
      10, 20, 612, 792
    ])
  })
  it('enters editing on double click and exposes eight resize handles only while editing', () => {
    const page = document.createElement('div'),
      surface = document.createElement('div')
    document.body.append(page)
    page.append(surface)
    const select = vi.fn(),
      edit = vi.fn()
    const overlay = new PdfAnnotationOverlay(select, undefined, edit)
    const surfaces = [
      {
        page,
        surface,
        number: 1,
        viewport: { width: 612, height: 792, transform: [1, 0, 0, -1, 0, 792] }
      }
    ]
    overlay.render(surfaces, [item], true, item.id)
    const group = page.querySelector('g')!
    group.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(edit).toHaveBeenCalledWith(item)
    expect(page.querySelectorAll('[data-resize-handle]')).toHaveLength(0)
    overlay.render(surfaces, [item], true, item.id, true)
    expect(page.querySelectorAll('[data-resize-handle]')).toHaveLength(8)
    overlay.previewRect(item, [20, 30, 220, 110])
    expect(page.querySelector('g')?.getAttribute('transform')).toContain('scale(2 2)')
    overlay.render(surfaces, [item], true, item.id, false)
    expect(page.querySelectorAll('[data-resize-handle]')).toHaveLength(0)
  })
  it('returns to the exact view and drops forward history after a new jump', () => {
    const history = new PdfViewHistory()
    const first = { page: 1, left: 80, top: 220, scale: '1.5', rotation: 90 }
    const reference = { page: 8, left: 0, top: 8400, scale: '1.5', rotation: 90 }
    history.checkpoint(first)
    expect(history.back(reference)).toEqual(first)
    expect(history.forward(first)).toEqual(reference)
    expect(history.back(reference)).toEqual(first)
    history.checkpoint({ ...first, top: 300 })
    expect(history.canForward).toBe(false)
    history.clear()
    expect(history.canBack).toBe(false)
  })
  it.each([
    [new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true }), 'Alt+Left', true],
    [new KeyboardEvent('keydown', { key: 'ArrowLeft' }), 'Alt+Left', false],
    [new KeyboardEvent('keydown', { key: '1', ctrlKey: true }), 'CmdOrCtrl+1', true],
    [new KeyboardEvent('keydown', { key: 'M' }), 'M', true],
    [new KeyboardEvent('keydown', { key: 'm', altKey: true }), 'M', false],
    [new KeyboardEvent('keydown', { key: 'm' }), '', false],
    [new KeyboardEvent('keydown', { key: '+', ctrlKey: true, shiftKey: true }), 'CmdOrCtrl+=', true]
  ])('matches only the configured PDF shortcut %#', (event, binding, matches) => {
    expect(matchesPdfShortcut(event, binding)).toBe(matches)
  })
})
