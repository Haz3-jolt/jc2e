// flow_audit_probe.js: paste into the browser console (or the browser tool's javascript_exec) on a running game, BEFORE or right after "Start the game".
// Counts every blocking interaction the person performs and splits the waiting time. Re-run after flow changes: the target is gates/round <= 1 (see NOTES/flow_audit.md).
//
//   __A.ev     every click / key (t ms, label, class, zone, pending kind + seat kind at that moment)
//   __A.acts   every applied action (t, actor, seat kind, type)
//   __A.samp   state signature on change: stop(Table open)|cinema|dialog|who decides|turn|phase|pending kind
//   __auto(ms) autopilot: presses every gate it sees (Pace Confirm, cinema Continue / Next / Done) within ~120 ms, stops at the first human decision. Gate clicks are counted, not skipped.
//   __play(ms) like __auto but also clicks the first primary button of a human decision (lazy player); use __clk('label') for decisions that matter
//   __sum()    clicks per category and turn (below)
// Needs the dev handles: window.__jc (main.tsx) and window.__tbl (table/kit.tsx). The gate selectors are the CURRENT Step / cinema DOM; after the redesign add the new Wait / banner controls.
(() => {
  if (window.__A) return 'already'
  const A = (window.__A = { t0: performance.now(), ev: [], acts: [], samp: [], lastSig: '' })
  const now = () => Math.round(performance.now() - A.t0)
  const S = () => window.__jc.session
  const ctx = () => { const s = S(), st = s.state; return st ? { turn: st.turn, phase: st.phase, pk: st.pending && st.pending.kind, pp: st.pending && st.pending.player, pseat: st.pending ? s.seatKinds[st.pending.player] : null, nopt: s.options.length } : {} }
  const lab = (el) => ((el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40)) || el.getAttribute('aria-label') || el.getAttribute('title') || el.tagName
  const zone = (el) => { const z = el.closest('[data-hud],[data-pace],[role=dialog],[role=region],aside,section,header,nav'); return z ? ((z.getAttribute('data-hud') || z.getAttribute('data-pace') || z.getAttribute('role') || z.tagName) + '|' + (z.getAttribute('aria-label') || z.className || '').toString().slice(0, 40)) : '' }
  const rec = (e, type) => { const el = (e.target && e.target.closest && e.target.closest('button,[role=button],[role=tab],[role=radio],a,[tabindex],g,[data-hot]')) || e.target; A.ev.push({ t: now(), type, lab: type === 'key' ? e.key : lab(el), cls: ((el.getAttribute && el.getAttribute('class')) || '').toString().slice(0, 50), zone: type === 'key' ? '' : zone(el), trusted: e.isTrusted, c: ctx() }) }
  window.addEventListener('click', (e) => rec(e, 'click'), true)
  window.addEventListener('keydown', (e) => { if ([' ', 'Enter', 'Escape', 'ArrowRight', 'w', 'W'].includes(e.key)) rec(e, 'key') }, true)
  let last = 0
  window.__tbl.session.subscribe(() => { const s = S(); if (s.actions.length !== last) { if (s.actions.length > last) { for (let i = last; i < s.actions.length; i++) A.acts.push({ t: now(), actor: s.actors[i], kind: s.seatKinds[s.actors[i]], type: s.actions[i].type || JSON.stringify(s.actions[i]).slice(0, 40), n: i }) } else A.acts.push({ t: now(), undo: true }); last = s.actions.length } })
  setInterval(() => {
    const s = S(); const st = s.state; if (!st) return
    const stop = document.querySelector('[data-pace=stop]')
    const stopOpen = !!stop && !!stop.querySelector('button.pace-go:not([disabled]),button.pb-confirm:not([disabled])')
    const cin = !!document.querySelector('[data-hud=cinema],.cin-dim,.cin-disc.full,.cin-disc.card')
    const card = !!document.querySelector('.cin-dim')
    const dlg = !!document.querySelector('[role=dialog]:not(.cin-dim)')
    const ph = st.pending ? s.seatKinds[st.pending.player] : null
    const sig = [stop ? (stopOpen ? 'STOP' : 'stop-closing') : '-', cin ? (card ? 'CARD' : 'CIN') : '-', dlg ? 'DLG' : '-', ph || '-', st.turn, st.phase, st.pending && st.pending.kind].join('|')
    if (sig !== A.lastSig) { A.samp.push({ t: now(), sig }); A.lastSig = sig }
  }, 100)
  const vis = (b) => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' }
  const T = (b) => ((b.innerText || '').trim().replace(/\s+/g, ' ') || b.getAttribute('aria-label') || b.getAttribute('title') || '').slice(0, 40)
  window.__vis = vis; window.__T = T
  window.__gate = () => {
    const g = document.querySelector('[data-pace=stop] button.pace-go:not([disabled]),[data-pace=stop] button.pb-confirm:not([disabled])'); if (g) return ['pace', g]
    const c = document.querySelector('.cin-dim .cin-go'); if (c) return ['card', c]
    const n = document.querySelector('.cin-bar .cin-next'); if (n) return ['cin', n]
    return null
  }
  window.__clk = async (txt, sel = '#dock-panel button') => { const b = [...document.querySelectorAll(sel)].filter(vis).find((x) => T(x).toLowerCase().startsWith(txt.toLowerCase())); if (!b) return 'NOBTN ' + txt; b.click(); await new Promise((r) => setTimeout(r, 700)); return 'clicked ' + txt }
  window.__play = async (maxMs = 38000, lazy = true) => {
    const t0 = performance.now(); let n = 0, h = 0, lastId = -1, same = 0
    while (performance.now() - t0 < maxMs) {
      const s = __jc.session, st = s.state; if (!st || !st.pending) return 'over'; const p = st.pending
      const g = __gate(); if (g) { g[1].click(); n++; await new Promise((r) => setTimeout(r, 120)); continue }
      if (s.seatKinds[p.player] === 'human' && !document.querySelector('.cin-bar,.cin-dim')) {
        if (!lazy) return 'HUMAN ' + p.kind + ' gates=' + n
        if (p.id === lastId) { same++; if (same > 6) return 'STUCK ' + p.kind } else { same = 0; lastId = p.id }
        const b = [...document.querySelectorAll('#dock-panel .btn.primary')].filter(vis).find((x) => !x.disabled && !/^(Choose where|Close)/.test(T(x)))
        if (!b) return 'NOPRIMARY ' + p.kind
        b.click(); h++; await new Promise((r) => setTimeout(r, 500)); continue
      }
      await new Promise((r) => setTimeout(r, 120))
    }
    return 'timeout gates=' + n + ' humanclicks=' + h + ' ' + __A.lastSig
  }
  // classification of one click: G* = gate (the board game has no such thing), H = a decision click
  window.__cat = (e) => { const c = e.cls, l = e.lab; if (e.type === 'key') return 'key'; if (/pb-confirm|pace-go/.test(c)) return 'G1 pace Confirm'; if (/cin-go/.test(c) || l.startsWith('Continue Space')) return 'G2 cinema event-card Continue'; if (/Next Space/.test(l)) return 'G3 cinema Next'; if (/Done Space/.test(l)) return 'G4 cinema Done (last beat)'; if (/^Skip|Play on/.test(l)) return 'G5 cinema skip/play'; if (/Start the game/.test(l)) return 'setup'; return 'H decision click' }
  window.__sum = () => { const byTurn = {}, byPhase = {}; A.ev.forEach((e) => { const t = e.c.turn ?? 0, k = __cat(e); byTurn[t] = byTurn[t] || {}; byTurn[t][k] = (byTurn[t][k] || 0) + 1; if (k.startsWith('G')) { const p = t + ':' + (e.c.phase || ''); byPhase[p] = byPhase[p] || {}; byPhase[p][k] = (byPhase[p][k] || 0) + 1 } }); return JSON.stringify({ byTurn, byPhase }) }
  return 'ok'
})()
