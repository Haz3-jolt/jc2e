// Player-only stand-in for components/table/ChatPopover.tsx: with people only (pass and play) there is nobody to chat with, so no Chat button, no preview line, no popover.
export function ChatButton(_p: { class?: string }) {
  return null
}
export function SayPreview(_p: { seat: number; class?: string }) {
  return null
}
export function ChatPopover() {
  return null
}
