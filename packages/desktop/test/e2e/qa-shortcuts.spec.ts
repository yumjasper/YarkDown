import { test, expect } from '@playwright/test'
import { clickMenuById, closeApp, getMarkdownContent, launchWithMarkdown, sendIpcToRenderer, expectNoRendererErrors } from './helpers'

test('Q and A insert separate editable messages with Alt shortcuts', async() => {
  const { app, page } = await launchWithMarkdown('', { suppressErrorDialog: true })
  try {
    await page.locator('.editor-component .mu-paragraph-content').first().click()
    expect(await app.evaluate(({ Menu }) => [
      Menu.getApplicationMenu()!.getMenuItemById('aiQuestionMenuItem')!.accelerator,
      Menu.getApplicationMenu()!.getMenuItemById('aiAnswerMenuItem')!.accelerator
    ])).toEqual(['Alt+Q', 'Alt+A'])
    await clickMenuById(app, 'aiQuestionMenuItem')
    await expect(page.locator('.editor-component .mu-ai-message-user')).toHaveCount(1)
    await expect(page.locator('.editor-component .mu-ai-message-assistant')).toHaveCount(0)
    await page.keyboard.type('Question')
    await clickMenuById(app, 'aiAnswerMenuItem')
    await expect(page.locator('.editor-component .mu-ai-message-user')).toHaveCount(1)
    await expect(page.locator('.editor-component .mu-ai-message-assistant')).toHaveCount(1)
    await page.keyboard.type('Answer')
    const markdown = await getMarkdownContent(page, app)
    expect(markdown).toContain('::: question\nQuestion\n:::')
    expect(markdown).toContain('::: answer\nAnswer\n:::')
    await sendIpcToRenderer(app, 'mt::editor-edit-action', 'undo')
    await expectNoRendererErrors(app)
  } finally {
    await closeApp(app)
  }
})
