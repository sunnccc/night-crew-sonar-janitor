# Build log (tools disclosure)

Night Shift rules allow other AI tools when Tirion is the main tool
and the others are listed. This file is that list, kept honestly.

- 2026-12-18: Project scaffold, Omega workflow (Scout/Fixer/Verifier/
  Reporter), deterministic safe-fixers, ledger/checkpoint resume and
  tests drafted with AI assistance and verified by running them
  (7 unit tests, one full demo cycle: 7 issues scouted, 3 fixed,
  2 reported for a human, tests passed).
- Tirion 0.5.0.983 installed the same day; the Fixer calls
  `tirion --prompt` headlessly when a free local model (Ollama) is
  configured. Sessions where Tirion writes or revises code are
  recorded below as they happen, with what it changed.
- Omega: `@future-agi/omega-core` 1.5.0, workflow checkpoints after
  every superstep, echo model by default (free, offline), local
  Ollama model when `OLLAMA_MODEL` is set. No paid model is used.

## Tirion sessions

(appended as they run)
