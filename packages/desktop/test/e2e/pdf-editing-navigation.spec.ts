import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { launchWithDoc, expectNoRendererErrors } from './helpers'

test('edits geometry, reveals same-page annotations, restores reference views and preserves the save frame', async() => {
  test.setTimeout(120000)
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yarktext-pdf-editing-'))
  const filename = path.join(directory, 'research.pdf')
  const doc = await PDFDocument.create()
  const first = doc.addPage([612, 1200]),
    second = doc.addPage([612, 1200])
  first.drawText('Paper with reference [1]', { x: 50, y: 1120 })
  second.drawText('References: [1] Research', { x: 50, y: 1120 })
  const square = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Square',
      Rect: [80, 200, 220, 270],
      C: [1, 0, 0],
      NM: PDFString.of('rectangle'),
      Contents: PDFString.of('Rectangle comment'),
      T: PDFString.of('Test'),
      BS: { W: 2 }
    })
  )
  const link = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [50, 1060, 250, 1100],
      Border: [0, 0, 0],
      Dest: [second.ref, 'XYZ', 0, 1150, null]
    })
  )
  first.node.set(PDFName.of('Annots'), doc.context.obj([square, link]))
  await writeFile(filename, await doc.save())
  const { app, page } = await launchWithDoc(filename, { suppressErrorDialog: true })
  try {
    await expect(page.locator('.pdf-reader .textLayer').first()).toContainText(
      'Paper with reference'
    )
    const scroll = page.locator('.pdf-viewport > .pdf-scroll')
    const number = page.getByRole('spinbutton', { name: '页码', exact: true })
    await page.getByRole('combobox', { name: '缩放', exact: true }).selectOption('1')
    await scroll.focus()
    const originalView = await scroll.evaluate((element) => ({
      top: element.scrollTop,
      left: element.scrollLeft
    }))
    await page.locator('.page[data-page-number="1"] .linkAnnotation a').click()
    await expect(number).toHaveValue('2')
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(number).toHaveValue('1')
    await expect
      .poll(() => scroll.evaluate((element) => element.scrollTop))
      .toBeCloseTo(originalView.top, 0)
    await page.keyboard.press('Alt+ArrowRight')
    await expect(number).toHaveValue('2')
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(number).toHaveValue('1')

    await page.getByRole('button', { name: /^批注列表/ }).click()
    const entry = page.locator('.pdf-annotation-item').filter({ hasText: 'Rectangle comment' })
    await expect(entry).toBeVisible()
    await entry.click()
    const id = await entry.getAttribute('data-comment-id')
    const target = page.locator(
      `.pdf-viewport > .pdf-scroll .annotationLayer [data-annotation-id="${id}"]`
    )
    await expect(target).toBeInViewport({ ratio: 1 })
    await expect
      .poll(() =>
        scroll.evaluate(
          (element) =>
            Math.abs(element.getBoundingClientRect().width - element.parentElement!.clientWidth) < 2
        )
      )
      .toBe(true)
    const viewport = await scroll.boundingBox(),
      region = await target.boundingBox()
    if (!viewport || !region) throw new Error('Missing annotation bounds')
    expect(region.y).toBeGreaterThanOrEqual(viewport.y)
    expect(region.y + region.height).toBeLessThanOrEqual(viewport.y + viewport.height)
    await target.dblclick({ force: true })
    const group = page.locator(
      `.pdf-viewport > .pdf-scroll .pdf-draft-layer g[data-annotation-id="${id}"]`
    )
    await expect(group.locator('[data-resize-handle]')).toHaveCount(8)
    await expect(page.locator('[data-pdf-tool]')).toHaveAttribute('data-pdf-tool', 'Select')
    const shape = group.locator(':scope > rect').first()
    const before = await shape.boundingBox()
    if (!before) throw new Error('Missing rectangle')
    await page.mouse.move(before.x + before.width / 4, before.y + before.height / 2)
    await page.mouse.down()
    await page.mouse.move(before.x + before.width / 4 + 30, before.y + before.height / 2 + 20, {
      steps: 8
    })
    await page.mouse.up()
    await expect.poll(async() => (await shape.boundingBox())?.x).toBeCloseTo(before.x + 30, 0)
    const handle = await group.locator('[data-resize-handle="se"]').boundingBox()
    if (!handle) throw new Error('Missing resize handle')
    const width = (await shape.boundingBox())!.width
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(handle.x + handle.width / 2 + 40, handle.y + handle.height / 2 + 30, {
      steps: 8
    })
    await page.mouse.up()
    await expect.poll(async() => (await shape.boundingBox())?.width).toBeCloseTo(width + 40, 0)

    await entry.click({ button: 'right' })
    const menu = page.getByRole('menu', { name: '批注操作', exact: true })
    await expect(menu.getByRole('menuitem', { name: '复制批注', exact: true })).toHaveCount(0)
    await menu.getByRole('menuitem', { name: '编辑批注', exact: true }).click()
    await expect(group.locator('[data-resize-handle]')).toHaveCount(8)
    await expect(page.getByRole('textbox', { name: '批注正文', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(group.locator('[data-resize-handle]')).toHaveCount(0)
    await page.getByRole('button', { name: '选择', exact: true }).click()

    const savedView = await scroll.evaluate((element) => ({
      top: element.scrollTop,
      left: element.scrollLeft
    }))
    await page.evaluate(() => {
      const state = globalThis as unknown as { pdfBlankFrames: number; pdfWatchSave: boolean }
      state.pdfBlankFrames = 0
      state.pdfWatchSave = true
      const check = () => {
        if (!state.pdfWatchSave) return
        const container = document.querySelector('.pdf-viewport > .pdf-scroll')!
        const bounds = container.getBoundingClientRect()
        const visibleCanvas = [...container.querySelectorAll('canvas')].some((canvas) => {
          const box = canvas.getBoundingClientRect()
          return box.bottom > bounds.top && box.top < bounds.bottom && box.height > 0
        })
        if (!visibleCanvas && !document.querySelector('.pdf-save-cover canvas'))
          state.pdfBlankFrames++
        requestAnimationFrame(check)
      }
      requestAnimationFrame(check)
    })
    await page.keyboard.press('Control+s')
    await expect(page.locator('.tabs-container li.active')).not.toHaveClass(/unsaved/)
    await expect(page.locator('.pdf-save-cover')).toHaveCount(0, { timeout: 30000 })
    expect(
      await page.evaluate(() => {
        const state = globalThis as unknown as { pdfBlankFrames: number; pdfWatchSave: boolean }
        state.pdfWatchSave = false
        return state.pdfBlankFrames
      })
    ).toBe(0)
    await expect
      .poll(() => scroll.evaluate((element) => element.scrollTop))
      .toBeCloseTo(savedView.top, 0)
    const saved = await PDFDocument.load(await readFile(filename))
    const annotations = saved.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray)
    const savedSquare = annotations
      .asArray()
      .map((ref) => saved.context.lookup(ref, PDFDict))
      .find((annotation) => annotation.get(PDFName.of('Subtype')) === PDFName.of('Square'))!
    expect(
      savedSquare
        .lookup(PDFName.of('Rect'), PDFArray)
        .asArray()
        .map((value) => Number(value.toString()))
    ).not.toEqual([80, 200, 220, 270])
    await entry.click()
    const reloadedId = await entry.getAttribute('data-comment-id')
    await scroll.locator(`.annotationLayer [data-annotation-id="${reloadedId}"]`).dblclick({ force: true })
    await expect(scroll.locator('[data-resize-handle]')).toHaveCount(8)
    await page.getByRole('spinbutton', { name: '批注线宽', exact: true }).fill('3')
    await page.getByRole('button', { name: '应用修改', exact: true }).click()
    await scroll.focus()
    await page.keyboard.press('Escape')
    const repeatView = await scroll.evaluate(element => element.scrollTop)
    await page.keyboard.press('Control+s')
    await expect(page.locator('.tabs-container li.active')).not.toHaveClass(/unsaved/)
    await expect(page.locator('.pdf-save-cover')).toHaveCount(0, { timeout: 30000 })
    await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBeCloseTo(repeatView, 0)
    await expectNoRendererErrors(app)
  } finally {
    await app
      .evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((window) => window.destroy())
      )
      .catch(() => {})
    await app.close()
    await rm(directory, { recursive: true, force: true })
  }
})
