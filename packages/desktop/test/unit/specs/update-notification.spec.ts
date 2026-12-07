import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const handlers = new Map<string, (...args: unknown[]) => void>()
const send = vi.fn()
vi.mock('@/i18n', () => ({ t: (key: string) => key }))
vi.mock('@/util', () => ({ getUniqueId: () => crypto.randomUUID() }))
vi.mock('@/util/dompurify', () => ({
  sanitize: (text: string) => text,
  EXPORT_DOMPURIFY_CONFIG: {}
}))
import notice from '@/services/notification'
import { useAutoUpdatesStore } from '@/store/autoUpdates'

const emit = (channel: string, payload: unknown): void => {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`Missing handler: ${channel}`)
  handler({}, payload)
}
const flush = async(): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
}

describe('update confirmation and download progress', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    handlers.clear()
    send.mockClear()
    vi.stubGlobal('electron', undefined)
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: {
        ipcRenderer: {
          on: (channel: string, handler: (...args: unknown[]) => void) =>
            handlers.set(channel, handler),
          send
        }
      }
    })
    useAutoUpdatesStore().LISTEN_FOR_UPDATE()
  })
  afterEach(() => {
    notice.clear()
    vi.runOnlyPendingTimers()
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it('waits for an explicit choice and cancels without downloading', async() => {
    emit('mt::UPDATE_AVAILABLE', 'YarkText 9.9.9')
    expect(document.querySelector('.confirm')?.textContent).toBe('updater.agreeUpgrade')
    expect(document.querySelector('.cancel')?.textContent).toBe('common.cancel')
    vi.advanceTimersByTime(60000)
    expect(document.querySelector('.mt-confirm')).not.toBeNull()
    expect(send).not.toHaveBeenCalled()
    document.querySelector<HTMLButtonElement>('.cancel')?.click()
    await flush()
    expect(send).toHaveBeenCalledExactlyOnceWith('mt::NEED_UPDATE', { needUpdate: false })
    expect(document.querySelector('progress')?.parentElement?.hidden).toBe(true)
  })
  it('downloads only after agreeing and updates one persistent progress bar', async() => {
    emit('mt::UPDATE_AVAILABLE', 'YarkText 9.9.9')
    document.querySelector<HTMLButtonElement>('.confirm')?.click()
    await flush()
    vi.advanceTimersByTime(100)
    expect(send).toHaveBeenCalledExactlyOnceWith('mt::NEED_UPDATE', { needUpdate: true })
    const progress = document.querySelector('progress')
    expect(progress?.hasAttribute('value')).toBe(false)
    emit('mt::UPDATE_DOWNLOAD_PROGRESS', { received: 5242880, total: 10485760 })
    expect(progress?.value).toBe(50)
    expect(document.querySelector('.progress-label')?.textContent).toBe('50.0% · 5.0 MB / 10.0 MB')
    vi.advanceTimersByTime(60000)
    expect(document.querySelectorAll('progress')).toHaveLength(1)
    emit('mt::UPDATE_DOWNLOADED', 'Downloaded')
    vi.advanceTimersByTime(100)
    expect(document.querySelector('.notice-progress:not([hidden])')).toBeNull()
    expect(document.body.textContent).toContain('Downloaded')
  })
  it('removes download progress when the download fails', () => {
    emit('mt::UPDATE_DOWNLOAD_PROGRESS', { received: 100, total: 200 })
    emit('mt::UPDATE_ERROR', 'Network failed')
    vi.advanceTimersByTime(100)
    expect(document.querySelector('.notice-progress:not([hidden])')).toBeNull()
    expect(document.body.textContent).toContain('Network failed')
  })
})
