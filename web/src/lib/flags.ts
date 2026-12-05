// Build flags. PLAYER_ONLY is a compile-time constant: the player-only build (scripts/build_static.mjs) defines `globalThis.__PLAYER_ONLY__ = true` with esbuild, so every
// `if (PLAYER_ONLY)` branch is folded and the LLM agent code never reaches the bundle (scripts/player_plugin.mjs swaps agents/* for agents/stub/*). The dev server, the tests and
// every other tool leave it undefined: PLAYER_ONLY is false and the app behaves exactly as before. See NOTES/player_only.md.
export const PLAYER_ONLY: boolean = (globalThis as { __PLAYER_ONLY__?: unknown }).__PLAYER_ONLY__ === true
