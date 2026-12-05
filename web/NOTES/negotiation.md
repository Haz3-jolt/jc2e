# Negotiation (Trade tab)

Files: `components/Negotiation.tsx` (tab, quick gift/loan, IOUs, Advanced fallback, `TradeBadge`), `TradeComposer.tsx`, `TradeCards.tsx` (promise + blackmail panels),
`TradeOffer.tsx` (hot-seat accept/decline/counter overlay), `lib/trade.ts` (bundles, availability, `planDeal`, effects), `lib/botTrade.ts` (bot valuation),
`lib/tradeUi.ts` (UI store, all-or-nothing `commitDeal`, undo of last deal), `styles/trade.css`, `test/trade.test.tsx`.

## Decisions
* A deal = Bundle(give) / Bundle(get). `planDeal` turns it into the engine's own `xfer_*` options, each matched in `legalSideActions` of the evolving copy and applied with `apply()` first
  (tries both orders for share swaps). `commitDeal` then calls `act()` per step; if a step fails the game is restored from an `exportSave()` snapshot. "Undo this deal" restores that snapshot while nothing else happened.
* Cash: the engine only lists `£1` and `all cash`, so £n is n steps of £1 (or the single all-cash option). This spams the log ("gives £1" xN); a wider amount list in `xfer_cash` options would fix it.
* Bots (`lib/botTrade.ts`): value cash 1:1, enterprise = bonus income x turns left + votes x£0.5 + VP x£2 + power x£0.8, share = VP-based, promise/blackmail by use. Accept if gain >= £1 or a pure gift; the UI shows the ledger and "would accept if you add £N" with a one-click button.
* Hot-seat human counterparty: `TradeOffer` overlay (hand over -> accept/decline/counter -> hand back). It does not change `session.viewer`, so the shell shield is not triggered; the deal shows blackmail faces only to those entitled (own/peeked).
* Crown: not selectable ("never negotiates").
* `call_promises` (several at once) is not listed by the engine; the UI builds it from the listed `call_promise` options (the one deliberate deviation from "select only"; the engine validates it).
* Every engine side action is reachable: composer (xfer_*, firm shares), Promises tab (call_promise), Blackmail tab (play_blackmail with confirm, peek_blackmail), Stock Broker perk, and the lazy "Advanced" list of everything.
* Minimal edit in shared `Shell.tsx`: `<TradeBadge/>` inside the Trade tab button (count of callable promises + playable blackmail).

## Known gaps
* Bots never propose or counter; only answer. Third-party transfers (neither side is you) are only in Advanced. IOUs are a local reminder, not persisted across reloads.
* Blackmail "Envoy" play options are a dropdown, not a map click.
