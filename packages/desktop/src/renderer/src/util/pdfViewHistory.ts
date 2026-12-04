export interface PdfHistoryView {
  page: number
  left: number
  top: number
  scale: string
  rotation: number
}

export class PdfViewHistory {
  private past: PdfHistoryView[] = []
  private future: PdfHistoryView[] = []
  get canBack() {
    return this.past.length > 0
  }
  get canForward() {
    return this.future.length > 0
  }
  clear() {
    this.past = []
    this.future = []
  }
  checkpoint(view: PdfHistoryView) {
    const last = this.past.at(-1)
    if (!last || JSON.stringify(last) !== JSON.stringify(view)) this.past.push({ ...view })
    if (this.past.length > 100) this.past.shift()
    this.future = []
  }
  back(current: PdfHistoryView) {
    const previous = this.past.pop()
    if (previous) this.future.push({ ...current })
    return previous
  }
  forward(current: PdfHistoryView) {
    const next = this.future.pop()
    if (next) this.past.push({ ...current })
    return next
  }
}
