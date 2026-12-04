import { describe, expect, it } from 'vitest'
import { compareVersions, isNewerVersion, selectAsset } from '../../../src/main/updater/releaseUtils'

describe('compareVersions', () => {
  it('orders by major, minor and patch', () => {
    expect(compareVersions('1.0.48', '1.0.47')).toBe(1)
    expect(compareVersions('1.0.47', '1.0.48')).toBe(-1)
    expect(compareVersions('1.2.0', '1.10.0')).toBe(-1)
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1)
  })

  it('treats a leading v and build metadata as equal', () => {
    expect(compareVersions('v1.0.48', '1.0.48')).toBe(0)
    expect(compareVersions('1.0.48+build.7', 'v1.0.48')).toBe(0)
  })

  it('ranks a release above its prerelease', () => {
    expect(compareVersions('1.0.48', '1.0.48-beta.1')).toBe(1)
    expect(compareVersions('1.0.48-beta.1', '1.0.48')).toBe(-1)
  })
})

describe('isNewerVersion', () => {
  it('only reports strictly newer versions', () => {
    expect(isNewerVersion('1.0.49', '1.0.48')).toBe(true)
    expect(isNewerVersion('1.0.48', '1.0.48')).toBe(false)
    expect(isNewerVersion('1.0.47', '1.0.48')).toBe(false)
  })
})

describe('selectAsset', () => {
  const assets = [
    { name: 'yarktext-win-x64-1.0.49-setup.exe', browser_download_url: 'a' },
    { name: 'yarktext-win-arm64-1.0.49-setup.exe', browser_download_url: 'b' },
    { name: 'yarktext-win-x64-1.0.49.zip', browser_download_url: 'c' },
    { name: 'yarktext-mac-arm64-1.0.49.dmg', browser_download_url: 'd' },
    { name: 'yarktext-linux-1.0.49.AppImage', browser_download_url: 'e' },
    { name: 'SHA256SUMS.txt', browser_download_url: 'f' }
  ]

  it('prefers the architecture-matched Windows installer', () => {
    expect(selectAsset(assets, 'v1.0.49', 'win32', 'x64')?.name).toBe(
      'yarktext-win-x64-1.0.49-setup.exe'
    )
    expect(selectAsset(assets, '1.0.49', 'win32', 'arm64')?.name).toBe(
      'yarktext-win-arm64-1.0.49-setup.exe'
    )
  })

  it('matches the macOS dmg and Linux AppImage', () => {
    expect(selectAsset(assets, 'v1.0.49', 'darwin', 'arm64')?.name).toBe(
      'yarktext-mac-arm64-1.0.49.dmg'
    )
    expect(selectAsset(assets, 'v1.0.49', 'linux', 'x64')?.name).toBe(
      'yarktext-linux-1.0.49.AppImage'
    )
  })

  it('does not match a longer version that merely starts with the same digits', () => {
    const older = [
      { name: 'yarktext-win-x64-1.0.4-setup.exe', browser_download_url: 'old' },
      { name: 'yarktext-win-x64-1.0.48-setup.exe', browser_download_url: 'new' }
    ]
    expect(selectAsset(older, 'v1.0.4', 'win32', 'x64')?.browser_download_url).toBe('old')
  })

  it('returns null when nothing fits the platform', () => {
    expect(selectAsset(assets, 'v1.0.49', 'freebsd', 'x64')).toBeNull()
  })
})