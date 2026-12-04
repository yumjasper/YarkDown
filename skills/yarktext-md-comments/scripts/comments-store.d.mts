import type { CommentDocument, CommentMutation, CommentAnchor } from './comments-core.mjs'
export function anchorForFile(pathname: string, anchor: CommentAnchor): Promise<CommentAnchor>
export function commentPath(pathname: string): Promise<string>
export function readComments(pathname: string): Promise<CommentDocument>
export function mutateComments(
  pathname: string,
  operation: CommentMutation,
  expectedRevision?: number
): Promise<CommentDocument>
