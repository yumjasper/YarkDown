import { expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { expectNoRendererErrors, launchWithDoc } from './helpers'

test('the PDF ink tool draws over an existing stroke without selecting it', async() => {
  const directory = await mkdtemp(path.join(tmpdir(), 'yarktext-pdf-ink-overlap-'))
  const filename = path.join(directory, 'reader.pdf')
  const pdf = await PDFDocument.create()
  pdf.addPage([612, 792]).drawText('PDF ink test', { x: 50, y: 700 })
  await writeFile(filename, await pdf.save())
  const { app, page } = await launchWithDoc(filename, { suppressErrorDialog: true })
  try {
    const reader = page.locator('.pdf-reader')
    await expect(reader.locator('.textLayer')).toContainText('PDF ink test')
    await reader.getByRole('button', { name: '编辑 PDF', exact: true }).click()
    await reader.getByRole('button', { name: '手写画笔', exact: true }).click()
    const bounds = await reader.locator('.canvasWrapper').first().boundingBox()
    if (!bounds) throw new Error('Missing PDF page')
    await page.mouse.move(bounds.x + 90, bounds.y + 160)
    await page.mouse.down()
    await page.mouse.move(bounds.x + 180, bounds.y + 200, { steps: 8 })
    await page.mouse.up()
    const penLines = reader.locator('.pdf-draft-layer polyline')
    await expect(penLines).toHaveCount(1)
    const strokePosition = () => penLines.first().evaluate((line: SVGPolylineElement) => {
      const matrix = line.getScreenCTM()
      if (!matrix) throw new Error('Missing ink transform')
      const point = line.getPointAtLength(line.getTotalLength() / 2).matrixTransform(matrix)
      return { x: point.x, y: point.y }
    })
    const startOnLine = await strokePosition()
    await page.mouse.move(startOnLine.x, startOnLine.y)
    await page.mouse.down()
    await page.mouse.move(startOnLine.x + 15, startOnLine.y - 22, { steps: 4 })
    await page.mouse.up()
    await expect(penLines).toHaveCount(2)
    await expect(reader.locator('.pdf-annotation-sidebar')).toHaveCount(0)
    await reader.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(penLines).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(reader.locator('.pdf-annotation-workspace')).toHaveAttribute('data-pdf-tool', 'Select')
    await expect(reader.locator('.pdf-draft-layer g[data-annotation-id]').first()).toHaveCSS('pointer-events', 'all')
    const selectedPoint = await strokePosition()
    await page.mouse.click(selectedPoint.x, selectedPoint.y)
    await expect(reader.locator('.pdf-annotation-sidebar')).toBeVisible()
    await expectNoRendererErrors(app)
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((win) => win.destroy())
    )
    await app.close()
    await rm(directory, { recursive: true, force: true })
  }
})
