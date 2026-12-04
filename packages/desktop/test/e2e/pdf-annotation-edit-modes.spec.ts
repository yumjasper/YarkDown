import { test, expect } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { launchWithDoc, expectNoRendererErrors } from './helpers'

test('double-click edits all supported annotation kinds and a newly drawn rectangle', async() => {
  test.setTimeout(90000)
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yarktext-pdf-edit-modes-'))
  const filename = path.join(directory, 'edit-modes.pdf')
  const doc = await PDFDocument.create()
  const kinds = ['Square', 'Highlight', 'Underline', 'StrikeOut', 'Ink', 'Text', 'FreeText']
  for (const kind of kinds) {
    const pdfPage = doc.addPage([612, 792])
    pdfPage.drawText(`Edit ${kind}`, { x: 50, y: 700 })
    const annotation = doc.context.register(doc.context.obj({
      Type: 'Annot',
      Subtype: kind,
      Rect: [100, 400, 260, 460],
      Contents: PDFString.of(`Comment ${kind}`),
      NM: PDFString.of(kind),
      T: PDFString.of('Test'),
      C: [1, 0, 0],
      QuadPoints: [100, 460, 260, 460, 100, 400, 260, 400],
      InkList: [[100, 400, 180, 460, 260, 400]],
      DA: PDFString.of('/Helv 14 Tf 0 g'),
      BS: { W: 2 }
    }))
    pdfPage.node.set(PDFName.of('Annots'), doc.context.obj([annotation]))
  }
  await writeFile(filename, await doc.save())
  const { app, page } = await launchWithDoc(filename, { suppressErrorDialog: true })
  try {
    await expect(page.locator('.pdf-reader .textLayer').first()).toContainText('Edit Square')
    await page.getByRole('button', { name: /^批注列表/ }).click()
    const scroll = page.locator('.pdf-viewport > .pdf-scroll')
    for (const kind of kinds) {
      const entry = page.locator('.pdf-annotation-item').filter({ hasText: `Comment ${kind}` })
      await expect(entry).toBeVisible()
      await entry.click()
      const id = await entry.getAttribute('data-comment-id')
      const target = scroll.locator(`.annotationLayer [data-annotation-id="${id}"]`)
      await expect(target).toBeInViewport({ ratio: 1 })
      await target.dblclick({ force: true })
      const controls = scroll.locator(`.pdf-draft-layer g[data-annotation-id="${id}"] [data-resize-handle]`)
      await expect(controls).toHaveCount(8)
      const bounds = await scroll.boundingBox()
      if (!bounds) throw new Error('Missing PDF viewport')
      await page.mouse.click(bounds.x + 20, bounds.y + 20)
      await expect(controls).toHaveCount(0)
    }
    await page.getByRole('button', { name: '矩形', exact: true }).click()
    const bounds = await scroll.boundingBox()
    if (!bounds) throw new Error('Missing PDF viewport')
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 100)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width / 2 + 100, bounds.y + 160, { steps: 5 })
    await page.mouse.up()
    const rectangle = scroll.locator('.pdf-draft-layer g[data-annotation-id]').last()
    await expect(rectangle).toBeVisible()
    await expect(page.locator('[data-pdf-tool]')).toHaveAttribute('data-pdf-tool', 'Square')
    await rectangle.dblclick({ force: true })
    await expect(rectangle.locator('[data-resize-handle]')).toHaveCount(8)
    await expect(page.locator('[data-pdf-tool]')).toHaveAttribute('data-pdf-tool', 'Select')
    await expectNoRendererErrors(app)
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.destroy())).catch(() => {})
    await app.close()
    await rm(directory, { recursive: true, force: true })
  }
})
