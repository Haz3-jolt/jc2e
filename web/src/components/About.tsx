// "About & credits": who made the game, what this app is, and the licence it is shared under. Shown from the Setup footer and the Menu in the player-only build (a modal: registerModal('about')).
import { openModal } from '../ui.js'
import '../styles/about.css'

export const CC_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/'
export const openAbout = (): void => openModal({ kind: 'about' })

function Ext(p: { href: string; children: string }) {
  return <a href={p.href} target="_blank" rel="noopener noreferrer">{p.children}</a>
}

export function AboutModal() {
  return (
    <div class="about">
      <h2>About &amp; credits</h2>
      <p class="about-lead">
        <b>John Company, Second Edition</b> is a board game by <b>Cole Wehrle</b>, published by <b>Wehrlegig Games LLC</b>. This is an unofficial, fan-made, free digital adaptation of it.
        Please buy the real game if you can: the print-and-play files this was built from are Wehrlegig&rsquo;s gift to its fans.
      </p>

      <h3>The game</h3>
      <ul class="about-credits">
        <li><b>Game design, graphic design and research:</b> Cole Wehrle</li>
        <li><b>Development:</b> Drew Wehrle (Second Edition), Chas Threlkeld (First Edition)</li>
        <li><b>Design of the Crown</b> (the solo and two-player automaton): Richard Wilkins</li>
        <li><b>Art:</b> Janek Lipi&#324;ski (board, portraits, icons, textures), Amita Pai (ganjifa paintings), Amarjeet Bitke and Corey DeVore (sculpts)</li>
        <li><b>Editor:</b> Travis D. Hill</li>
        <li><b>Tabletop Simulator module:</b> Drew Wehrle</li>
        <li><b>Playtesting:</b> the many testers named on the credits page of the official rulebook</li>
      </ul>
      <p class="small muted">Credits as printed in <i>John Company: Second Edition</i>, Rules of Play, p. 47. &copy; Wehrlegig Games. Published by Wehrlegig Games LLC.</p>

      <h3>This adaptation</h3>
      <p>
        The rules engine, the table and everything you click on were written for this adaptation by a fan, from the rulebook, the Crown Handbook, the player aids and the card files. It is <b>not</b> made, checked, endorsed or sponsored
        by Wehrlegig Games or by any of the people above, and any mistakes in how the rules are played here are ours, not theirs. If the rulebook and this app ever disagree, the rulebook is right. The rules lookup (Ctrl / Cmd-click anything) opens the real rulebook pages.
      </p>
      <p><b>Changes made:</b> the digital adaptation as a whole (rules implemented as code, a single on-screen table, pass-and-play privacy screens, a Crown automaton driven by the Handbook); the artwork (board, cards, tokens, tiles, family boards, icons) is cropped from the print-and-play files, laid out afresh, and re-encoded as smaller WebP images; the two rulebook PDFs shipped with the app are smaller re-renderings of the official files. Short rule excerpts shown in-game are copied word for word from the rulebook; the plain-language summaries are ours.</p>

      <h3>Licence: free, non-commercial, share-alike</h3>
      <p>
        John Company: Second Edition, its print-and-play files and this adaptation are licensed under the <Ext href={CC_URL}>Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International</Ext> licence (CC BY-NC-SA 4.0).
      </p>
      <ul class="about-credits">
        <li><b>Attribution:</b> keep this credit, link the licence, and say what you changed.</li>
        <li><b>NonCommercial:</b> do not sell this app or its art, put it behind a payment or advertising, or use it for commercial advantage.</li>
        <li><b>ShareAlike:</b> if you remix or build on it, share your version under the same licence.</li>
      </ul>
      <p class="small muted">This summary is not the licence: the legal text is at <Ext href={CC_URL}>{CC_URL}</Ext>. The app is free, has no accounts, no ads and no tracking; it makes no network calls while you play, and a game is saved only in this browser.</p>

      <h3>Software</h3>
      <p class="small">Built with <Ext href="https://preactjs.com/">Preact</Ext> (MIT licence) and bundled with esbuild. Everything else in this app is the work described above.</p>
    </div>
  )
}
