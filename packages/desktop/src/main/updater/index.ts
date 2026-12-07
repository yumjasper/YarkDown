import path from 'path'
import { spawn } from 'child_process'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import fs from 'fs-extra'
import log from 'electron-log'
import { t } from '../i18n'
import { compareVersions, displayVersion, selectAsset, type ReleaseAsset } from './releaseUtils'
import { downloadReleaseAsset, fetchLatestRelease } from './githubRelease'

let checking = false
let downloading = false
let pendingAsset: ReleaseAsset | null = null
let pendingVersion = ''

const send = (win: BrowserWindow | null, channel: string, payload: unknown): void => {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload)
  }
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * Starts the downloaded installer as an independent process so it survives this
 * app quitting. `.dmg` and `.AppImage` are handed to the OS shell instead,
 * because only the setup executable can be spawned directly.
 */
const launchInstaller = async(filePath: string): Promise<string> => {
  const extension = path.extname(filePath).toLowerCase()
  if (extension === '.exe') {
    spawn(filePath, [], { detached: true, stdio: 'ignore' }).unref()
    return ''
  }
  if (extension === '.appimage') {
    await fs.chmod(filePath, 0o755)
  }
  return shell.openPath(filePath)
}

/**
 * Asks GitHub for the newest published release and reports whether this build
 * is behind. Every build type can run it, so portable and development copies
 * still discover a published version instead of hiding the menu entry.
 */
export const checkUpdates = (browserWindow: BrowserWindow | null): void => {
  if (checking || downloading) return
  checking = true
  // The macOS app menu reports no window while a doc window is still focused,
  // so fall back to whichever window can display the notification.
  const win = browserWindow ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null

  void (async() => {
    try {
      const release = await fetchLatestRelease()
      const current = app.getVersion()

      if (compareVersions(release.tag_name, current) <= 0) {
        send(win, 'mt::UPDATE_NOT_AVAILABLE', t('updater.notAvailable', { version: current }))
        return
      }

      const asset = selectAsset(
        release.assets ?? [],
        release.tag_name,
        process.platform,
        process.arch
      )
      if (!asset) {
        send(win, 'mt::UPDATE_ERROR', t('updater.assetMissing', { version: release.tag_name }))
        return
      }

      pendingAsset = asset
      pendingVersion = displayVersion(release.tag_name)
      send(
        win,
        'mt::UPDATE_AVAILABLE',
        t('updater.available', { version: pendingVersion, asset: asset.name })
      )
    } catch (error) {
      log.error('Update check failed:', error)
      send(win, 'mt::UPDATE_ERROR', t('updater.checkFailed', { message: errorMessage(error) }))
    } finally {
      checking = false
    }
  })()
}

const askToInstall = async(win: BrowserWindow | null, filePath: string): Promise<void> => {
  const options = {
    type: 'info' as const,
    buttons: [t('updater.installNow'), t('updater.installLater')],
    defaultId: 0,
    cancelId: 1,
    message: t('updater.installMessage', { version: pendingVersion }),
    detail: t('updater.installDetail', { path: filePath })
  }
  const { response } = win && !win.isDestroyed()
    ? await dialog.showMessageBox(win, options)
    : await dialog.showMessageBox(options)
  if (response !== 0) return

  const failure = await launchInstaller(filePath)
  if (failure) {
    log.error('Failed to start installer:', failure)
    send(win, 'mt::UPDATE_ERROR', t('updater.installFailed', { message: failure }))
    return
  }
  // The installer replaces files this process still holds open.
  app.quit()
}

const downloadAndInstall = async(win: BrowserWindow | null, asset: ReleaseAsset): Promise<void> => {
  const destination = path.join(app.getPath('temp'), 'yarktext-update', asset.name)
  try {
    let lastProgressAt = 0
    send(win, 'mt::UPDATE_DOWNLOAD_PROGRESS', { received: 0, total: asset.size ?? 0 })
    await downloadReleaseAsset(asset, destination, (received, total) => {
      if (win && !win.isDestroyed()) {
        win.setProgressBar(total > 0 ? Math.min(received / total, 1) : 2)
      }
      const now = Date.now()
      if (now - lastProgressAt >= 100 || (total > 0 && received >= total)) {
        lastProgressAt = now
        send(win, 'mt::UPDATE_DOWNLOAD_PROGRESS', { received, total })
      }
    })
    if (win && !win.isDestroyed()) win.setProgressBar(-1)
    send(win, 'mt::UPDATE_DOWNLOADED', t('updater.downloaded', { version: pendingVersion }))
    await askToInstall(win, destination)
  } catch (error) {
    log.error('Update download failed:', error)
    if (win && !win.isDestroyed()) win.setProgressBar(-1)
    send(win, 'mt::UPDATE_ERROR', t('updater.downloadFailed', { message: errorMessage(error) }))
  } finally {
    downloading = false
  }
}

let registered = false

/** Ties the renderer's replies to the GitHub release asset flow. */
export const registerUpdaterIpc = (): void => {
  if (registered) return
  registered = true

  ipcMain.on('mt::NEED_UPDATE', (event, { needUpdate }: { needUpdate: boolean }) => {
    if (!needUpdate || downloading) return
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!pendingAsset) {
      send(win, 'mt::UPDATE_ERROR', t('updater.noPending'))
      return
    }
    downloading = true
    void downloadAndInstall(win, pendingAsset)
  })

  ipcMain.on('mt::check-for-update', (event) => {
    checkUpdates(BrowserWindow.fromWebContents(event.sender))
  })
}
