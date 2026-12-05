// UX layout audit for the table screen. Browser-side, no dependencies. Load it into the page and read the result:
//   (await fetch('/scripts/ux_audit.js').then(r => r.text()), eval(text))   // installs window.__uxAudit
//   __uxAudit()            -> a result object (JSON-able)
//   __uxAudit({brief:1})   -> only the verdict lines (problems + budget)
// It is independent of the app's own __hudAudit(): it finds chrome by data-hud AND by class (.topbar, .dock, .mini, .chp, .pbm-pop, .spec-tick,
// .table-ctl, .table-cam, .matpanel, .tshell-pill, .toasts ...) and by computed position (any untagged fixed element), so a cluster that someone forgot to tag still shows up.
// Reports: (a) overlaps between DIFFERENT clusters, (b) clusters partly outside the viewport, (c) HUD coverage of the board's centre and lower-middle band,
// (d) targets smaller than 32 px, (e) the number of simultaneously visible floating clusters against the budget
// (top bar, bottom strip, dock, board corner, ticker + at most ONE open popover).
(() => {
  const SELECTORS = [
    '[data-hud]', '.tshell .topbar', '.dock', '.dock-handle', '.mini', '.matchips', '.matpanel', '.chp', '.pbm-pop', '.spec-tick', '.table-ctl', '.table-cam',
    '.tshell-pill', '.toasts', '.menu-pop', '.ag-top', '.ag-bubbles', '.ag-br', '.shipcard', '.mat-peek', '.gd-gloss',
  ]
  // which zone name does an element answer to? (data-hud wins; otherwise a class-derived name)
  const CLASS_ZONE = [
    ['topbar', '.tshell .topbar'], ['dock', '.dock'], ['dock-handle', '.dock-handle'], ['strip', '.mini'], ['mat-pop', '.matpanel'], ['chat', '.chp'], ['playback-pop', '.pbm-pop'],
    ['ticker', '.spec-tick'], ['zoom', '.table-ctl, .table-cam'], ['pill', '.tshell-pill'], ['toasts', '.toasts'], ['agent-banner', '.ag-top'], ['bubbles', '.ag-bubbles, .ag-br'],
    ['menu-pop', '.menu-pop'], ['shipcard', '.shipcard'], ['mat-peek', '.mat-peek'], ['glossary', '.gd-gloss'],
  ]
  const POPOVERS = new Set(['chat', 'playback-pop', 'mat-pop', 'menu-pop', 'shipcard', 'glossary', 'mat-peek', 'cinema', 'cinema-card']) // cinema: the replay bar + the event tile's thumbnail, transient like a popover (the dock and the ticker are put away while it plays)
  const DROPDOWN = new Set(['playback-pop', 'menu-pop']) // anchored to the top bar, closed by any click elsewhere: they may cover the board / strip / dock while open (reported as a note)
  const FRAME = new Set(['topbar', 'strip', 'dock', 'dock-handle', 'zoom', 'pill', 'ticker', 'playback'])   // chrome that frames the board; may touch its edges
  const BUDGET = new Set(['topbar', 'strip', 'dock', 'dock-handle', 'zoom', 'ticker', 'pill', 'undo']) // 'undo' (the Undo toast) lives in the ticker's slot: counted as the ticker
  const MIN_TARGET = 32

  const vis = (e) => {
    const r = e.getBoundingClientRect()
    const cs = getComputedStyle(e)
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05
  }
  const zoneOf = (e) => {
    if (e.dataset && e.dataset.hud) return e.dataset.hud
    for (const [z, sel] of CLASS_ZONE) if (e.matches(sel)) return z
    return null
  }
  const rect = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }
  const f = (b) => `[${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)}x${Math.round(b.h)}]`
  const ov = (a, b) => ({ w: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) })

  // the part of an element that is actually on screen inside its scrolling / clipping ancestors (a chip scrolled half under its neighbour's edge)
  const clipped = (t, top) => {
    let r = rect(t)
    for (let a = t.parentElement; a && a !== top.parentElement; a = a.parentElement) {
      const cs = getComputedStyle(a)
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
      const b = rect(a)
      const x0 = Math.max(r.x, b.x)
      const y0 = Math.max(r.y, b.y)
      const x1 = Math.min(r.x + r.w, b.x + b.w)
      const y1 = Math.min(r.y + r.h, b.y + b.h)
      r = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }
    }
    return r
  }

  function run(opts = {}) {
    const vw = window.innerWidth
    const vh = window.innerHeight
    // 0. a full-window modal (the hot-seat Shield, a dialog backdrop) hides all chrome behind it: audit the modal's own card and controls only
    const modalEl = [...document.querySelectorAll('.shield, .modal-backdrop, [role="dialog"][aria-modal="true"]')].find(vis)
    if (modalEl) {
      const card = modalEl.firstElementChild && vis(modalEl.firstElementChild) ? modalEl.firstElementChild : modalEl
      const cr = rect(card)
      const m = { viewport: `${vw}x${vh}`, modal: modalEl.className || modalEl.tagName, card: f(cr), problems: [], notes: ['modal: the chrome behind it is covered (not audited)'], small: [] }
      if (cr.x < -1 || cr.y < -1 || cr.x + cr.w > vw + 1 || cr.y + cr.h > vh + 1) m.problems.push(`(b) the ${m.modal} card ${f(cr)} is outside the ${vw}x${vh} window`)
      if (document.documentElement.scrollWidth > vw + 1) m.problems.push(`(b) the page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`)
      for (const t of modalEl.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')) {
        if (!vis(t)) continue
        const r = rect(t)
        const name = (t.getAttribute('aria-label') || t.textContent || t.title || '').trim().replace(/\s+/g, ' ')
        if (!name) m.problems.push(`(d) an unnamed control in the modal at ${Math.round(r.x)},${Math.round(r.y)}`)
        if (r.w < MIN_TARGET - 0.5 || r.h < MIN_TARGET - 0.5) { m.small.push(`"${name.slice(0, 26)}" ${Math.round(r.w)}x${Math.round(r.h)}`); m.problems.push(`(d) modal: "${name.slice(0, 26)}" ${Math.round(r.w)}x${Math.round(r.h)}`) }
      }
      m.ok = m.problems.length === 0
      m.scheme = (() => { const c = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255]).map(Number); return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] < 110 ? 'dark' : 'light' })()
      m.floating = 1
      return opts.brief ? { viewport: m.viewport, scheme: m.scheme, ok: m.ok, floating: 1, problems: m.problems, notes: m.notes, coverage: 0 } : m
    }
    // 1. gather chrome: tagged / classed elements that are visible; keep only the OUTERMOST per zone-name chain (a child cluster belongs to its parent)
    const seen = new Set()
    const all = []
    for (const e of document.querySelectorAll(SELECTORS.join(','))) {
      if (seen.has(e) || !vis(e)) continue
      seen.add(e)
      const z = zoneOf(e)
      if (!z) continue
      all.push({ el: e, zone: z, ...rect(e) })
    }
    // untagged fixed elements (not full-viewport backdrops, not inside a known cluster)
    const untagged = []
    for (const e of document.querySelectorAll('body *')) {
      if (seen.has(e) || e.closest('[data-hud], .dock, .mini, .chp, .pbm-pop, .matpanel, .toasts, .shipcard, .mat-peek, .gd-gloss, .ag-top, .modal-backdrop, .shield, svg')) continue
      const cs = getComputedStyle(e)
      if (cs.position !== 'fixed' || !vis(e)) continue
      const r = rect(e)
      if (r.w >= vw - 2 && r.h >= vh - 2) continue // a full-window layer (a modal backdrop, the skip link target)
      if (e.matches('.skip-link, .dg-ghost')) continue // .dg-ghost: the piece the person is carrying (transient, by definition over the board)
      untagged.push({ el: e, zone: `untagged:${e.className || e.tagName.toLowerCase()}`, ...r })
    }
    const boxes = all.concat(untagged)
    // top-level clusters: those with no cluster ancestor (children are part of their parent)
    const top = boxes.filter((b) => POPOVERS.has(b.zone) || !boxes.some((o) => o !== b && !POPOVERS.has(o.zone) && o.el.contains(b.el)))
    const owner = (t) => { for (let a = t; a; a = a.parentElement) if (top.some((c) => c.el === a)) return a; return null }
    // merge boxes that share a zone name (zoom is two boxes) into one cluster, keep the list for overlap tests
    const clusters = []
    for (const b of top) {
      const same = clusters.find((c) => c.zone === b.zone)
      if (same) same.parts.push(b)
      else clusters.push({ zone: b.zone, parts: [b] })
    }
    const out = { viewport: `${vw}x${vh}`, scheme: (() => { const m = /\d+/g; const c = (getComputedStyle(document.body).backgroundColor.match(m) || [255, 255, 255]).map(Number); return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] < 110 ? 'dark' : 'light' })(), clusters: clusters.map((c) => `${c.zone}${c.parts.map(f).join('')}`), problems: [], notes: [] }

    // (a) overlaps between different clusters
    out.overlaps = []
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        for (const a of clusters[i].parts) {
          for (const b of clusters[j].parts) {
            const o = ov(a, b)
            if (o.w > 1 && o.h > 1) {
              const pop = POPOVERS.has(a.zone) || POPOVERS.has(b.zone)
              // a line of text fading over the board is not a conflict with a popover; two persistent clusters are
              const msg = `${a.zone}${f(a)} x ${b.zone}${f(b)} overlap ${Math.round(o.w)}x${Math.round(o.h)}`
              out.overlaps.push({ msg, popover: pop })
              if (DROPDOWN.has(a.zone) || DROPDOWN.has(b.zone)) { out.notes.push(`dropdown over a cluster (transient): ${msg}`); continue }
              out.problems.push(`(a) ${pop ? 'popover covers a cluster: ' : ''}${msg}`)
            }
          }
        }
      }
    }
    // (b) outside the viewport
    out.outside = []
    for (const c of clusters) {
      for (const p of c.parts) {
        if (p.x < -1 || p.y < -1 || p.x + p.w > vw + 1 || p.y + p.h > vh + 1) {
          out.outside.push(`${c.zone}${f(p)}`)
          out.problems.push(`(b) ${c.zone}${f(p)} is outside the ${vw}x${vh} window`)
        }
      }
    }
    if (document.documentElement.scrollWidth > vw + 1) out.problems.push(`(b) the page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`)
    // (c) coverage of the board's centre (30-70% x) and lower-middle (up to 85% y) of the part of the board the dock leaves free
    const stage = document.querySelector('.tshell-stage')
    const sr = stage ? stage.getBoundingClientRect() : { left: 0, top: 0, width: vw, height: vh, bottom: vh }
    const dockEl = document.querySelector('[data-hud="dock"]')
    const dr = dockEl && vis(dockEl) ? dockEl.getBoundingClientRect() : null
    const narrow = !!document.querySelector('.tshell.narrow')
    const freeRight = dr && !narrow ? Math.min(sr.left + sr.width, dr.left) : sr.left + sr.width
    const fy0 = Math.max(0, sr.top)
    const fy1 = Math.min(sr.bottom, vh, narrow && dr ? dr.top : vh)
    const free = { x: sr.left, y: fy0, w: Math.max(1, freeRight - sr.left), h: Math.max(1, fy1 - fy0) }
    const band = { x: free.x + free.w * 0.3, y: free.y + free.h * 0.3, w: free.w * 0.4, h: free.h * 0.55 }
    let cells = 0
    let hit = 0
    const hitBy = {}
    const popHit = {}
    const N = 14
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const px = band.x + ((i + 0.5) / N) * band.w
        const py = band.y + ((j + 0.5) / N) * band.h
        cells++
        for (const c of clusters) {
          if (FRAME.has(c.zone) && c.zone !== 'ticker') { /* frame chrome may also be inside the band on tiny screens: count it */ }
          if (c.parts.some((p) => px >= p.x && px <= p.x + p.w && py >= p.y && py <= p.y + p.h)) {
            if (POPOVERS.has(c.zone)) popHit[c.zone] = (popHit[c.zone] || 0) + 1
            else { hit++; hitBy[c.zone] = (hitBy[c.zone] || 0) + 1 }
            break
          }
        }
      }
    }
    const pct = Math.round((hit / cells) * 100)
    out.coverage = { band: f(band), persistentPct: pct, by: hitBy, popoverPct: Object.fromEntries(Object.entries(popHit).map(([k, v]) => [k, Math.round((v / cells) * 100)])) }
    const sheetFull = narrow && free.h < 120
    if (sheetFull) out.notes.push('the full-height sheet covers the board by choice (game result / expanded sheet): (c) not applied')
    if (pct > 0 && !sheetFull) out.problems.push(`(c) persistent HUD covers ${pct}% of the board's centre / lower-middle band: ${JSON.stringify(hitBy)}`)
    const popTotal = Object.values(popHit).reduce((s, v) => s + v, 0)
    if (popTotal / cells > 0.35) out.notes.push(`an open popover covers ${Math.round((popTotal / cells) * 100)}% of the centre band (${JSON.stringify(popHit)})`)
    // (a2) controls that overlap EACH OTHER inside one cluster (a Confirm button over Undo)
    {
      const ts = []
      for (const c of clusters) for (const p of c.parts) for (const t of p.el.querySelectorAll('button, a[href], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, [role=button], [role=tab]')) {
        if (!vis(t) || owner(t) !== p.el || t.closest('.dock-scroll, .chp-body, .chp-log, .matpanel-body')) continue
        const r = clipped(t, p.el)
        if (r.w < 1 || r.h < 1 || r.x + r.w < 0 || r.y + r.h < 0 || r.x > vw || r.y > vh) continue
        ts.push({ t, r, z: c.zone })
      }
      for (let i = 0; i < ts.length; i++) {
        for (let j = i + 1; j < ts.length; j++) {
          const a = ts[i]
          const b = ts[j]
          if (a.t.contains(b.t) || b.t.contains(a.t) || (a.z !== b.z && (DROPDOWN.has(a.z) || DROPDOWN.has(b.z)))) continue
          const o = ov(a.r, b.r)
          if (o.w > 3 && o.h > 3) {
            const nm = (x) => (x.t.getAttribute('aria-label') || x.t.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 20)
            out.problems.push(`(a) controls overlap: ${a.z}"${nm(a)}"${f(a.r)} x ${b.z}"${nm(b)}"${f(b.r)} by ${Math.round(o.w)}x${Math.round(o.h)}`)
          }
        }
      }
    }
    // (d) targets under 32 px (buttons, links, inputs, selects, role=button, in any cluster); the decision's own buttons count too
    out.small = []
    out.unnamed = []
    for (const c of clusters) {
      for (const p of c.parts) {
        for (const t of p.el.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [tabindex="0"]')) {
          // (the mat's cards and pieces are printed artwork at the board's scale, not chrome: they are previewed on hover, like on the board)
          if (!vis(t) || owner(t) !== p.el || t.closest('[aria-hidden="true"]') || t.closest('.gd-term, .matpanel-body')) continue
          // a checkbox / radio is operated through its label: that label is the target
          const lab = t.matches('input[type=checkbox], input[type=radio]') ? (t.closest('label') || (t.labels && t.labels[0])) : null
          const r = (lab || t).getBoundingClientRect()
          if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue // scrolled out of its panel
          const sc = t.closest('.dock-scroll, .chp-body, .chp-thread, .matpanel-body')
          if (sc) { const s = sc.getBoundingClientRect(); if (r.bottom < s.top || r.top > s.bottom) continue }
          const name = (t.getAttribute('aria-label') || t.textContent || (lab && lab.textContent) || t.title || t.placeholder || '').trim().replace(/\s+/g, ' ')
          if (!name) { out.unnamed.push(`${c.zone}:${Math.round(r.x)},${Math.round(r.y)}`); out.problems.push(`(d) an unnamed control in ${c.zone} at ${Math.round(r.x)},${Math.round(r.y)}`) }
          if (r.width < MIN_TARGET - 0.5 || r.height < MIN_TARGET - 0.5) {
            const msg = `${c.zone}: "${name.slice(0, 26)}" ${Math.round(r.width)}x${Math.round(r.height)}`
            out.small.push(msg)
            out.problems.push(`(d) ${msg}`)
          }
        }
      }
    }
    // (e) simultaneous floating clusters
    const persistent = clusters.filter((c) => BUDGET.has(c.zone) && c.zone !== 'dock-handle')
    const dockish = clusters.filter((c) => c.zone === 'dock' || c.zone === 'dock-handle').length
    const nBudget = new Set(clusters.filter((c) => BUDGET.has(c.zone)).map((c) => (c.zone === 'dock-handle' ? 'dock' : c.zone === 'undo' ? 'ticker' : c.zone))).size
    const nonBudget = clusters.filter((c) => !BUDGET.has(c.zone))
    const pops = nonBudget.filter((c) => POPOVERS.has(c.zone))
    const strays = nonBudget.filter((c) => !POPOVERS.has(c.zone) && c.zone !== 'playback')
    out.count = { persistent: nBudget, popovers: pops.map((c) => c.zone), stray: strays.map((c) => c.zone), dockish }
    if (pops.length > 1) out.problems.push(`(e) ${pops.length} popovers open at once: ${pops.map((c) => c.zone).join(', ')}`)
    if (strays.length) out.problems.push(`(e) clusters outside the budget: ${strays.map((c) => c.zone).join(', ')}`)
    if (nBudget > 5) out.problems.push(`(e) ${nBudget} persistent clusters (budget 5)`)
    out.floating = nBudget + pops.length
    void persistent
    // z-order: every cluster must use the scale (a z-index above --z-modal that is not a modal/banner is a smell)
    out.zIndex = Object.fromEntries(clusters.map((c) => [c.zone, getComputedStyle(c.parts[0].el).zIndex]))
    out.ok = out.problems.length === 0
    if (opts.brief) return { viewport: out.viewport, scheme: out.scheme, ok: out.ok, floating: out.floating, problems: out.problems, notes: out.notes, coverage: out.coverage.persistentPct }
    return out
  }
  window.__uxAudit = run
  return 'ux_audit installed'
})()
