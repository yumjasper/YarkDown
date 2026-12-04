export const pdfShortcuts = [
  ['save', '保存 PDF', 'Save PDF', 'CmdOrCtrl+S'],
  ['saveCopy', '保存副本', 'Save copy', 'CmdOrCtrl+Shift+S'],
  ['print', '打印', 'Print', 'CmdOrCtrl+P'],
  ['find', '查找', 'Find', 'CmdOrCtrl+F'],
  ['fullscreen', '全屏阅读', 'Fullscreen reading', 'CmdOrCtrl+L'],
  ['back', '上一视图', 'Previous view', 'Alt+Left'],
  ['forward', '下一视图', 'Next view', 'Alt+Right'],
  ['previousPage', '上一页', 'Previous page', 'Left'],
  ['nextPage', '下一页', 'Next page', 'Right'],
  ['previousScreen', '上一屏', 'Previous screen', 'PageUp'],
  ['nextScreen', '下一屏', 'Next screen', 'PageDown'],
  ['firstPage', '第一页', 'First page', 'Home'],
  ['lastPage', '最后一页', 'Last page', 'End'],
  ['goToPage', '跳转页码', 'Go to page', 'CmdOrCtrl+Shift+N'],
  ['zoomIn', '放大', 'Zoom in', 'CmdOrCtrl+='],
  ['zoomOut', '缩小', 'Zoom out', 'CmdOrCtrl+-'],
  ['actualSize', '实际大小', 'Actual size', 'CmdOrCtrl+1'],
  ['fitPage', '适合页面', 'Fit page', 'CmdOrCtrl+0'],
  ['fitWidth', '适合宽度', 'Fit width', 'CmdOrCtrl+2'],
  ['findNext', '下一搜索结果', 'Find next', 'F3'],
  ['findPrevious', '上一搜索结果', 'Find previous', 'Shift+F3'],
  ['rotate', '顺时针旋转', 'Rotate clockwise', 'CmdOrCtrl+Shift+R'],
  ['comments', '显示批注列表', 'Show comments', 'Shift+F4'],
  ['Select', '选择工具', 'Select tool', 'V'],
  ['Hand', '抓手工具', 'Hand tool', 'H'],
  ['Highlight', '高亮工具', 'Highlight tool', 'M'],
  ['Underline', '下划线工具', 'Underline tool', 'U'],
  ['StrikeOut', '删除线工具', 'Strikeout tool', 'D'],
  ['Text', '便签工具', 'Sticky note tool', 'N'],
  ['FreeText', '题注工具', 'Caption tool', 'T'],
  ['Ink', '画笔工具', 'Ink tool', 'P'],
  ['Square', '矩形工具', 'Rectangle tool', 'R'],
  ['Erase', '橡皮擦工具', 'Eraser tool', 'E'],
  ['editAnnotation', '编辑选中批注', 'Edit selected annotation', 'Enter'],
  ['deleteAnnotation', '删除选中批注', 'Delete selected annotation', 'Delete'],
  ['exitEdit', '退出批注编辑', 'Exit annotation editing', 'Escape']
] as const
export type PdfShortcutAction = (typeof pdfShortcuts)[number][0]
export const pdfDefaultKeybindings = () =>
  pdfShortcuts.map(
    ([action, , , accelerator]) => [`pdf.${action}`, accelerator] as [string, string]
  )

export const matchesPdfShortcut = (event: KeyboardEvent, accelerator: string) => {
  const parts = accelerator.toLowerCase().split('+')
  const key = parts.pop()
  const aliases: Record<string, string> = {
    arrowleft: 'left',
    arrowright: 'right',
    arrowup: 'up',
    arrowdown: 'down',
    esc: 'escape',
    ' ': 'space',
    '+': 'plus'
  }
  const actual = aliases[event.key.toLowerCase()] || event.key.toLowerCase()
  const command = parts.includes('cmdorctrl') || parts.includes('commandorcontrol')
  const ctrl = parts.includes('ctrl') || parts.includes('control')
  const meta = parts.includes('cmd') || parts.includes('command') || parts.includes('meta')
  return (
    !!accelerator &&
    (actual === key || (key === '=' && actual === 'plus')) &&
    (command ? event.ctrlKey || event.metaKey : event.ctrlKey === ctrl && event.metaKey === meta) &&
    event.altKey === (parts.includes('alt') || parts.includes('option')) &&
    (event.shiftKey === parts.includes('shift') || (actual === 'plus' && key === '='))
  )
}
