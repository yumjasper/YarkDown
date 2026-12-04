import { defineStore } from 'pinia'
import notice from '../services/notification'
import { t } from '../i18n'

export const useAutoUpdatesStore = defineStore('autoUpdates', () => {
  function LISTEN_FOR_UPDATE(): void {
    window.electron.ipcRenderer.on('mt::UPDATE_ERROR', (_e, message) => {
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
    window.electron.ipcRenderer.on('mt::UPDATE_DOWNLOADED', (_e, message) => {
      notice.notify({
        title: t('updater.downloadedTitle'),
        type: 'info',
        message: String(message ?? '')
      })
    })
    window.electron.ipcRenderer.on('mt::UPDATE_AVAILABLE', (_e, message) => {
      notice
        .notify({
          title: t('updater.availableTitle'),
          type: 'primary',
          message: String(message ?? ''),
          showConfirm: true
        })
        .then(() => {
          window.electron.ipcRenderer.send('mt::NEED_UPDATE', { needUpdate: true })
        })
        .catch(() => {
          window.electron.ipcRenderer.send('mt::NEED_UPDATE', { needUpdate: false })
        })
    })
  }

  return { LISTEN_FOR_UPDATE }
})
