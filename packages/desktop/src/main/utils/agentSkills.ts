import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

// Agent skills are authored once at `<repo>/skills/<name>` and copied verbatim
// into `static/agent/skills/<name>` at package time, so every candidate below
// resolves the same folder for the dev server, `electron-vite preview` and an
// installed build.
const candidates = (): string[] => {
  const roots = [
    path.join(process.resourcesPath, 'static', 'agent', 'skills'),
    path.join(app.getAppPath(), '..', '..', 'skills'),
    path.join(app.getAppPath(), '..', 'skills'),
    path.join(app.getAppPath(), 'static', 'agent', 'skills')
  ]
  return roots.map((root) => path.resolve(root))
}

export const skillsRoot = (): string | null => {
  for (const root of candidates()) {
    try {
      if (fs.statSync(root).isDirectory()) return root
    } catch {
      // Missing candidate: keep probing.
    }
  }
  return null
}

export const commentsSkillDir = (): string | null => {
  const root = skillsRoot()
  return root ? path.join(root, 'yarktext-md-comments') : null
}

export const commentsSkillFile = (...relative: string[]): string | null => {
  const directory = commentsSkillDir()
  if (!directory) return null
  const target = path.join(directory, ...relative)
  try {
    return fs.statSync(target).isFile() ? target : null
  } catch {
    return null
  }
}
