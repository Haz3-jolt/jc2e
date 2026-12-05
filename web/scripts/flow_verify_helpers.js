// flow_verify_helpers.js: the autopilot used by NOTES/flow_verify.md. Load on a running game:
//   (0,eval)(await fetch('/scripts/flow_verify_helpers.js').then(r => r.text()))
// Needs flow_audit_probe.js, ux_audit.js and ux_audit_states.js (this file loads them). After this the autopilot NEVER presses a gate (__gate is null): it only takes the
// person's own decisions, so any Confirm / cinema button / forced step the table still asks for shows as a click in __A.ev (and __forced).
//   __play2(ms)     lazy player: takes the primary / first sensible button of a human decision; waits 1.6 s before touching a one-option step (the table takes those itself)
//   __chair()       Chairman: Spread evenly + Pay out
//   __dragTest(srcSelector, pickPad, 'mouse' | 'touch')   synthetic pointer drag of a [data-drag-src] piece onto a .dg-pad
//   __dyn           the UX audit (brief) at every new dynamic state (note, frozen, cinema bar / card, toast, drag), __notes the negotiation notes seen
(() => {
  return (async () => {
    const run = async (u) => (0, eval)(await fetch(u + '?' + Date.now()).then((r) => r.text()))
    await run('/scripts/flow_audit_probe.js')
    await run('/scripts/ux_audit.js')
    await run('/scripts/ux_audit_states.js')
    window.__gate = () => null
    window.__lag = []
    window.__forced = []
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    window.__play2 = async (maxMs = 50000) => {
      const t0 = performance.now(); let h = 0, lastId = -1, seen = 0, rep = 0
      while (performance.now() - t0 < maxMs) {
        const s = __jc.session, st = s.state
        if (!st || !st.pending) return 'over'
        const p = st.pending
        if (s.seatKinds[p.player] === 'human' && !document.querySelector('.cin-bar,.cin-dim')) {
          if (p.id !== lastId) { lastId = p.id; seen = performance.now(); rep = 0 } else rep++
          if (rep > 6) return 'STUCK ' + p.kind
          if (s.options.length === 1 && p.kind !== 'crown_favor' && performance.now() - seen < 1600) { await sleep(100); continue }
          if (s.options.length === 1 && p.kind !== 'crown_favor') __forced.push(p.kind + ' STILL PENDING')
          const bs = [...document.querySelectorAll('#dock-panel button')].filter(window.__phoneAll ? () => true : __vis).filter((x) => !x.disabled && !/dk-tab|dk-close|step|ghost|cthumb|sheet-grip|peek-nav/.test(x.getAttribute('class') || '') && !/^(Choose where|Close|Undo|Clear|Spread|Skip|Borrow|Off|Turn on|More|Brief)/.test(__T(x)))
          const b = bs.find((x) => x.classList.contains('primary')) || bs.find((x) => /pv-opt|ev-cand-row|ord-btn|mil-opt/.test(x.getAttribute('class') || '')) || bs.find((x) => /^(Finish|Done|No |Continue)/.test(__T(x))) || bs[0]
          if (!b) { if (performance.now() - seen > 4000) return 'NOBTN ' + p.kind; await sleep(100); continue }
          __lag.push([p.kind, Math.round(performance.now() - seen)]); b.click(); h++; await sleep(600); continue
        }
        await sleep(120)
      }
      const st = __jc.session.state
      return 'timeout t' + st.turn + ' ' + st.phase + ' h=' + h
    }
    window.__chair = async () => {
      const p = __jc.session.state.pending
      if (p && p.kind === 'ops_chairman_action' && __jc.session.seatKinds[p.player] === 'human') {
        const vis = window.__phoneAll ? () => true : __vis
        const sp = [...document.querySelectorAll('#dock-panel .btn')].filter(vis).find((b) => /^Spread/.test(__T(b)))
        if (sp) { sp.click(); await sleep(500) }
        const po = [...document.querySelectorAll('#dock-panel .btn')].filter(vis).find((b) => /^Pay out/.test(__T(b)))
        if (po) { po.click(); await sleep(500); return true }
      }
      return false
    }
    window.__dragTest = async (srcSel, pick, type = 'mouse', steps = 14) => {
      const src = document.querySelector(srcSel); if (!src) return 'nosrc'
      const r = src.getBoundingClientRect(); let x = r.x + r.width / 2, y = r.y + r.height / 2; const pid = type === 'touch' ? 7 : 1
      const ev = (t, x, y) => window.dispatchEvent(new PointerEvent(t, { pointerId: pid, pointerType: type, isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: t === 'pointerup' ? 0 : 1, button: t === 'pointerdown' ? 0 : -1 }))
      src.dispatchEvent(new PointerEvent('pointerdown', { pointerId: pid, pointerType: type, isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: 1, button: 0 }))
      for (let i = 1; i <= 4; i++) { ev('pointermove', x + i * 6, y - i * 6); await sleep(40) }
      x += 24; y -= 24; await sleep(900)
      const pads = [...document.querySelectorAll('.dg-pad')].map((p) => ({ n: p.getAttribute('data-drop'), l: p.innerText, r: p.getBoundingClientRect() }))
      const t = pick(pads); if (!t) { ev('pointerup', x, y); return JSON.stringify({ pads: pads.map((p) => p.n + '|' + p.l) }) }
      const tx = t.r.x + t.r.width / 2, ty = t.r.y + t.r.height / 2
      for (let i = 1; i <= steps; i++) { ev('pointermove', x + (tx - x) * i / steps, y + (ty - y) * i / steps); await sleep(30) }
      await sleep(200); ev('pointerup', tx, ty); await sleep(800)
      return JSON.stringify({ dropped: t.n + '|' + t.l, pads: pads.map((p) => p.l), n: __jc.session.actions.length, toast: (document.querySelector('[class*=undo-toast]') || {}).innerText })
    }
    window.__dyn = []
    let last = ''
    setInterval(() => {
      const k = [document.querySelector('[data-pace=note]') ? 'note' : '', document.querySelector('[data-pace=waiting]') ? 'frozen' : '', document.querySelector('.cin-bar') ? 'cinbar' : '', document.querySelector('.cin-dim') ? 'card' : '', document.querySelector('[class*=undo-toast]') ? 'toast' : '', document.querySelector('.dg-ghost') ? 'drag' : ''].filter(Boolean).join('+')
      if (k && k !== last) { try { const r = __uxAudit({ brief: 1 }); __dyn.push({ k, vp: innerWidth + 'x' + innerHeight, scheme: r.scheme, ok: r.ok, problems: r.problems, notes: (r.notes || []).slice(0, 3), t: Math.round(performance.now() - __A.t0) }) } catch (e) { __dyn.push({ k, err: String(e) }) } }
      last = k
    }, 400)
    window.__notes = []
    let cur = null
    setInterval(() => {
      const n = document.querySelector('[data-pace=note]')
      if (n && !cur) cur = { t: Math.round(performance.now() - __A.t0), kind: n.getAttribute('data-kind'), head: (n.querySelector('.pb-head') || {}).innerText }
      else if (!n && cur) { cur.dur = Math.round(performance.now() - __A.t0) - cur.t; __notes.push(cur); cur = null }
    }, 200)
    return 'flow_verify helpers ready'
  })()
})()
