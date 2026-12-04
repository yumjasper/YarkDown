export interface CommentAnchor {
  start: number
  end: number
  quote: string
  prefix: string
  suffix: string
  line: number
  column: number
}
export interface CommentReply {
  id: string
  body: string
  author: string
  role: 'user' | 'agent'
  createdAt: string
  requestId?: string
}
export interface CommentThread {
  id: string
  anchor: CommentAnchor
  body: string
  author: string
  status: 'open' | 'resolved'
  tags: string[]
  createdAt: string
  updatedAt: string
  replies: CommentReply[]
}
export interface CommentDocument {
  schemaVersion: 1
  revision: number
  threads: CommentThread[]
}
export interface CommentLocation {
  status: 'exact' | 'relocated' | 'orphaned' | 'ambiguous'
  start?: number
  end?: number
  line?: number
  column?: number
  endLine?: number
  endColumn?: number
  heading?: string
  context?: string
}
export type CommentWithContext = CommentThread & { location: CommentLocation }
export type CommentMutation =
  | { action: 'add'; body: string; anchor: CommentAnchor; author?: string; tags?: string[] }
  | {
    action: 'reply'
    id: string
    body: string
    author?: string
    role?: 'user' | 'agent'
    requestId?: string
  }
  | { action: 'edit'; id: string; body: string }
  | { action: 'resolve' | 'reopen' | 'delete'; id: string }
  | { action: 'reanchor'; id: string; anchor: CommentAnchor }
export interface CommentSelection {
  source: string
  start: number
  end: number
}
export interface CommentSelectionRequest {
  receive: (selection: CommentSelection) => void
}
export function normalizeSource(source: string): string
export function positionAt(source: string, offset: number): { line: number; column: number }
export function offsetAt(source: string, line: number, column?: number): number
export function createAnchor(source: string, start: number, end: number): CommentAnchor
export function locateAnchor(source: string, anchor: CommentAnchor): CommentLocation
export function commentContext(source: string, thread: CommentThread): CommentWithContext
export function exportComments(source: string, threads: CommentThread[]): string
