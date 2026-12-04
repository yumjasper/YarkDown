import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { sendIpcToRenderer, clickMenuById, closeApp, enterSourceMode, exitSourceMode, getMarkdownContent, launchWithMarkdown, expectNoRendererErrors } from './helpers'

const markdown = '# AI 对话笔记\n\n::: question\n请解释 **Markdown** 的用途。\n:::\n\n::: answer\n## 回答\n\nMarkdown 可以整理知识。\n\n- **标题**明确结构\n- `代码`保留细节\n\n```js\nconsole.log("Hello")\n```\n:::\n\n后续笔记\n'

test('AI conversation layout, Markdown paste, insert, source round trip and save', async() => {
  test.setTimeout(90000)
  const { app, page, filePath } = await launchWithMarkdown(markdown, { suppressErrorDialog: true, preferences: { language: 'zh-CN' } })
  try {
    const editor = page.locator('.editor-component .mu-container')
    const question = editor.locator('.mu-ai-message-user').first()
    const answer = editor.locator('.mu-ai-message-assistant').first()
    await expect(question).toContainText('请解释')
    await expect(answer).toContainText('Markdown 可以整理知识')
    await expect(question.locator('strong')).toContainText('Markdown')
    await expect(answer.locator('.mu-code-block')).toContainText('console.log')
    const geometry = await question.evaluate(element => {
      const root = element.closest('.mu-container')!
      const answer = root.querySelector('.mu-ai-message-assistant')!
      return { question: element.getBoundingClientRect().toJSON(), answer: answer.getBoundingClientRect().toJSON(), radius: getComputedStyle(element).borderTopLeftRadius, answerRadius: getComputedStyle(answer).borderTopLeftRadius }
    })
    expect(geometry.question.width).toBeLessThan(geometry.answer.width * 0.9)
    expect(geometry.question.x).toBeGreaterThan(geometry.answer.x)
    expect(Math.abs(geometry.question.right - geometry.answer.right)).toBeLessThan(2)
    expect(parseFloat(geometry.radius)).toBeGreaterThan(12)
    expect(geometry.answerRadius).toBe('0px')
    await page.screenshot({ path: test.info().outputPath('ai-conversation-light.png') })
    await expectNoRendererErrors(app)

    await editor.locator('.mu-paragraph-content').filter({ hasText: '后续笔记' }).click()
    await clickMenuById(app, 'aiConversationMenuItem')
    await expect(editor.locator('.mu-ai-message-user')).toHaveCount(2)
    await expect(editor.locator('.mu-ai-message-assistant')).toHaveCount(2)
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain('在这里粘贴提问内容')
    await app.evaluate(({ clipboard }) => clipboard.writeText('追问：**举个例子**。\n\n- 第一项\n- 第二项'))
    await page.keyboard.press('Control+v')
    const followup = editor.locator('.mu-ai-message-user').last()
    await expect(followup).toContainText('追问')
    await expect(followup.locator('strong')).toHaveText('举个例子')
    await expect(followup.locator('.mu-bullet-list')).toHaveCount(1)
    await expect(followup).not.toContainText('在这里粘贴提问内容')

    const normalized = await getMarkdownContent(page, app)
    expect(normalized.match(/^::: question$/gm)).toHaveLength(2)
    expect(normalized.match(/^::: answer$/gm)).toHaveLength(2)
    expect(normalized).toContain('追问：**举个例子**')
    await page.locator('.editor-component .mu-ai-message-user').last().locator('.mu-paragraph-content').first().click()
    await sendIpcToRenderer(app, 'mt::editor-ask-file-save')
    await expect.poll(() => readFile(filePath, 'utf8')).toBe(normalized)
    await enterSourceMode(page, app)
    await expect.poll(() => page.evaluate(() => {
      const element = document.querySelector('.source-code .CodeMirror') as Element & { CodeMirror: { getValue(): string } }
      return element.CodeMirror.getValue()
    })).toBe(normalized)
    await exitSourceMode(page, app)
    await expect(editor.locator('.mu-ai-message')).toHaveCount(4)

    await page.evaluate(() => {
      const root = document.querySelector('.editor-component .mu-container') as HTMLElement
      root.style.setProperty('--editor-bg-color', '#20242b')
      root.style.setProperty('--editor-color', '#e8ecf1')
      root.style.setProperty('--editor-color-04', '#2c323c')
      root.style.setProperty('--editor-color-10', '#49515d')
      root.style.backgroundColor = 'var(--editor-bg-color)'
    })
    await expect(question).toHaveCSS('background-color', 'rgb(44, 50, 60)')
    await expect(answer).toHaveCSS('color', 'rgb(232, 236, 241)')
    await page.screenshot({ path: test.info().outputPath('ai-conversation-dark.png') })
    await expectNoRendererErrors(app)
  } finally {
    await closeApp(app)
  }
})

test('slash insertion is undoable and redoable', async() => {
  const { app, page } = await launchWithMarkdown('', { suppressErrorDialog: true })
  try {
    const content = page.locator('.editor-component .mu-paragraph-content').first()
    await content.click()
    await page.keyboard.type('/AI')
    const item = page.locator('.mu-quick-insert [data-label="ai-conversation"]')
    await expect(item).toBeVisible()
    await item.click()
    await expect(page.locator('.editor-component .mu-ai-message')).toHaveCount(2)
    await sendIpcToRenderer(app, 'mt::editor-edit-action', 'undo')
    await expect(page.locator('.editor-component .mu-ai-message')).toHaveCount(0)
    await sendIpcToRenderer(app, 'mt::editor-edit-action', 'redo')
    await expect(page.locator('.editor-component .mu-ai-message')).toHaveCount(2)
    await expectNoRendererErrors(app)
  } finally {
    await closeApp(app)
  }
})
