Stand-ins for the LLM-agent code in the PLAYER-ONLY build (web/scripts/player_plugin.mjs swaps the real module for the file of the same name here; see web/NOTES/player_only.md).
They export only what the rest of the app imports, do nothing and bring in no agent code. The dev build never loads them.
