export const createPdfSaveCover = (container: HTMLElement) => {
  const cover = document.createElement('div')
  cover.className = 'pdf-save-cover'
  cover.setAttribute('aria-hidden', 'true')
  Object.assign(cover.style, {
    position: 'absolute',
    inset: '0',
    overflow: 'hidden',
    zIndex: '10',
    background: 'var(--editorBgColor)'
  })
  const clone = container.cloneNode(true) as HTMLElement
  clone.removeAttribute('tabindex')
  clone.inert = true
  const bounds = container.getBoundingClientRect()
  const sourcePages = container.querySelectorAll<HTMLElement>('.page')
  const clonedPages = clone.querySelectorAll<HTMLElement>('.page')
  sourcePages.forEach((page, index) => {
    const copied = clonedPages[index]
    if (!copied) return
    const rect = page.getBoundingClientRect()
    if (rect.bottom < bounds.top || rect.top > bounds.bottom) {
      copied.replaceChildren()
      return
    }
    const canvases = copied.querySelectorAll('canvas')
    page
      .querySelectorAll('canvas')
      .forEach((canvas, canvasIndex) =>
        canvases[canvasIndex]?.getContext('2d')?.drawImage(canvas, 0, 0)
      )
  })
  cover.append(clone)
  container.parentElement?.append(cover)
  clone.scrollTop = container.scrollTop
  clone.scrollLeft = container.scrollLeft
  return () => cover.remove()
}
