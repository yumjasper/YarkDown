import type { BrowserWindow, MenuItemConstructorOptions } from 'electron'
import { pdfShortcuts } from '@shared/pdfShortcuts'
import type Keybindings from '../../keyboard/shortcutHandler'
import { t, getCurrentLanguage } from '../../i18n'
import { userSetting } from '../actions/marktext'

export const pdfActions = (keybindings: Keybindings): MenuItemConstructorOptions => ({
  id: 'pdfReadingMenu',
  label: 'PDF',
  submenu: [
    ...pdfShortcuts.map<MenuItemConstructorOptions>(([action, zh, en]) => ({
      id: `pdf.${action}`,
      label: getCurrentLanguage().startsWith('zh') ? zh : en,
      accelerator: keybindings.getAccelerator(`pdf.${action}`) || undefined,
      registerAccelerator: false,
      click: (_item, window) =>
        (window as BrowserWindow | undefined)?.webContents.send('mt::pdf-shortcut', action)
    })),
    { type: 'separator' },
    { label: t('preferences.keybindings.title'), click: () => userSetting() }
  ]
})
