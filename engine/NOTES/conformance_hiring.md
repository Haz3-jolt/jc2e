# Conformance audit: hiring (rules p14-16) — tests in test/conformance/hiring.test.ts

Status: PASS = implemented and tested as written; FIXED = engine changed; AMBIGUOUS = rule unclear, reading documented; N/A = not engine-testable.

## General procedure (p14)
- H1 Offices hired in ascending card-back order (1 Chairman, 2 DoT/GG, 3 Shipping, 4 Military, 5-7 Presidents Bombay/Madras/Bengal, 8 China, 9-16 Governors): PASS
- H1b Chairman is hired first, new Chairman then hires the rest: PASS
- H2 Hire moves the family member to the office card / piece leaves old place: PASS
- H3 Only the stated hirer decides (others rejected): PASS
- H4 Only offices in play are hired (China before it exists, Governors without controlled region): PASS
- H5 Nothing vacant: phase passes: PASS
- H6 Hiring office and candidates are those on the card backs (verified against the Bridge card backs text): PASS

## Nepotism (p14)
- H10 p16 example candidate list (4 officeholders, Chairman excluded): PASS
- H11 own member needs consent of every other player in the pool; refusal blocks, own members barred: PASS (see A1)
- H12 p16 example: promote Manager of Shipping, fatigue moves, Shipping card to vacant stack: PASS
- H13 "Consent to Nepotism" promise waives that player's consent only: FIXED. A promise called after the consent queue was built still left the guarantor in the queue (Blue was asked after Yellow). hiring.ts consent stage now re-filters the queue with nepotismWaived each time.
- H14 unanimous consent installs own member; every other pool owner asked once: PASS
- H15 Hiring someone else's piece needs no consent: PASS
- H16 Pool entirely own: no consent: PASS
- H17 Players with no candidate in the pool are never asked: PASS
- H18 "does not apply to electing the Chairman" (fallback and votes ask no consent): PASS (H47)
- H19 Verbal consent / negotiation (cash offers, promises exchanged): N/A, handled by negotiation side actions; Hiring Preference card is audited in the cards slice.

## Promotions (p14)
- H20 Old office card goes to vacant stack and is hired in ascending place in the same phase by the (new) hirer: PASS
- H21 Fatigue of the old card moves to the new card (added to existing): PASS
- H22 Works when the vacated office has a higher number than the target (GG/Shipping): PASS
- H23 Piece accounting after promotion chain: PASS

## No candidates or hirer (p14)
- H30 No candidates: office skipped, stays vacant: PASS
- H31 Skipped office not retried in the phase: PASS
- H32 Vacant hirer (no Chairman) skips DoT/Shipping/Military/China/Presidents: PASS
- H33 Vacant President => Governor skipped: PASS
- H34 Presidents skipped when DoT vacant: PASS
- H35 Skipped offices "take no actions" during Operation: N/A here (operation module audit).

## Chairman (p15)
- H40 p15 worked example (5 shares Blue 1/Yellow 2/Pink 2, need 3, Yellow+Pink elect Yellow): PASS
- H41 Majority = more than half (4->3, 5->3, 6->4), declared by former Chairman (log): PASS
- H42 Election ends as soon as a candidate has enough shares: PASS
- H43 Single holder with majority wins alone: PASS
- H44 Candidates must hold a share: PASS
- H45 Winner moves ONE of their shares to the slot; still counts as a share: PASS
- H46 Slot piece is not a tradable Court share: PASS
- H47 No majority => former Chairman picks any share holder incl. self, no nepotism: PASS
- H48 Fallback candidates limited to share holders; former Chairman need not hold one: PASS
- H49 Empty Court: former Chairman automatic, piece from supply: PASS
- H50 Empty supply: take from prize: PASS
- H51 Nothing available: no Chairman: PASS
- A1 AMBIGUOUS: free-form campaigning is modelled as one round of support declarations clockwise from the former Chairman (see hiring.md); trades during the election remain possible as side actions. Refusal of consent bars ALL of the hirer's own members for that office (rules do not say whether the hirer may then try another own member needing different consent; with identical pool owners the result is the same).

## Director of Trade (p16)
- H60 Any officeholder except Chairman / Governors; not Commanders, officers, writers: PASS
- H61 All offices vacant: any writer: PASS
- H62 Only Chairman/Governors hold offices => writers: PASS (reading: "all offices vacant" = no eligible officeholder)
- H63 Hired by the Chairman: PASS
- H64 Commanders are not officeholders: PASS

## Manager of Shipping / China (p16)
- H70, H71 Chairman hires any writer (all Presidencies): PASS
- H72 China hired at order 8 only once created: PASS
- H73 Duplicate writers of one owner collapse into one option: PASS

## Military Affairs (p16)
- H80 Commanders of any Presidential Army first: PASS
- H81 Else any officer (ready/exhausted, any army): PASS
- H82 Else Officers-in-Training: PASS
- H83 Nothing: skipped: PASS
- H84 Nepotism applies: PASS

## Presidents (p16)
- H90 DoT hires writer or Governor associated with that Presidency: PASS
- H91 Other Presidencies' pieces excluded: PASS
- H92 Order Bombay, Madras, Bengal: PASS
- H93 Promoted Governor re-hired afterwards: PASS
- H94 With Governor General, GG hires Presidents: PASS
- H95 No DoT => skipped: PASS
- H96 Nepotism: PASS

## Governors (p16)
- H100 President hires writer/officer of the Presidency; Commanders excluded: PASS
- H101 Hired piece leaves army/writer slot: PASS
- H102 Governor of Punjab etc.: "its President" = Presidency of the region: PASS (A2)
- H103 Home-region Governors by home President: PASS
- H104 No cross-Presidency candidates: PASS
- H105 With Governor General the offices no longer exist: PASS
- H106 Vacant President: skipped: PASS
- H107 Nepotism: PASS
- A2 AMBIGUOUS: text says "writer or officer in the region" while the card says "in this Presidency"; implemented as the Presidency that owns the region (writers and officers in its Army).

## Governor General (p26 hiring cross-reference)
- H110 Hired by Chairman like DoT, any office except Chairman, else writers: PASS

## Company structure diagram (p15)
- D1 Chairman hires S. of Trade, Shipping, DoT, Military; DoT hires Presidents; Presidents hire Governors; Military assigns Commanders: PASS (H63, H70, H71, H90, H100); Commander assignment belongs to the military operation (N/A here).
- D2 Writers -> Shipping/China/Presidents/Governors; Officers -> Military/Governors; OIT -> Officers (via Military Affairs candidates when no officers); Company shares -> Chairman: PASS (H70-H82, H90, H100, H40)
- D3 Commanders are army positions, never promoted to Governor/DoT: PASS (H64, H100)
