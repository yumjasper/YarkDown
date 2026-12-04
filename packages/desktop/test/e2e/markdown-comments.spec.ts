import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { launchWithMarkdown, enterSourceMode, exitSourceMode, closeApp, expectNoRendererErrors } from './helpers'

const execute = promisify(execFile)
const cli = path.resolve(__dirname, '../../../..', 'skills/yarktext-md-comments/scripts/yarktext-comments.mjs')

test('Markdown question → Agent CLI answer → follow-up → resolve/reopen and source navigation', async() => {
  const doc = 'Alpha beta gamma\n\nDelta epsilon\n'
  const { app, page, filePath } = await launchWithMarkdown(doc, { suppressErrorDialog: true, preferences: { language: 'en' } })
  try {
    await enterSourceMode(page, app)
    await page.evaluate(() => {
      const element = document.querySelector('.source-code .CodeMirror') as Element & { CodeMirror: { setSelection(a: { line: number; ch: number }, b: { line: number; ch: number }): void; focus(): void } }
      element.CodeMirror.focus()
      element.CodeMirror.setSelection({ line: 0, ch: 6 }, { line: 0, ch: 10 })
    })
    await page.locator('.md-comments-toggle').click()
    const panel = page.locator('.md-comments')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.comment-compose blockquote')).toHaveText('beta')
    await panel.locator('.comment-compose textarea').fill('What does beta mean?')
    await panel.getByRole('button', { name: /Save comment|保存批注/, exact: true }).click()
    await expect(panel.locator('.comment-thread')).toHaveCount(1)
    const id = await panel.locator('.comment-thread').getAttribute('data-comment-id')
    if (!id) throw new Error('The saved comment is missing its ID')
    await execute(process.execPath, [cli, 'reply', '--file', filePath, '--id', id, '--body', 'Beta is the second Greek letter.\n\nAgent 回答。', '--author', 'Test Agent', '--request-id', 'e2e-reply'])
    await expect(panel.locator('.agent-reply .comment-body')).toContainText('Beta is the second Greek letter.', { timeout: 10000 })
    await panel.locator('.comment-followup textarea').fill('Give an example please.')
    await panel.locator('.comment-followup button').click()
    await expect(panel.locator('.comment-reply')).toHaveCount(2)
    await panel.getByRole('tab', { name: /Awaiting Agent|等待 Agent/ }).click()
    await expect(panel.locator('.comment-thread')).toHaveCount(1)
    await panel.getByRole('tab', { name: /^All|^全部/ }).click()
    await panel.getByRole('button', { name: /Copy for Agent|复制给 Agent/, exact: true }).click()
    const copied = await page.evaluate(() => window.electron.clipboard.readText())
    const context = JSON.parse(copied)
    expect(context.thread.location).toMatchObject({ line: 1, column: 7 })
    expect(context.replyArguments).toContain(id)
    await panel.getByRole('button', { name: /Resolve|解决/, exact: true }).click()
    await expect(panel.locator('.comment-meta').first()).toContainText(/Resolved|已解决/)
    await panel.getByRole('button', { name: /Reopen|重开/, exact: true }).click()
    await panel.locator('.comment-location').click()
    expect(await page.evaluate(() => {
      const element = document.querySelector('.source-code .CodeMirror') as Element & { CodeMirror: { getSelection(): string } }
      return element.CodeMirror.getSelection()
    })).toBe('beta')
    await exitSourceMode(page, app)
    await panel.locator('.comment-location').click()
    await expect(panel).toBeVisible()
    await expect(page.locator('.editor-component')).toBeVisible()
    await panel.locator('input[type="search"]').fill('Give an example')
    await expect(panel.locator('.comment-thread')).toHaveCount(1)
    await panel.locator('input[type="search"]').fill('does-not-exist')
    await expect(panel.locator('.comment-thread')).toHaveCount(0)
    await panel.locator('input[type="search"]').fill('')
    await page.screenshot({ path: test.info().outputPath('markdown-comments.png') })
    expect(await readFile(filePath, 'utf8')).toBe(doc)
    await expectNoRendererErrors(app)
  } finally { await closeApp(app) }
})

test('Rendered editor selection creates a comment without changing the Markdown', async() => {
  const doc = 'Alpha beta gamma\n\nDelta epsilon\n'
  const { app, page, filePath } = await launchWithMarkdown(doc, { suppressErrorDialog: true, preferences: { language: 'en' } })
  try {
    const paragraph = page.locator('.editor-component .mu-paragraph-content').first()
    await paragraph.click()
    await page.keyboard.press('Home')
    for (let index = 0; index < 6; index++) await page.keyboard.press('ArrowRight')
    await page.keyboard.down('Shift')
    for (let index = 0; index < 4; index++) await page.keyboard.press('ArrowRight')
    await page.keyboard.up('Shift')
    await page.locator('.md-comments-toggle').click()
    const panel = page.locator('.md-comments')
    await expect(panel.locator('.comment-compose blockquote')).toHaveText('beta')
    await panel.locator('.comment-compose textarea').fill('Rendered mode question')
    await panel.getByRole('button', { name: /Save comment|保存批注/, exact: true }).click()
    await expect(panel.locator('.comment-thread')).toHaveCount(1)
    expect(await readFile(filePath, 'utf8')).toBe(doc)
    await expectNoRendererErrors(app)
  } finally { await closeApp(app) }
})

// The Word-style surface: the comment must be anchored on the document text
// itself, not only listed in the side panel. This exercises the full loop —
// select text, use the floating entry, then read and reply from the bubble
// that lives next to the highlight.
test('In-document comment highlight, badge and bubble follow-up', async() => {
  const doc = 'Alpha beta gamma\n\nDelta epsilon\n'
  const { app, page, filePath } = await launchWithMarkdown(doc, { suppressErrorDialog: true, preferences: { language: 'en' } })
  try {
    const paragraph = page.locator('.editor-component .mu-paragraph-content').first()
    await paragraph.click()
    await page.keyboard.press('Home')
    for (let index = 0; index < 6; index++) await page.keyboard.press('ArrowRight')
    await page.keyboard.down('Shift')
    for (let index = 0; index < 4; index++) await page.keyboard.press('ArrowRight')
    await page.keyboard.up('Shift')

    await page.locator('.annotation-mode-toggle').click()
    const addEntry = page.locator('.md-comment-add')
    await expect(addEntry).toBeVisible()
    await addEntry.click()

    const panel = page.locator('.md-comments')
    await expect(panel.locator('.comment-compose blockquote')).toHaveText('beta')
    await panel.locator('.comment-compose textarea').fill('Why beta?')
    await panel.getByRole('button', { name: /Save comment|保存批注/, exact: true }).click()
    await expect(panel.locator('.comment-thread')).toHaveCount(1)

    const highlight = page.locator('.md-comment-overlay .md-comment-highlight')
    await expect(highlight).toHaveCount(1, { timeout: 10000 })
    const badge = page.locator('.md-comment-badge')
    await expect(badge).toHaveCount(1)
    await expect(badge).toHaveText('1')

    // Hovering the card in the side panel must light up the same text in the document.
    await panel.locator('.comment-thread').hover()
    await expect(page.locator('.md-comment-overlay .md-comment-highlight.active')).toHaveCount(1)
    await page.mouse.move(0, 0)
    await expect(page.locator('.md-comment-overlay .md-comment-highlight.active')).toHaveCount(0)

    // The highlight must sit on the quoted line, not at the document origin.
    const geometry = await page.evaluate(() => {
      const line = document.querySelector('.editor-component .mu-paragraph-content') as HTMLElement
      const mark = document.querySelector('.md-comment-overlay .md-comment-highlight') as HTMLElement
      return {
        lineTop: line.getBoundingClientRect().top,
        markTop: mark.getBoundingClientRect().top,
        markWidth: mark.getBoundingClientRect().width
      }
    })
    expect(Math.abs(geometry.markTop - geometry.lineTop)).toBeLessThan(24)
    expect(geometry.markWidth).toBeGreaterThan(8)

    await badge.click()
    const bubble = page.locator('.md-comment-bubble')
    await expect(bubble).toBeVisible()
    await expect(bubble.locator('blockquote')).toHaveText('beta')
    await expect(bubble.locator('.md-comment-bubble-body')).toHaveText('Why beta?')

    await bubble.locator('textarea').fill('And what about gamma?')
    await bubble.getByRole('button', { name: /^Ask$|^追问$/, exact: true }).click()
    await expect(panel.locator('.comment-reply')).toHaveCount(1)
    await expect(panel.locator('.comment-reply .comment-body')).toHaveText('And what about gamma?')

    // Resolving from the bubble must clear the in-document anchor.
    await bubble.getByRole('button', { name: /^Resolve$|^解决$/, exact: true }).click()
    await expect(page.locator('.md-comment-badge')).toHaveCount(0)
    await expect(panel.locator('.comment-meta').first()).toContainText(/Resolved|已解决/)

    expect(await readFile(filePath, 'utf8')).toBe(doc)
    await expectNoRendererErrors(app)
  } finally { await closeApp(app) }
})
