import type { WebContents } from 'electron'

const textEditors = new WeakSet<WebContents>()
const pdfEditors = new WeakSet<WebContents>()
export const setPdfEditor = (contents: WebContents, active: boolean): void => {
  if (active) pdfEditors.add(contents)
  else pdfEditors.delete(contents)
}
export const isPdfEditor = (contents: WebContents): boolean => pdfEditors.has(contents)
export const setPlainTextEditor = (contents: WebContents, active: boolean): void => {
  if (active) textEditors.add(contents)
  else textEditors.delete(contents)
}
export const isPlainTextEditor = (contents: WebContents): boolean => textEditors.has(contents)
