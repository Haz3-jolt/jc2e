# art_dial_tracks — real board strips, Power tree, PM dial wheel, prize paintings, phase badges, coins

## New files
* `components/TrackStrip.tsx`: `TrackStrip` (real printed strip + markers at the manifest `centers`), `PowerTreeArt` (real tree + real `tokens/power_*`), `StripFrame`.
  Everything is positioned in percentages of an aspect-ratio box (no layout shift). Image px -> `cqw` via a container query box, so strips scale to any width.
  Options: `crop=[x0,y0,x1,y1]` (in displayed orientation; used to drop the printed titles/rules text), `rotate=90|-90` (turn track laid on its side: turn 1 left),
  `visible=N` (balance/VP: show N spaces at natural scale, scroll sideways, auto-follow the first marker), several markers on one space fan out.
* `components/DialWheel.tsx`: `DialWheel`, `DialKeys`, `dialAngle`, `spaceLabel`. Verified geometry: 14 equal sectors, space 0 (Tax + window tax, top hat) centred at 12 o'clock,
  index grows CLOCKWISE (1758 mark = space 3 at ~77deg, 1813 = space 7 at 180deg, 1710 = space 11 at ~283deg; checked against the printed marks and every sector's icon/word).
  The arm art points straight up; `pm_dial_arm.pivot` is put on the wheel centre and arm height = `wheel_diameter_ratio` x wheel diameter, rotated with a CSS transition
  (unwrapped angle so 13 -> 0 turns one step the short way). Candidates get a ghost arm, a dashed outline and a rim tag; clickable (role=button, Enter/Space) when `onPick`.
  `windowAt` draws the real window-tax icon on a space (Tax Collectors add-on).
* `components/PrizeBoxes.tsx`: the five `board/prize_N` paintings with family discs on them; as a picker (`onPick`, `disabled` reasons, `costs`, `best`) the art is the button
  (affordability dims it to grey with the reason printed on it). Cost/VP/upkeep/windows are printed on the art, so no text duplicates them.
* `styles/tracks.css`; `test/dial_tracks.test.tsx` (dial geometry vs engine DIAL, marker placement, rotated turn track, prizes, coins).

## Changed
* `components/ui.tsx`: `Money` now prints a small real coin (`coins/coin_{1,2,5,10}_back`, denomination chosen from the amount; `bare` hides it; text stays `£n`);
  new `MoneyStack` (stacked real coins per denomination + total), `coinsFor`, `coinFor`. `ui.css` has the styles.
* `components/Tracks.tsx`: `DebtTrack`, `StandingTrack`, `PowerTree`, `PolicyDial` now render the real art (same props); new `BalanceStrip`, `TurnStrip`, `VpStrip`, `TargetIcon`
  (real printed icon for social/company_share/shipping/manufacturing). `TARGET_ICON` (emoji strings) is still exported because Cards.tsx / PlayerMats.tsx use it: swap those to `TargetIcon`.
* `components/CompanyPanel.tsx` (tracks/dial/prizes/ribbon sections only): Turn strip, Balance strip + coin stack, Debt, Standing, Victory points (one disc per family), Power tree with legend,
  Policy dial wheel, office ribbon with the printed office cartouches and coin stacks / Company ship token in treasuries, prizes as paintings, stock exchange prices with coins.
* `components/Header.tsx` + `header.css`: brand with the EIC seal icon and small-caps name, ruled-box Company standing (no pill, `Money` with coin), phase ribbon = real scalloped
  badges (`board/phase_*`, current one in colour and enlarged, others softened), Operation sub-ribbon = real office cartouches, current phase scrolled into view on narrow screens.
  Operation uses the Chairman cartouche (no dedicated Operation badge is printed); Scoring uses `icons/icon_trophy`.
* `views/parl_shared.tsx`: `DialRing` (same props) is now the real wheel (`DialWheel`); `PowerTree` (same props incl. picked/onPick/disabledPos/highlight) is the real tree with named tokens
  (`labels`); `Legend` = real banners; `SpaceChip`/policy option cards use `TargetIcon`. `views/parl_law.tsx`: policy cards use `TargetIcon`.
* `views/early_london.tsx`: the retirement ladder is `PrizeBoxes` (art = buttons; dims with the engine-derived reason; discounted price on the button; discount notes underneath).

## Caveats
* The old SVG dial/ring and emoji panels were removed, not kept as fallbacks: if the manifest has no art the dial/strips/tree render nothing (text sentence + legend remain). Money falls back to plain `£n`.
* `.disc` (families.css, another agent) collides with generic names: markers use `ts-disc` / `ts-cube`.
* Votes track (`board/track_votes`) and VP-negative strip are supported by `TrackStrip` (`rotate`) but not placed anywhere yet; negative VP is clamped to 0 on the strip.
* Chrome's lazy image loading can make a screenshot taken right after navigation show blank strips; they are loaded a moment later.
