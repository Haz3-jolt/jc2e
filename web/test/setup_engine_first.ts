// The engine's module registry must initialise before web code imports engine internals (main.tsx does the same): load it first in every test file.
import '../../engine/src/engine.js'
