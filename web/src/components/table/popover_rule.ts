// ONE popover at a time (NOTES/ux_audit.md; Selective Attention, Hick, Von Restorff). The chat and a raised family mat are both big (360 x 440 / up to 1000 x 330) and they land on the
// same part of the board, so they used to stack. The rule: the one asked for LAST stays, the other goes back to its button (the chat keeps its unread badge and its lines, the mat its chip).
//   - the chat is opened while a mat is pinned or auto-raised   -> the mat lets go (an auto-raise stays down for this decision, like its Close button)
//   - a mat is pinned or auto-raised while the chat is open     -> the chat closes
//   - a mat that is only HOVERED (a peek that goes when the pointer leaves) does not count
// On narrow screens a popover is as wide as the window, so the decision sheet folds to its headline (peek) while a popover is up and goes back to its size afterwards (unless you moved it).
import { dock, setSheet, type SheetSize } from './dock_state.js'
import { chatPop, closeChat } from './chat_state.js'
import { decisionKey } from './MatDock.js'
import { closeMat, matdock } from './mat_state.js'

const stickyMat = (): boolean => matdock.get().pinned !== null || matdock.get().auto !== null

/** A phone-width window: the chat is a sheet over the whole window (chat_state.ts SHEET_MAX_W). */
const phone = (): boolean => typeof window !== 'undefined' && window.innerWidth <= 640

/** Pure: should the sheet fold for the popovers that are up? (tested) */
export function sheetShouldFold(i: { narrow: boolean; mat: boolean; chat: boolean; phone: boolean }): boolean {
  return i.narrow && (i.mat || (i.chat && i.phone))
}

export function installPopoverRule(): () => void {
  let chatWas = chatPop.get().open
  let matWas = stickyMat()
  let saved: SheetSize | null = null
  const sheet = (): void => {
    const d = dock.get()
    const fold = sheetShouldFold({ narrow: d.narrow, mat: stickyMat(), chat: chatPop.get().open, phone: phone() })
    if (fold && saved === null && d.sheet !== 'peek') {
      saved = d.sheet
      setSheet('peek')
    } else if (!fold && saved !== null) {
      if (dock.get().sheet === 'peek') setSheet(saved) // still where we left it: give it back
      saved = null
    }
  }
  const u1 = chatPop.subscribe(() => {
    const open = chatPop.get().open
    if (open && !chatWas && stickyMat()) closeMat(decisionKey())
    chatWas = open
    sheet()
  })
  const u2 = matdock.subscribe(() => {
    const m = stickyMat()
    if (m && !matWas && chatPop.get().open) closeChat()
    matWas = m
    sheet()
  })
  const u3 = dock.subscribe(sheet)
  sheet()
  return () => { u1(); u2(); u3() }
}
