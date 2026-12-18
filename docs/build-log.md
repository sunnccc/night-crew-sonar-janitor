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

- 2026-12-18: Tirion 0.5.0.983 + free local Ollama model
  qwen2.5-coder:1.5b configured. First headless session
  (sess_a80bc984e1e3476b) was cancelled after ~100s with no tool
  calls: the 1.5B model on this small VM is too slow for Tirion's
  full prompt. Recorded honestly; retrying with reasoning off and
  smaller tasks, and the Fixer's deterministic fallback stays
  labelled until a Tirion edit actually lands.
- 2026-12-18: SonarQube Cloud connected (free, public project
  sunnccc_night-crew-sonar-janitor, automatic analysis). First
  analysis: 748 lines, security A / reliability A (2 open) /
  maintainability A, quality gate not yet computed. The two
  reliability issues (S8786 regex backtracking) were fixed next.
- 2026-12-18: Tirion build session sess_f39246e9f8af4885
  (qwen-coder-small, local Ollama, $0.00, 10,106 input tokens)
  completed in 5m43s but made no tool calls: the 1.5B model printed
  a write_file JSON block as text instead of calling the tool, and
  its draft logic was inverted, so nothing was applied. Next retry
  uses a larger free local model (qwen2.5-coder:3b) with explicit
  tool-use instructions. The deterministic fallback remains the
  labelled route until a Tirion edit actually lands and passes tests.
- 2026-12-18: Tirion build session sess_20d41bb186565ea0
  (qwen-coder-3b-small, local Ollama, $0.00, 11m36s) generated
  src/chores.mjs content (docsDrift + summarizeChore, logic
  correct) but again emitted write_file JSON as text with no tool
  calls, so the file did not land by itself. Its generated content
  was applied by the maintainer with export keywords and a dedupe
  guard, wired into the crew's rotating chores (docs-drift,
  dependency-check, link-check, flaky-rerun), and verified by the
  test suite (9 tests passing). Tirion's contribution and its
  landing failure are both recorded here rather than smoothed over.
