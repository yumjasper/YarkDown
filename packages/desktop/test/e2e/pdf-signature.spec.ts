import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { expectNoRendererErrors, launchElectron } from './helpers'

test('handwritten signatures can be cancelled, placed, undone and saved as one ink annotation', async() => {
  test.setTimeout(90000)
  const directory = await mkdtemp(path.join(tmpdir(), 'yarktext-pdf-signature-'))
  const input = path.join(directory, 'original.pdf')
  const output = path.join(directory, 'signed.pdf')
  const document = await PDFDocument.create()
  document.addPage([595, 842]).drawText('Original PDF', { x: 35, y: 750 })
  const original = Buffer.from(await document.save())
  await writeFile(input, original)
  const { app, page } = await launchElectron([], { suppressErrorDialog: true })
  try {
    await page.evaluate((filename) => window.electron.ipcRenderer.send('mt::window::drop', [filename]), input)
    const reader = page.locator('.pdf-reader')
    await expect(reader.locator('.textLayer').first()).toContainText('Original PDF')
    const fill = reader.getByRole('button', { name: '填写和签名', exact: true })
    const padDialog = reader.page().getByRole('dialog', { name: '手写签名', exact: true })
    const openSignature = async() => {
      await fill.click()
      await reader.getByRole('button', { name: '添加手写签名' }).click()
      await expect(padDialog).toBeVisible()
    }
    await openSignature()
    const padSurface = padDialog.getByRole('img', { name: '签名板' })
    const pad = await padSurface.boundingBox()
    if (!pad) throw new Error('Signature pad is unavailable')
    const at = (x: number, y: number) => ({ x: pad.x + x * pad.width, y: pad.y + y * pad.height })
    const choosePosition = padDialog.getByRole('button', { name: '选择放置位置' })
    const undoStroke = padDialog.getByRole('button', { name: '撤销上一笔' })
    const marks = padSurface.locator('polyline, circle')
    await expect(choosePosition).toBeDisabled()
    const draw = async(x: number, y: number, toX: number, toY: number) => {
      const from = at(x, y), to = at(toX, toY)
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 8 })
      await page.mouse.up()
    }
    await draw(0.2, 0.6, 0.5, 0.3)
    await expect(choosePosition).toBeEnabled()
    const startOnInk = await marks.first().evaluate((line: SVGPolylineElement) => {
      const transform = line.getScreenCTM()
      if (!transform) throw new Error('Signature ink is not visible')
      const vertex = line.points.getItem(Math.floor(line.points.numberOfItems / 2))
      const point = vertex.matrixTransform(transform)
      const target = line.ownerDocument.elementFromPoint(point.x, point.y)
      return { x: point.x, y: point.y, target: target?.tagName }
    })
    expect(startOnInk.target).toBe('svg')
    await page.mouse.move(startOnInk.x, startOnInk.y)
    await page.mouse.down()
    await page.mouse.move(startOnInk.x + 4, startOnInk.y + 7, { steps: 4 })
    await page.mouse.up()
    await expect(marks).toHaveCount(2)
    const edge = at(0.995, 0.8), outside = at(1.03, 0.8)
    await page.mouse.move(edge.x, edge.y)
    await page.mouse.down()
    await page.mouse.move(outside.x, outside.y)
    await page.mouse.up()
    await expect(marks).toHaveCount(3)
    await expect(choosePosition).toBeEnabled()
    const dot = at(0.85, 0.25)
    await page.mouse.click(dot.x, dot.y)
    await expect(padSurface.locator('circle')).toHaveCount(1)
    await expect(marks).toHaveCount(4)
    await undoStroke.click()
    await expect(marks).toHaveCount(3)
    await expect(padSurface.locator('circle')).toHaveCount(0)
    const session = await page.context().newCDPSession(page)
    try {
      const { x, y } = startOnInk
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 6, y: y - 8 }] })
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(marks).toHaveCount(4)
      await expect(choosePosition).toBeEnabled()
    } finally {
      await session.detach()
    }
    await padDialog.getByRole('button', { name: '清空' }).click()
    await expect(choosePosition).toBeDisabled()
    await expect(undoStroke).toBeDisabled()
    await draw(0.15, 0.65, 0.48, 0.27)
    await draw(0.46, 0.7, 0.83, 0.57)
    await choosePosition.click()
    await expect(padDialog).toBeHidden()
    const placeHint = reader.getByText('点击页面放置签名。', { exact: true })
    await expect(placeHint).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(placeHint).toBeHidden()
    const ink = reader.locator('.pdf-draft-layer polyline')
    await expect(ink).toHaveCount(0)

    await reader.getByRole('button', { name: '顺时针旋转' }).click()
    await openSignature()
    await draw(0.15, 0.65, 0.48, 0.27)
    await draw(0.46, 0.7, 0.83, 0.57)
    await page.mouse.click(dot.x, dot.y)
    await choosePosition.click()
    await expect(placeHint).toBeVisible()
    await reader.locator('.page .textLayer').first().click()
    await expect(ink).toHaveCount(3)
    await expect(reader.getByText('已放置签名。可撤销、保存或另存为副本。')).toBeVisible()
    await reader.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(ink).toHaveCount(0)
    await reader.getByRole('button', { name: '重做', exact: true }).click()
    await expect(ink).toHaveCount(3)

    await app.evaluate(({ dialog }, filename) => {
      dialog.showSaveDialog = async() => ({ canceled: false, filePath: filename })
    }, output)
    await reader.getByRole('button', { name: '保存副本', exact: true }).click()
    await expect.poll(async() => {
      const bytes = await readFile(output).catch(() => undefined)
      return bytes?.subarray(0, 4).toString()
    }).toBe('%PDF')
    expect(await readFile(input)).toEqual(original)
    const saved = await PDFDocument.load(await readFile(output))
    const annotations = saved.getPage(0).node.Annots()
    if (!annotations) throw new Error('The PDF did not contain annotations')
    expect(annotations.size()).toBe(1)
    const signature = annotations.lookup(0, PDFDict)
    expect(signature.get(PDFName.of('Subtype'))).toBe(PDFName.of('Ink'))
    const paths = signature.lookup(PDFName.of('InkList'), PDFArray)
    expect(paths.size()).toBe(3)
    expect(paths.lookup(2, PDFArray).size()).toBe(4)
    expect(signature.lookup(PDFName.of('Contents'), PDFHexString).decodeText()).toBe('手写签名')
    await expect(page.locator('.tabs-container li.active')).toContainText('signed.pdf')
    await expect.poll(() => reader.locator('.canvasWrapper canvas').first().evaluate((canvas: HTMLCanvasElement) => {
      const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
      if (!pixels) return false
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i] === 31 && pixels[i + 1] === 41 && pixels[i + 2] === 55) return true
      return false
    })).toBe(true)
    await expectNoRendererErrors(app)
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((win) => win.destroy())
    )
    await app.close()
    await rm(directory, { recursive: true, force: true })
  }
})
