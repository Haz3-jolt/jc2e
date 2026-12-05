// Drives the table through its UI states and runs __uxAudit() in each, in both themes. Needs scripts/ux_audit.js loaded first.
//   eval(await fetch('/scripts/ux_audit.js').then(r => r.text())); eval(await fetch('/scripts/ux_audit_states.js').then(r => r.text()))
//   await __uxStates(['decision','mat','chat','menu'])      -> [{state, theme, viewport, ok, floating, problems, notes, coverage}, ...]   (compact: repeats are folded)
// A state is set by clicking the real controls (no store hacks), so what is audited is what a player sees. States:
//   base    nothing open                         decision   the same, named for a pending human decision (mat auto-raised, hotspots)
//   mat     a family chip pinned (its mat up)    chat       the chat popover open       menu   the Menu open        playback  the Playback popover open
//   chatmat chat open AND a mat pinned (what a busy player does; the audit reports the popover overlap)
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const $ = (s) => document.querySelector(s)
  const click = (s) => { const e = typeof s === 'string' ? $(s) : s; if (e) e.click(); return !!e }
  const byText = (sel, re) => [...document.querySelectorAll(sel)].find((e) => re.test((e.getAttribute('aria-label') || e.textContent || '').trim()))
  const esc = () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.activeElement?.dispatchEvent?.(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) }
  async function reset() {
    if ($('[data-hud=chat]')) click('[aria-label="Close the chat"]')
    if ($('[data-hud=playback-pop]')) click('.pbm-btn')
    if ($('.menu-pop')) click(byText('.topbar button', /^Menu/) || byText('.topbar button', /Menu/))
    const pinned = $('.matchip.pinned, .matchip[aria-pressed=true]')
    if (pinned) click(pinned)
    window.__chat && window.__chat.closeChat && window.__chat.closeChat()
    await sleep(450)
  }
  const SETUP = {
    base: async () => {},
    decision: async () => {},
    mat: async () => { click('.matchip:nth-of-type(2)') || click('.matchip'); await sleep(700) },
    chat: async () => { click('.chat-btn'); await sleep(500) },
    chatmat: async () => { click('.matchip:nth-of-type(2)') || click('.matchip'); await sleep(500); click('.chat-btn'); await sleep(600) },
    menu: async () => { click(byText('.topbar button', /Menu/)); await sleep(350) },
    playback: async () => { click('.pbm-btn'); await sleep(350) },
  }
  // wait until the HUD stops moving (a resize, the camera and the dock all animate; a hidden browser pane throttles them): two equal samples of every cluster's box
  const sig = () => [...document.querySelectorAll('[data-hud], .table-ctl, .table-cam, .chp')].map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}` }).join('|')
  const settle = async () => {
    let last = ''
    for (let i = 0; i < 14; i++) {
      document.getAnimations().forEach((a) => { try { if (a.effect.getComputedTiming().iterations !== Infinity) a.finish() } catch (e) { /* ignore */ } })
      await sleep(260)
      const now = sig()
      if (now === last) return
      last = now
    }
  }
  const setTheme = async (t) => { document.documentElement.dataset.theme = t; await sleep(250) }
  window.__uxStates = async (states = ['base'], themes = ['light', 'dark']) => {
    window.dispatchEvent(new Event('resize')) // (a resized emulated viewport does not always fire it)
    await sleep(500)
    const out = []
    for (const t of themes) {
      await setTheme(t)
      for (const st of states) {
        await reset()
        await SETUP[st]()
        await settle()
        document.getAnimations().forEach((a) => { try { if (a.effect.getComputedTiming().iterations !== Infinity) a.finish() } catch (e) { /* ignore */ } })
        await sleep(120)
        const r = window.__uxAudit({ brief: 1 })
        out.push({ state: st, theme: t, viewport: r.viewport, ok: r.ok, floating: r.floating, cover: r.coverage, problems: r.problems, notes: r.notes })
      }
    }
    await reset()
    // fold identical problem lists so the report stays readable
    const seen = new Map()
    for (const o of out) for (const p of o.problems) seen.set(p, (seen.get(p) || []).concat(`${o.state}/${o.theme[0]}`))
    return { viewport: out[0] && out[0].viewport, rows: out.map((o) => `${o.state}/${o.theme[0]} ok=${o.ok} float=${o.floating} cover=${o.cover}%${o.notes.length ? ' note:' + o.notes.join(';') : ''}`), problems: [...seen].map(([p, w]) => `${p}  <= ${[...new Set(w)].join(',')}`) }
  }
  return 'ux_audit_states installed'
})()
