import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { degrees, PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib'
import { expectNoRendererErrors, launchWithDoc } from './helpers'

test('an imported PNG signature keeps its transparency and orientation after saving and reloading', async() => {
  test.setTimeout(90000)
  const directory = await mkdtemp(path.join(tmpdir(), 'yarktext-pdf-image-signature-'))
  const filename = path.join(directory, 'image-signature.pdf')
  const picture = path.join(directory, 'signature.png')
  const pdf = await PDFDocument.create()
  const pdfPage = pdf.addPage([592, 760])
  pdfPage.setRotation(degrees(90))
  pdfPage.drawText('Original PDF', { x: 35, y: 600 })
  await writeFile(filename, await pdf.save())
  const { app, page } = await launchWithDoc(filename, { suppressErrorDialog: true })
  try {
    const reader = page.locator('.pdf-reader')
    await expect(reader.locator('.textLayer').first()).toContainText('Original PDF')
    await reader.getByRole('button', { name: '填写和签名', exact: true }).click()
    await reader.getByRole('button', { name: '添加图片签名', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '图片签名', exact: true })
    const picker = dialog.locator('input[type=file]')
    const place = dialog.getByRole('button', { name: '选择放置位置', exact: true })
    await picker.setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('not an image') })
    await expect(dialog.getByRole('alert')).toContainText('无法读取图片')
    await expect(place).toBeDisabled()
    const encoded = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 120
      canvas.height = 40
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas not available')
      ctx.fillStyle = '#e51528'
      ctx.fillRect(0, 0, 40, 40)
      ctx.fillStyle = '#1247e5'
      ctx.fillRect(80, 0, 40, 40)
      return {
        png: canvas.toDataURL('image/png').split(',')[1],
        jpeg: canvas.toDataURL('image/jpeg').split(',')[1]
      }
    })
    const preview = dialog.getByRole('img', { name: '图片签名预览' })
    await picker.setInputFiles({ name: 'signature.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(encoded.jpeg, 'base64') })
    await expect(preview).toBeVisible()
    await expect(place).toBeEnabled()
    const jpgPreview = await preview.getAttribute('src')
    await writeFile(picture, Buffer.from(encoded.png, 'base64'))
    await picker.setInputFiles(picture)
    await expect(preview).toBeVisible()
    expect(await preview.getAttribute('src')).not.toBe(jpgPreview)
    await place.click()
    await reader.getByRole('button', { name: '放在当前页中央', exact: true }).click()
    const draft = reader.locator('.pdf-draft-layer image')
    await expect(draft).toHaveCount(1)
    await rm(picture)
    await reader.getByRole('button', { name: '保存批注', exact: true }).click()
    await expect(draft).toHaveCount(0)
    await expect(reader.locator('.annotationLayer .stampAnnotation')).toHaveCount(1)
    await expect.poll(() => reader.locator('.canvasWrapper canvas').first().evaluate((canvas: HTMLCanvasElement) => {
      const sample = (x: number) => Array.from(canvas.getContext('2d')?.getImageData(
        Math.round(canvas.width * x), Math.floor(canvas.height / 2), 1, 1
      ).data ?? []).slice(0, 3)
      return [sample(0.43), sample(0.5), sample(0.57)]
    })).toEqual([[229, 21, 40], [255, 255, 255], [18, 71, 229]])

    const saved = await PDFDocument.load(await readFile(filename))
    const stamp = saved.getPage(0).node.Annots()?.lookup(0, PDFDict)
    if (!stamp) throw new Error('Missing signature annotation')
    expect(stamp.get(PDFName.of('Subtype'))).toBe(PDFName.of('Stamp'))
    const appearance = stamp.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'), PDFStream)
    const image = appearance.dict.lookup(PDFName.of('Resources'), PDFDict)
      .lookup(PDFName.of('XObject'), PDFDict).lookup(PDFName.of('Signature'), PDFStream)
    expect(image.dict.get(PDFName.of('SMask'))).toBeDefined()
    await expectNoRendererErrors(app)
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((win) => win.destroy())
    )
    await app.close()
    await rm(directory, { recursive: true, force: true })
  }
})
