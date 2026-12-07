import { expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'

const mocks = vi.hoisted(() => ({
  ipc: new Map<string, (...args: unknown[]) => void>(),
  send: vi.fn(),
  taskbar: vi.fn(),
  installer: vi.fn(async() => ({ response: 1 })),
  download: vi.fn(
    async(_asset: unknown, _path: string, progress: (received: number, total: number) => void) => {
      progress(50, 100)
      progress(100, 100)
      return '/tmp/setup.exe'
    }
  )
}))
const asset = {
  name: 'yarktext-setup.exe',
  size: 100,
  browser_download_url: 'https://example.com/setup.exe'
}
vi.mock('electron', () => ({
  app: { getVersion: () => '1.0.0', getPath: () => '/tmp' },
  BrowserWindow: {
    fromWebContents: () => ({
      isDestroyed: () => false,
      webContents: { send: mocks.send },
      setProgressBar: mocks.taskbar
    })
  },
  ipcMain: {
    on: (name: string, handler: (...args: unknown[]) => void) => mocks.ipc.set(name, handler)
  },
  dialog: { showMessageBox: mocks.installer },
  shell: { openPath: vi.fn() }
}))
vi.mock('electron-log', () => ({ default: { error: vi.fn() } }))
vi.mock('main_renderer/i18n', () => ({ t: (key: string) => key }))
vi.mock('main_renderer/updater/releaseUtils', () => ({
  compareVersions: () => 1,
  displayVersion: () => '9.9.9',
  selectAsset: () => asset
}))
vi.mock('main_renderer/updater/githubRelease', () => ({
  fetchLatestRelease: async() => ({ tag_name: 'v9.9.9', assets: [asset] }),
  downloadReleaseAsset: mocks.download
}))
import { checkUpdates, registerUpdaterIpc } from 'main_renderer/updater'

it('does not download until accepted and forwards initial, intermediate and final progress', async() => {
  registerUpdaterIpc()
  const win = {
    isDestroyed: () => false,
    webContents: { send: mocks.send }
  } as unknown as BrowserWindow
  checkUpdates(win)
  await vi.waitFor(() =>
    expect(mocks.send).toHaveBeenCalledWith('mt::UPDATE_AVAILABLE', 'updater.available')
  )
  const reply = mocks.ipc.get('mt::NEED_UPDATE')!
  reply({ sender: {} }, { needUpdate: false })
  expect(mocks.download).not.toHaveBeenCalled()
  reply({ sender: {} }, { needUpdate: true })
  await vi.waitFor(() => expect(mocks.installer).toHaveBeenCalledTimes(1))
  expect(mocks.download).toHaveBeenCalledTimes(1)
  expect(mocks.send).toHaveBeenCalledWith('mt::UPDATE_DOWNLOAD_PROGRESS', {
    received: 0,
    total: 100
  })
  expect(mocks.send).toHaveBeenCalledWith('mt::UPDATE_DOWNLOAD_PROGRESS', {
    received: 50,
    total: 100
  })
  expect(mocks.send).toHaveBeenCalledWith('mt::UPDATE_DOWNLOAD_PROGRESS', {
    received: 100,
    total: 100
  })
  expect(mocks.send).toHaveBeenCalledWith('mt::UPDATE_DOWNLOADED', 'updater.downloaded')
  expect(mocks.taskbar).toHaveBeenLastCalledWith(-1)
})
