import path from 'node:path'
import { ipcMain } from 'electron'
import {
  readComments,
  mutateComments,
  anchorForFile
} from '../../../../../skills/yarktext-md-comments/scripts/comments-store.mjs'
import { commentsSkillDir } from '../utils/agentSkills'
import type { CommentMutation, CommentAnchor } from '../../shared/markdownComments'

const skillDirOrThrow = (): string => {
  const directory = commentsSkillDir()
  if (!directory) {
    throw new Error(
      'YarkText skills folder not found; reinstall the app or copy skills/ next to it'
    )
  }
  return directory
}

export const registerMarkdownCommentHandlers = (): void => {
  ipcMain.handle('mt::comments::read', (_event, pathname: string) => readComments(pathname))
  ipcMain.handle('mt::comments::anchor', (_event, pathname: string, anchor: CommentAnchor) =>
    anchorForFile(pathname, anchor)
  )
  ipcMain.handle(
    'mt::comments::mutate',
    (_event, pathname: string, operation: CommentMutation, revision?: number) =>
      mutateComments(pathname, operation, revision)
  )
  ipcMain.handle('mt::comments::cli', () =>
    path.join(skillDirOrThrow(), 'scripts', 'yarktext-comments.mjs')
  )
  ipcMain.handle('mt::comments::skill', () => path.join(skillDirOrThrow(), 'SKILL.md'))
}
