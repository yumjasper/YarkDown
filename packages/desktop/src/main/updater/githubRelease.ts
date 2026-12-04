import { net } from 'electron'
import { createWriteStream } from 'fs'
import fs from 'fs-extra'
import path from 'path'
import { GITHUB_REPO_URL } from '../config'
import type { GitHubRelease, ReleaseAsset } from './releaseUtils'

/**
 * `releases/latest` skips drafts and prereleases, which is what a shipped build
 * should offer. Deriving the API path from GITHUB_REPO_URL keeps owner/repo
 * defined in a single place.
 */
const repoPath = new URL(GITHUB_REPO_URL).pathname.replace(/^\/+/, '')
const LATEST_RELEASE_API = `https://api.github.com/repos/${repoPath}/releases/latest`
const REQUEST_TIMEOUT_MS = 30_000
const DOWNLOAD_IDLE_TIMEOUT_MS = 120_000

/** Reads the newest published release; throws with a readable reason. */
export const fetchLatestRelease = async(): Promise<GitHubRelease> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await net.fetch(LATEST_RELEASE_API, {
      signal: controller.signal,
      redirect: 'follow',
      credentials: 'omit',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'YarkText'
      }
    })
    if (!response.ok) {
      throw new Error(`GitHub API responded with HTTP ${response.status}`)
    }
    return (await response.json()) as GitHubRelease
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Streams a release asset to `destination` and reports progress. Unlike the API
 * call, downloads must follow redirects: assets are served from a CDN host.
 * The timeout guards against a stalled connection, not total duration, so a
 * large installer on a slow link is not cut off mid-transfer.
 */
export const downloadReleaseAsset = async(
  asset: ReleaseAsset,
  destination: string,
  onProgress?: (received: number, total: number) => void
): Promise<string> => {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | null = null
  const armIdleTimeout = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), DOWNLOAD_IDLE_TIMEOUT_MS)
  }

  armIdleTimeout()
  try {
    const response = await net.fetch(asset.browser_download_url, {
      signal: controller.signal,
      redirect: 'follow',
      credentials: 'omit',
      headers: { 'User-Agent': 'YarkText' }
    })
    if (!response.ok || !response.body) {
      throw new Error(`Download failed with HTTP ${response.status}`)
    }

    await fs.ensureDir(path.dirname(destination))
    // A previous attempt may have left a partial file behind.
    await fs.remove(destination)

    const declared = Number.parseInt(response.headers.get('content-length') ?? '', 10)
    const total = Number.isFinite(declared) ? declared : (asset.size ?? 0)
    const file = createWriteStream(destination)
    const reader = response.body.getReader()
    let received = 0

    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        armIdleTimeout()
        received += value.byteLength
        if (!file.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => file.once('drain', () => resolve()))
        }
        onProgress?.(received, total)
      }
      await new Promise<void>((resolve, reject) => {
        file.once('error', reject)
        file.end(() => resolve())
      })
    } catch (err) {
      file.destroy()
      await reader.cancel().catch(() => {})
      await fs.remove(destination).catch(() => {})
      throw err
    }

    return destination
  } finally {
    if (timer) clearTimeout(timer)
  }
}
