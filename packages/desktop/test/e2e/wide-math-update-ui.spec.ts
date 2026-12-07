import { expect, test } from '@playwright/test'
import { expectNoRendererErrors, launchWithMarkdown } from './helpers'

const formula = String.raw`q_1=[1,0]\quad k_1=[1,0]\quad v_1=\begin{bmatrix}10\\0\end{bmatrix}\qquad
q_2=[0,1]\quad k_2=[0,1]\quad v_2=\begin{bmatrix}0\\20\end{bmatrix}\qquad
q_3=[1,1]\quad k_3=[1,1]\quad v_3=\begin{bmatrix}5\\5\end{bmatrix}`

test('wide math remains completely scrollable and update notices show choices and progress', async() => {
  const { app, page } = await launchWithMarkdown(
    `# Wide math\n\n$$\n${formula}\n$$\n\n$$${formula.replaceAll('\n', ' ')}$$\n\nEnd.`,
    {
      suppressErrorDialog: true,
      preferences: { editorLineWidth: '600px' }
    }
  )
  try {
    await expect(page.locator('.mu-math-preview .katex-html')).toHaveCount(1)
    await expect(page.locator('.mu-math-render .katex-html')).toHaveCount(1)
    for (const selector of ['.mu-math-preview .katex-display', '.mu-math-render']) {
      const viewport = page.locator(selector).first()
      const geometry = await viewport.evaluate((element) => {
        const html = element.querySelector('.katex-html')!
        const initial = element.getBoundingClientRect()
        const start = html.getBoundingClientRect()
        element.scrollLeft = element.scrollWidth
        const end = html.getBoundingClientRect()
        return {
          width: element.clientWidth,
          scrollWidth: element.scrollWidth,
          start: start.left - initial.left,
          right: end.right - initial.right,
          scrollLeft: element.scrollLeft
        }
      })
      expect(geometry.scrollWidth).toBeGreaterThan(geometry.width)
      expect(geometry.start).toBeGreaterThanOrEqual(-1)
      expect(geometry.scrollLeft).toBeGreaterThan(0)
      expect(geometry.right).toBeLessThanOrEqual(2)
    }
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(720, 600)
    })
    await page.locator('.mu-math-render').evaluate((element) => {
      element.scrollLeft = 0
    })
    await page.locator('.mu-math-render').click({ position: { x: 12, y: 12 } })
    await expect(page.locator('.mu-math:not(.mu-hide) .mu-math-render')).toBeVisible()
    const previewBounds = await page.locator('.mu-math:not(.mu-hide) .mu-math-render').boundingBox()
    const editorBounds = await page.locator('.editor-component').boundingBox()
    expect(previewBounds).not.toBeNull()
    expect(editorBounds).not.toBeNull()
    expect(previewBounds!.x + previewBounds!.width).toBeLessThanOrEqual(
      editorBounds!.x + editorBounds!.width + 1
    )

    await app.evaluate(({ BrowserWindow, ipcMain }) => {
      ipcMain.removeAllListeners('mt::NEED_UPDATE')
      BrowserWindow.getAllWindows()[0].webContents.send('mt::UPDATE_AVAILABLE', 'YarkText 9.9.9')
    })
    await expect(page.getByRole('button', { name: '同意升级', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '取消', exact: true })).toBeVisible()
    await expect
      .poll(() =>
        page.locator('.mt-confirm').evaluate((element) => {
          return (
            element.querySelector('.notice-bg')!.getBoundingClientRect().width / element.clientWidth
          )
        })
      )
      .toBeGreaterThan(2)
    await page.screenshot({ path: '../../.tmp/update-confirm-ui.png' })
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await expect(page.locator('.mt-confirm')).toHaveCount(0)
    await expect(page.locator('.notice-progress:not([hidden])')).toHaveCount(0)

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('mt::UPDATE_AVAILABLE', 'YarkText 9.9.9')
    })
    await page.getByRole('button', { name: '同意升级', exact: true }).click()
    await expect(page.getByRole('progressbar')).toBeVisible()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('mt::UPDATE_DOWNLOAD_PROGRESS', {
        received: 5242880,
        total: 10485760
      })
    })
    await expect(page.locator('.notice-progress:not([hidden]) .progress-label')).toHaveText(
      '50.0% · 5.0 MB / 10.0 MB'
    )
    await expect(page.getByRole('progressbar')).toHaveAttribute('value', '50')
    await expect
      .poll(() =>
        page
          .locator('.mt-notification')
          .first()
          .evaluate((element) => {
            return (
              element.querySelector('.notice-bg')!.getBoundingClientRect().width /
              element.clientWidth
            )
          })
      )
      .toBeGreaterThan(2)
    await page.screenshot({ path: '../../.tmp/update-progress-ui.png' })
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('mt::UPDATE_DOWNLOADED', '下载完成')
    })
    await expect(page.locator('.notice-progress:not([hidden])')).toHaveCount(0)
    await expectNoRendererErrors(app)
  } finally {
    await app.close()
  }
})
