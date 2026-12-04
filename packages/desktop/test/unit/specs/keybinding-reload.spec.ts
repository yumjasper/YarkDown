import { describe, it, expect, vi, afterEach } from 'vitest'
import os from 'os'
import path from 'path'
import fs from 'fs'

// Main-process slice: instantiate the real `Keybindings` against a temp config
// dir and a fake window, then verify that saving new user keybindings applies
// them live (re-registers shortcuts) rather than only persisting to disk.

const { register, unregister } = vi.hoisted(() => ({
  register: vi.fn(),
  unregister: vi.fn()
}))

vi.mock('electron', () => ({
  shell: { openPath: vi.fn(), openExternal: vi.fn() }
}))

vi.mock('@hfelix/electron-localshortcut', () => ({
  electronLocalshortcut: {
    register,
    unregister,
    setKeyboardLayout: vi.fn()
  },
  isValidElectronAccelerator: () => true
}))

vi.mock('main_renderer/keyboard', () => ({
  getKeyboardInfo: () => ({ layout: {}, keymap: {} }),
  keyboardLayoutMonitor: { addListener: vi.fn() }
}))

import Keybindings from 'main_renderer/keyboard/shortcutHandler'
import { setPdfEditor } from 'main_renderer/windows/editorMode'

type CommandManagerArg = ConstructorParameters<typeof Keybindings>[0]
type AppEnvironmentArg = ConstructorParameters<typeof Keybindings>[1]
type WinArg = Parameters<Keybindings['registerEditorKeyHandlers']>[0]

const tmpDirs: string[] = []

const makeKeybindings = () => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-keybindings-'))
  tmpDirs.push(userDataPath)
  const commandManager = {
    has: () => true,
    execute: vi.fn()
  } as unknown as CommandManagerArg
  const appEnvironment = {
    paths: { userDataPath },
    isDevMode: false
  } as unknown as AppEnvironmentArg
  return new Keybindings(commandManager, appEnvironment)
}

afterEach(() => {
  register.mockClear()
  unregister.mockClear()
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('Keybindings.setUserKeybindings live re-registration (#3681)', () => {
  it('re-registers shortcuts on open windows so changes apply without a restart', async() => {
    const kb = makeKeybindings()
    const win = { isDestroyed: () => false, webContents: { send: vi.fn() } } as unknown as WinArg
    register.mockClear()
    unregister.mockClear()

    const NEW_ACCEL = 'CmdOrCtrl+Alt+Shift+S'
    await kb.setUserKeybindings(new Map([['file.save', NEW_ACCEL]]), [win])

    // The active key map reflects the new binding immediately.
    expect(kb.getAccelerator('file.save')).toBe(NEW_ACCEL)
    // The changed accelerator is registered live on the open window.
    expect(register).toHaveBeenCalledWith(win, NEW_ACCEL, expect.any(Function))
    // The previously registered accelerators were torn down first.
    expect(unregister).toHaveBeenCalled()
  })

  it('preserves Markdown bindings when a PDF binding uses the same accelerator', async() => {
    const kb = makeKeybindings()
    await kb.setUserKeybindings(new Map([['pdf.actualSize', 'Ctrl+1']]))
    expect(kb.getAccelerator('paragraph.heading-1')).toBe('Ctrl+1')
    expect(kb.getAccelerator('pdf.actualSize')).toBe('Ctrl+1')
    expect(kb.getDefaultKeybindings().get('pdf.actualSize')).toBe('CmdOrCtrl+1')
    const win = { webContents: { send: vi.fn() } } as unknown as WinArg
    kb.registerEditorKeyHandlers(win)
    const callback = register.mock.calls.find(([, accelerator]) => accelerator === 'Ctrl+1')![2]
    setPdfEditor(win.webContents, true)
    callback()
    expect(win.webContents.send).toHaveBeenCalledWith('mt::pdf-shortcut', 'actualSize')
    expect(kb.commandManager.execute).not.toHaveBeenCalled()
    setPdfEditor(win.webContents, false)
    callback()
    expect(kb.commandManager.execute).toHaveBeenCalledWith('paragraph.heading-1', win)
  })

  it('does not fall back to Markdown find when the PDF shortcut is unbound', async() => {
    const kb = makeKeybindings()
    await kb.setUserKeybindings(new Map([['pdf.find', '']]))
    const win = { webContents: { send: vi.fn() } } as unknown as WinArg
    kb.registerEditorKeyHandlers(win)
    const callback = register.mock.calls.find(([, accelerator]) => accelerator === 'Ctrl+F')![2]
    setPdfEditor(win.webContents, true)
    expect(callback()).toBe(false)
    expect(kb.commandManager.execute).not.toHaveBeenCalled()
    setPdfEditor(win.webContents, false)
    callback()
    expect(kb.commandManager.execute).toHaveBeenCalledWith('edit.find', win)
  })

  it('skips destroyed windows', async() => {
    const kb = makeKeybindings()
    const win = { isDestroyed: () => true } as unknown as WinArg
    register.mockClear()

    await kb.setUserKeybindings(new Map([['file.save', 'CmdOrCtrl+Alt+Shift+S']]), [win])

    expect(register).not.toHaveBeenCalled()
  })
})
