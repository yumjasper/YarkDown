import { expect, test, type Page } from '@playwright/test'
import { closeApp, expectNoRendererErrors, launchWithMarkdown } from './helpers'

// The import overlay used to be a small 450px dialog that only accepted a drop
// landing inside it. It is now a full-window frosted mask that is purely visual:
// the drop lands on whatever sits underneath, so anywhere in the window works.
const dispatchFileDrag = async(
  page: Page,
  type: 'dragover' | 'drop' | 'dragleave'
): Promise<void> => {
  await page.evaluate((eventType) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['%PDF-1.4'], 'sample.pdf', { type: 'application/pdf' }))
    const target = document.elementFromPoint(20, 20) ?? document.body
    target.dispatchEvent(
      new DragEvent(eventType, { bubbles: true, cancelable: true, dataTransfer })
    )
  }, type)
}

test('File drag shows a full-window import mask that accepts a drop anywhere', async() => {
  const markdown = 'Existing paragraph\n'
  const { app, page } = await launchWithMarkdown(markdown, { suppressErrorDialog: true })
  try {
    const mask = page.locator('.import-mask')
    await expect(mask).toHaveCount(0)

    await dispatchFileDrag(page, 'dragover')
    await expect(mask).toBeVisible()

    // The mask spans the whole window, including the title bar and menu bar,
    // so the drop target is not limited to a small dialog.
    const metrics = await mask.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return {
        width: rect.width,
        height: rect.height,
        top: rect.top,
        left: rect.left,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        pointerEvents: getComputedStyle(el).pointerEvents
      }
    })
    expect(metrics.top).toBe(0)
    expect(metrics.left).toBe(0)
    expect(metrics.width).toBeGreaterThanOrEqual(metrics.innerWidth - 1)
    expect(metrics.height).toBeGreaterThanOrEqual(metrics.innerHeight - 1)
    // Pointer events must stay off the mask, otherwise it would swallow the
    // drop before it can reach the editor underneath.
    expect(metrics.pointerEvents).toBe('none')

    await expect(mask.locator('.import-title')).toHaveText('导入或打开')

    // Dropping anywhere dismisses the mask.
    await dispatchFileDrag(page, 'drop')
    await expect(mask).toHaveCount(0)

    // Escape also dismisses it.
    await dispatchFileDrag(page, 'dragover')
    await expect(mask).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(mask).toHaveCount(0)

    // So does dragging back out of the window.
    await dispatchFileDrag(page, 'dragover')
    await expect(mask).toBeVisible()
    await dispatchFileDrag(page, 'dragleave')
    await expect(mask).toHaveCount(0)

    // Showing the mask must never touch the document.
    await expect
      .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ''))
      .toBe('')
    await expectNoRendererErrors(app)
  } finally {
    await closeApp(app)
  }
})