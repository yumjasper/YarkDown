import { shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import * as actions from '../actions/help'
import { checkUpdates } from '../../updater'
import { t } from '../../i18n'

export default function(): MenuItemConstructorOptions {
  const submenu: MenuItemConstructorOptions[] = [
    {
      label: t('menu.help.checkUpdates'),
      click(_menuItem, browserWindow) {
        checkUpdates((browserWindow as BrowserWindow | undefined) ?? null)
      }
    },
    {
      label: t('menu.help.changelog'),
      click() {
        shell.openExternal('https://github.com/yumjasper/YarkDown/releases')
      }
    },
    {
      type: 'separator'
    },
    {
      label: t('menu.help.markdownReference'),
      click() {
        shell.openExternal('https://github.com/yumjasper/YarkDown/blob/main/README.md')
      }
    },
    {
      label: t('menu.help.followUs'),
      click() {
        shell.openExternal('https://github.com/yumjasper')
      }
    },
    {
      label: t('menu.help.support'),
      click() {
        shell.openExternal('https://github.com/sponsors/yumjasper')
      }
    },
    {
      type: 'separator'
    },
    {
      label: t('menu.help.askQuestion'),
      click() {
        shell.openExternal('https://github.com/yumjasper/YarkDown/issues')
      }
    },
    {
      label: t('menu.help.reportBug'),
      click() {
        shell.openExternal(
          'https://github.com/yumjasper/YarkDown/issues/new?template=bug_report.yml'
        )
      }
    },
    {
      label: t('menu.help.viewSource'),
      click() {
        shell.openExternal('https://github.com/yumjasper/YarkDown')
      }
    },
    {
      type: 'separator'
    },
    {
      label: t('menu.help.license'),
      click() {
        shell.openExternal('https://github.com/yumjasper/YarkDown/blob/main/LICENSE')
      }
    }
  ]

  if (process.platform !== 'darwin') {
    submenu.push(
      {
        type: 'separator'
      },
      {
        label: t('menu.help.about'),
        click(_menuItem, browserWindow) {
          actions.showAboutDialog(browserWindow as BrowserWindow | undefined)
        }
      }
    )
  }
  return {
    label: t('menu.help.help'),
    role: 'help',
    submenu
  }
}
