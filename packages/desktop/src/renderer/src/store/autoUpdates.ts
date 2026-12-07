import { defineStore } from 'pinia'
import notice, { type NotificationHandle } from '../services/notification'
import { t } from '../i18n'

export const useAutoUpdatesStore = defineStore('autoUpdates', () => {
  let downloadNotice: NotificationHandle | null = null
  let confirmation: NotificationHandle | null = null
  let listening = false

  const closeDownloadNotice = (): void => {
    downloadNotice?.close()
    downloadNotice = null
  }

  const showDownloadProgress = (received: number, total: number): void => {
    const percent = total > 0 ? Math.min(100, (received / total) * 100) : null
    const downloaded = `${(received / 1024 / 1024).toFixed(1)} MB`
    const label =
      percent === null
        ? downloaded
        : `${percent.toFixed(1)}% · ${downloaded} / ${(total / 1024 / 1024).toFixed(1)} MB`
    if (!downloadNotice) {
      downloadNotice = notice.notify({
        title: t('updater.downloadingTitle'),
        type: 'primary',
        time: 0,
        showClose: false,
        progress: percent,
        progressLabel: label
      })
    } else {
      downloadNotice.updateProgress(percent, label)
    }
  }

  function LISTEN_FOR_UPDATE(): void {
    if (listening) return
    listening = true
    window.electron.ipcRenderer.on('mt::UPDATE_ERROR', (_e, message) => {
      closeDownloadNotice()
      notice.notify({
        title: t('updater.errorTitle'),
        type: 'error',
        time: 10000,
        message: String(message ?? '')
      })
    })
    window.electron.ipcRenderer.on('mt::UPDATE_NOT_AVAILABLE', (_e, message) => {
      notice.notify({
        title: t('updater.notAvailableTitle'),
        type: 'primary',
        message: String(message ?? '')
      })
    })
    window.electron.ipcRenderer.on('mt::UPDATE_DOWNLOAD_PROGRESS', (_e, { received, total }) => {
      showDownloadProgress(received, total)
    })
    window.electron.ipcRenderer.on('mt::UPDATE_DOWNLOADED', (_e, message) => {
      closeDownloadNotice()
      notice.notify({
        title: t('updater.downloadedTitle'),
        type: 'info',
        message: String(message ?? '')
      })
    })
    window.electron.ipcRenderer.on('mt::UPDATE_AVAILABLE', (_e, message) => {
      if (confirmation || downloadNotice) return
      confirmation = notice.notify({
        title: t('updater.availableTitle'),
        type: 'primary',
        time: 0,
        message: String(message ?? ''),
        showConfirm: true,
        showClose: false,
        confirmLabel: t('updater.agreeUpgrade'),
        cancelLabel: t('common.cancel')
      })
      void confirmation
        .then(
          () => {
            showDownloadProgress(0, 0)
            window.electron.ipcRenderer.send('mt::NEED_UPDATE', { needUpdate: true })
          },
          () => {
            window.electron.ipcRenderer.send('mt::NEED_UPDATE', { needUpdate: false })
          }
        )
        .finally(() => {
          confirmation = null
        })
    })
  }

  return { LISTEN_FOR_UPDATE }
})
