export interface ReleaseAsset {
  name: string
  browser_download_url: string
  size?: number
}

export interface GitHubRelease {
  tag_name: string
  name?: string
  body?: string
  html_url: string
  draft?: boolean
  prerelease?: boolean
  assets?: ReleaseAsset[]
}

interface ParsedVersion {
  core: [number, number, number]
  prerelease: string | null
}

const parseVersion = (version: string): ParsedVersion => {
  const withoutBuild = version.trim().replace(/^v/i, '').split('+')[0] ?? ''
  const [corePart = '', ...prereleaseParts] = withoutBuild.split('-')
  const numbers = corePart.split('.').map((part) => {
    const value = Number.parseInt(part, 10)
    return Number.isFinite(value) ? value : 0
  })
  return {
    core: [numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0],
    prerelease: prereleaseParts.length ? prereleaseParts.join('-') : null
  }
}

/** Compares two versions and returns 1, 0 or -1 the way a semver sort would. */
export const compareVersions = (a: string, b: string): number => {
  const left = parseVersion(a)
  const right = parseVersion(b)
  for (let i = 0; i < 3; i++) {
    const l = left.core[i]
    const r = right.core[i]
    if (l !== r) return l > r ? 1 : -1
  }
  if (left.prerelease === right.prerelease) return 0
  // A release outranks any prerelease sharing the same core version.
  if (left.prerelease === null) return 1
  if (right.prerelease === null) return -1
  return left.prerelease > right.prerelease ? 1 : -1
}

export const isNewerVersion = (candidate: string, current: string): boolean =>
  compareVersions(candidate, current) > 0

/**
 * Matches the version as a whole token. A plain `includes` check would let
 * `1.0.4` match `yarktext-win-x64-1.0.48-setup.exe`, picking the wrong asset.
 */
const versionInName = (name: string, version: string): boolean => {
  const trimmed = version.trim().replace(/^v/i, '')
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[-_])${escaped}(?=$|[-_.])`).test(name)
}

const archInName = (name: string, arch: string): boolean =>
  name.includes(`-${arch}-`) || name.includes(`_${arch}`) || name.includes(`-${arch}.`)

/**
 * Picks the release asset that fits the running platform. Installers are
 * preferred over archives so the user can finish the update with one click.
 */
export const selectAsset = (
  assets: ReleaseAsset[],
  version: string,
  platform: NodeJS.Platform | string,
  arch: string
): ReleaseAsset | null => {
  const candidates = assets.filter((asset) => versionInName(asset.name, version))
  const pool = candidates.length ? candidates : assets
  const find = (predicate: (asset: ReleaseAsset) => boolean): ReleaseAsset | undefined =>
    pool.find(predicate)

  if (platform === 'win32') {
    return (
      find((a) => /-setup\.exe$/i.test(a.name) && archInName(a.name, arch)) ??
      find((a) => /-setup\.exe$/i.test(a.name)) ??
      find((a) => /\.exe$/i.test(a.name)) ??
      null
    )
  }
  if (platform === 'darwin') {
    return (
      find((a) => /\.dmg$/i.test(a.name) && archInName(a.name, arch)) ??
      find((a) => /\.dmg$/i.test(a.name)) ??
      find((a) => /\.zip$/i.test(a.name) && archInName(a.name, arch)) ??
      find((a) => /\.zip$/i.test(a.name)) ??
      null
    )
  }
  if (platform === 'linux') {
    return (
      find((a) => /\.AppImage$/i.test(a.name) && archInName(a.name, arch)) ??
      find((a) => /\.AppImage$/i.test(a.name)) ??
      find((a) => /\.tar\.gz$/i.test(a.name) && archInName(a.name, arch)) ??
      null
    )
  }
  return null
}

/** GitHub tag names may carry a leading "v"; keep human-facing text free of it. */
export const displayVersion = (version: string): string => version.trim().replace(/^v/i, '')
