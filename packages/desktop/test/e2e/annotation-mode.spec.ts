import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { closeApp, expectNoRendererErrors, launchWithMarkdown } from './helpers'

test('Annotation mode defaults off and makes selection menus exclusive', async() => {
  const markdown = 'Alpha beta gamma\n\nDelta epsilon\n'
  const { app, page, filePath } = await launchWithMarkdown(markdown, {
    suppressErrorDialog: true,
    preferences: { language: 'zh-CN' }
  })
  try {
    const toggle = page.locator('.annotation-mode-toggle')
    const formatMenu = page.locator('.mu-format-picker-container')
    const commentMenu = page.locator('.md-comment-add')
    const selectText = async() => {
      await page.locator('.editor-component .mu-paragraph-content').first().click()
      await page.keyboard.press('Home')
      for (let index = 0; index < 6; index++) await page.keyboard.press('ArrowRight')
      await page.keyboard.down('Shift')
      for (let index = 0; index < 4; index++) await page.keyboard.press('ArrowRight')
      await page.keyboard.up('Shift')
      await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('beta')
    }
    await expect(toggle).toHaveText('批注模式')
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await selectText()
    await expect(formatMenu).toBeVisible()
    await expect(commentMenu).toHaveCount(0)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(formatMenu).toBeHidden()
    await expect(commentMenu).toBeVisible()
    await selectText()
    await expect(formatMenu).toBeHidden()
    await expect(commentMenu).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('annotation-mode.png') })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await expect(commentMenu).toHaveCount(0)
    await selectText()
    await expect(formatMenu).toBeVisible()
    await expect(commentMenu).toHaveCount(0)
    expect(await readFile(filePath, 'utf8')).toBe(markdown)
    await expectNoRendererErrors(app)
  } finally {
    await closeApp(app)
  }
})
