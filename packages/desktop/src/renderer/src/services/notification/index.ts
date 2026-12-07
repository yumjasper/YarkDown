import template from './index.html?raw'
import { getUniqueId } from '../../util'
import { sanitize, EXPORT_DOMPURIFY_CONFIG } from '../../util/dompurify'
import './index.css'
import { t } from '../../i18n'

export type NotificationType = 'primary' | 'error' | 'warning' | 'info'

const BASE_Z_INDEX = 10100

const INON_HASH: Record<NotificationType, string> = {
  primary: 'icon-message',
  error: 'icon-error',
  warning: 'icon-warn',
  info: 'icon-info'
}
const TYPE_HASH: Record<NotificationType, string> = {
  primary: 'mt-primary',
  error: 'mt-error',
  warning: 'mt-warn',
  info: 'mt-info'
}

const fillTemplate = (type: NotificationType, title: string, message: string): string => {
  return template
    .replace(/\{\{icon\}\}/, INON_HASH[type])
    .replace(/\{\{title\}\}/, sanitize(title, EXPORT_DOMPURIFY_CONFIG))
    .replace(/\{\{message\}\}/, sanitize(message, EXPORT_DOMPURIFY_CONFIG))
}

export interface NotifyOptions {
  time?: number
  title?: string
  message?: string
  type?: NotificationType
  showConfirm?: boolean
  confirmLabel?: string
  cancelLabel?: string
  showClose?: boolean
  progress?: number | null
  progressLabel?: string
}

export interface NotificationHandle extends Promise<void> {
  updateProgress(value: number | null, label: string): void
  close(): void
}

interface NoticeCacheEntry {
  remove: () => void
}

interface NotificationService {
  name: string
  noticeCache: Record<string, NoticeCacheEntry>
  clear(): void
  notify(opts: NotifyOptions): NotificationHandle
}

const notification: NotificationService = {
  name: 'notify',
  noticeCache: {} as Record<string, NoticeCacheEntry>,
  clear() {
    Object.keys(this.noticeCache).forEach((key) => {
      this.noticeCache[key].remove()
    })
  },
  notify({
    time = 10000,
    title = '',
    message = '',
    type = 'primary', // primary, error, warning or info
    showConfirm = false,
    confirmLabel = t('common.ok'),
    cancelLabel = t('common.cancel'),
    showClose = true,
    progress,
    progressLabel = ''
  }: NotifyOptions): NotificationHandle {
    let rs: (() => void) | undefined
    let rj: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout> | null = null
    const id = getUniqueId()

    const fragment = document.createElement('div')
    fragment.innerHTML = fillTemplate(type, title, message)

    const noticeContainer = fragment.querySelector('.mt-notification') as HTMLElement
    const bgNotice = noticeContainer.querySelector('.notice-bg') as HTMLElement
    const contentContainer = noticeContainer.querySelector('.content') as HTMLElement
    const fluent = noticeContainer.querySelector('.fluent') as HTMLElement
    const close = noticeContainer.querySelector('.close') as HTMLElement
    const cancel = noticeContainer.querySelector('.cancel') as HTMLButtonElement
    const actions = noticeContainer.querySelector('.notice-actions') as HTMLElement
    const progressContainer = noticeContainer.querySelector('.notice-progress') as HTMLElement
    const progressBar = progressContainer.querySelector('progress') as HTMLProgressElement
    const progressText = progressContainer.querySelector('.progress-label') as HTMLElement
    close.style.display = showClose ? '' : 'none'
    const updateProgress = (value: number | null, label: string): void => {
      progressContainer.hidden = false
      if (value === null) progressBar.removeAttribute('value')
      else progressBar.value = Math.max(0, Math.min(100, value))
      progressBar.setAttribute('aria-label', title)
      progressText.textContent = label
    }
    if (progress !== undefined) updateProgress(progress, progressLabel)
    const { offsetHeight } = noticeContainer
    let target: HTMLElement = noticeContainer

    if (showConfirm) {
      noticeContainer.classList.add('mt-confirm')
      target = noticeContainer.querySelector('.confirm') as HTMLElement
      target.textContent = confirmLabel
      cancel.textContent = cancelLabel
      actions.hidden = false
    }

    noticeContainer.classList.add(TYPE_HASH[type])
    contentContainer.classList.add(TYPE_HASH[type])
    bgNotice.classList.add(TYPE_HASH[type])

    fluent.style.height = offsetHeight * 2 + 'px'
    fluent.style.width = offsetHeight * 2 + 'px'

    const setCloseTimer = (): void => {
      if (typeof time === 'number' && time > 0) {
        timer = setTimeout(() => {
          remove()
        }, time)
      }
    }

    const mousemoveHandler = (event: MouseEvent): void => {
      const { left, top } = noticeContainer.getBoundingClientRect()
      const x = event.pageX
      const y = event.pageY
      fluent.style.left = x - left + 'px'
      fluent.style.top = y - top + 'px'
      fluent.style.opacity = '1'
      fluent.style.height = noticeContainer.offsetHeight * 2 + 'px'
      fluent.style.width = noticeContainer.offsetHeight * 2 + 'px'

      if (timer) clearTimeout(timer)
    }

    const mouseleaveHandler = (_event: MouseEvent): void => {
      fluent.style.opacity = '0'
      fluent.style.height = noticeContainer.offsetHeight * 4 + 'px'
      fluent.style.width = noticeContainer.offsetHeight * 4 + 'px'

      if (timer) clearTimeout(timer)
      setCloseTimer()
    }

    const clickHandler = (event: MouseEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      remove()
      if (rs) rs()
    }

    const closeHandler = (event: MouseEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      remove()
      if (showConfirm) rj?.()
      else rs?.()
    }

    // Newest on top, and the whole stack above every overlay in the app — a
    // notification is the only channel for reporting a failure. Keep in step
    // with `.mt-notification` in index.css.
    const rePositionNotices = (): void => {
      const notices = document.querySelectorAll('.mt-notification')
      let i
      let hx = 0
      const len = notices.length
      for (i = 0; i < len; i++) {
        const el = notices[i] as HTMLElement
        el.style.transform = `translate(0, -${hx}px)`
        el.style.zIndex = String(BASE_Z_INDEX - i)
        hx += el.offsetHeight + 10
      }
    }

    let removed = false
    const remove = (): void => {
      if (removed) return
      removed = true
      if (timer) clearTimeout(timer)
      fluent.style.filter = 'blur(10px)'
      fluent.style.opacity = '0'
      fluent.style.height = noticeContainer.offsetHeight * 5 + 'px'
      fluent.style.width = noticeContainer.offsetHeight * 5 + 'px'

      noticeContainer.style.opacity = '0'
      noticeContainer.style.right = '-400px'

      setTimeout(() => {
        noticeContainer.removeEventListener('mousemove', mousemoveHandler)
        noticeContainer.removeEventListener('mouseleave', mouseleaveHandler)
        target.removeEventListener('click', clickHandler)
        close.removeEventListener('click', closeHandler)
        cancel.removeEventListener('click', closeHandler)
        noticeContainer.remove()
        rePositionNotices()
        if (notification.noticeCache[id]) {
          delete notification.noticeCache[id]
        }
      }, 100)
    }

    notification.noticeCache[id] = { remove }

    noticeContainer.addEventListener('mousemove', mousemoveHandler)
    noticeContainer.addEventListener('mouseleave', mouseleaveHandler)
    if (showConfirm || progress === undefined) target.addEventListener('click', clickHandler)
    close.addEventListener('click', closeHandler)
    cancel.addEventListener('click', closeHandler)

    setTimeout(() => {
      bgNotice.style.width = noticeContainer.offsetWidth * 3.5 + 'px'
      bgNotice.style.height = noticeContainer.offsetWidth * 3.5 + 'px'
      rePositionNotices()
    }, 50)

    setCloseTimer()

    document.body.prepend(noticeContainer, document.body.firstChild as Node)

    return Object.assign(
      new Promise<void>((resolve, reject) => {
        rs = resolve
        rj = reject
      }),
      {
        updateProgress,
        close: () => {
          remove()
          rs?.()
        }
      }
    )
  }
}

export default notification
