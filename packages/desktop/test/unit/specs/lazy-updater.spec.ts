import { expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'

const mocks = vi.hoisted(() => ({
  ipc: new Map<string, (...args: unknown[]) => void>(),
  send: vi.fn(),
  latest: vi.fn(async() => ({
    tag_name: 'v9.9.9',
    html_url: 'https://github.com/yumjasper/YarkDown/releases/tag/v9.9.9',
    assets: [
      {
        name: 'yarktext-win-x64-9.9.9-setup.exe',
        browser_download_url: 'https://example.com/setup.exe'
      }
    ]
  }))
}))

vi.mock('electron', () => ({
  app: { getVersion: () => '1.0.0' },
  BrowserWindow: { fromWebContents: () => ({ isDestroyed: () => false, webContents: { send: mocks.send } }) },
  ipcMain: {
    on: (name: string, handler: (...args: unknown[]) => void) => mocks.ipc.set(name, handler)
  },
  dialog: { showMessageBox: vi.fn() },
  shell: { openPath: vi.fn() }
}))
vi.mock('electron-log', () => ({ default: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }))
vi.mock('../../../src/main/i18n', () => ({ t: (key: string) => key }))
vi.mock('../../../src/main/updater/githubRelease', () => ({
  fetchLatestRelease: mocks.latest,
  downloadReleaseAsset: vi.fn()
}))

import { checkUpdates, registerUpdaterIpc } from '../../../src/main/updater'

it('reports a newer GitHub release to the renderer', async() => {
  registerUpdaterIpc()
  const win = { isDestroyed: () => false, webContents: { send: mocks.send } } as unknown as BrowserWindow
  checkUpdates(win)
  await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1))
  expect(mocks.send).toHaveBeenCalledWith('mt::UPDATE_AVAILABLE', 'updater.available')
  expect(mocks.latest).toHaveBeenCalledTimes(1)
})

it('ignores a duplicate check while the first one is in flight', () => {
  const win = { isDestroyed: () => false, webContents: { send: mocks.send } } as unknown as BrowserWindow
  mocks.send.mockClear()
  mocks.latest.mockClear()
  checkUpdates(win)
  checkUpdates(win)
  expect(mocks.latest).toHaveBeenCalledTimes(1)
})
