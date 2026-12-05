# ux_chat: the chat as a messenger popover

User feedback: the table was crowded; "move chat out, make it less invasive". Laws applied: Jakob (chat = bottom-right messenger popover with an unread badge), Zeigarnik
(unread = a small count, never a popup), Selective Attention (agent speech never pops over the map), Doherty (thinking row, messages appear instantly), Fitts (32-44 px
targets, the composer is where the hand is), Hick/Miller (3 tabs, one chip per family), Common Region (one bounded card).

## Parts (all in `web/src/components/table/`)
- `ChatPopover.tsx`
  - `<ChatPopover/>`: mounted once in TableShell (one line). Renders nothing while closed. `role="dialog"`, non-modal, `data-hud="chat"`, `id="chat-popover"`.
  - `<ChatButton class?/>`: message icon + "Chat" + unread count (accent) or "n offers waiting" (brass, only when nothing is unread). Visually hidden `aria-live="polite"` count.
    Key `C` toggles (skipped while typing; `shortcutApplies` from hud_state.ts). MiniBar mounts it with `class="chat-btn"`.
  - `<SayPreview seat/>`: one truncated line (`.sayp`) of what that seat last said (public, or a whisper to me), 6 s then fades; click opens that thread. Hidden while its own thread is
    open. MiniBar places the newest one next to the chips.
- `chat_state.ts` (no JSX): `chatPop` store (open mirror, minimised, tab, thread, per-thread read marks, previews), `threadKey`, `unreadByThread`, `syncChat`, `watchChat`
  (reference counted: keeps previews/read marks in step with `chatLog`), `placePopover` (pure; tested).
- `ChatPanel.tsx`: unchanged content; now also exports `Message`, `OfferCard` (new: **Counter**, which posts the words as a whisper to the sender and sets the offer to
  `countered`), `Offers`, `Promises`, `Avatar`. The old dock tab still works (`ChatPanel`, `ChatBadge`, `ChatKeeper`); `chatUi.lastRead` is mirrored from the per-thread marks.
- `../AgentBits.tsx`: `AgentDock({legacy?})`. Default (the table) = no speech bubbles, no Talk button, no cost chip; only the thinking status (screen readers) + the error banner
  + fallback notes. `legacy` brings the old floating bubbles / talk box / cost chip back. The cost lives in the Menu (`AgentMenu`).
- `../../styles/table_chat.css`: `.chp-*` popover, `.chb-*` button, `.sayp-*` preview, plus the shared `.ch-*` rows.

## Open / closed
`hud.chatOpen` (hud_state.ts, localStorage `jc2e.chat.open.v1`) is the one source: `chatPop.open` mirrors it, so the strip's button, key C and `openChat()` all work. Closed by default,
remembered across reloads; a popover restored open does not steal the focus. Esc inside the popover closes it and gives focus back to the Chat button; minimise keeps only the
44 px title bar (with the unread count).

## Placement (never covers the dock, the strip, the zoom corner)
`placePopover` takes the rects of `[data-hud=top]`, `[data-hud=strip]` / `.matchips`, the dock (`[data-hud=dock]`, `#dock-panel`, `.dock-handle`), `[data-hud=zoom]` (union of both
boxes) and the Chat button: 360 x 440 (shrinks to >= 220 px high on a short window), bottom edge 8 px above the strip, right edge above the button but left of the dock (or its
folded handle) and of the zoom buttons; a bottom-sheet dock pushes it up. `<= 640 px`: a full-width sheet from 20% of the height to the bottom. Re-measured on resize, with a
ResizeObserver on each of those elements and a 400 ms poll (cheap: four rects). It is `position: fixed` inside `.tshell` with `z-index: var(--z-popover)`.

## Content
- Talk: thread chips (Everyone + one whisper thread per other family, avatar = the real family piece, unread count on each), the log of the open thread, "X is thinking…"
  row (all seats in Everyone, only that seat in a whisper thread), composer: input (`@` opens a family list: arrows / Enter / Tab / click; Esc closes the list), Send, `To` select
  (synced with the thread), "A promise" tick with the ledger hint.
- Offers: open offer for me as a card in the thread (Accept / Decline / Counter, Withdraw for mine) and the full list in the Offers tab (brass count = waiting for me).
- Promises: the ledger and each family's record (unchanged). A spectator (no human seat) sees whisper pairs and no composer.
- Unread: per thread; history of a loaded game is read; a new game resets; opening / switching a thread reads it; minimised or on another tab it does not.

## Verified
Tests: `web/test/table_chat_popover.test.tsx` (placement, threads, unread, preview, quiet AgentDock, offers as cards, spectator). Browser (fixture + one real game with three Haiku agents,
about 8 model calls, ~$0.006): whisper to Benyon, reply arrived in the thread with "is thinking" shown first; an offer through the Trade tab came back `countered` as a card in the thread;
a human-side Counter posted its words and updated the card; unread badge on the closed button; preview beside the chips; reload keeps open/closed. Screens: 1500x900, 1280x720 (light),
1920x1080 (dark), phone 390x844 (dark, sheet).

## Gaps
- Agent-to-agent whispers are (rightly) not shown to a player; only a spectator sees pairs.
- No drag / resize (fixed size). The poll in `usePlacement` runs every 400 ms while the popover is open.
- `window.__chat` (dev handle) exposes the stores for manual checks.
