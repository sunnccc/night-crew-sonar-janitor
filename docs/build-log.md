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

## Quality gate ERROR on 2026-12-18, explained and fixed

- The gate really was OK when first checked after the S8786 fixes,
  and the reporter's `quality gate: ERROR` later that day was also
  correct — no token or API-scope difference. Commit ee2ccad (the
  Tirion-generated chores wiring) added `spawnSync("npm", ...)` for
  the dependency check; Sonar rule javascript:S4036 flagged the
  PATH-resolved executable as a vulnerability in src/crew.mjs,
  dropping new-code security rating to B (2) and failing the gate
  (`new_security_rating` actualValue 2, threshold 1, verified via
  the public qualitygates API; 1 open issue).
- Fix in commit 44560b2: dependency-check now reads the npm
  registry over HTTPS instead of spawning `npm` through PATH.
  After the push, automatic analysis cleared the issue and the
  gate returned to OK (0 open issues), which the night run's
  verifier then read directly in 15 of 26 cycles (the other 11
  cycles hit network drops on this VM and logged
  `unreachable (fetch failed)` rather than guessing).

## Night run 2026-12-19 (the >=6h unattended evidence)

- Decision: clean rerun, not resume of the 2026-12-18 attempts.
  Resuming would have appended to a log with a ~12h death gap;
  instead the died attempts were backed up untouched to
  runs/attempts-2026-12-18-died/, the fixture was reset, and a
  fresh 26-cycle shift started 2026-12-18T18:57:42Z
  (2026-12-19 07:57 NZDT) with
  `SONAR_PROJECT_KEY=sunnccc_night-crew-sonar-janitor node src/main.mjs --mode night --hours 6.5`.
- The host VM restarted four times during the shift (uptime reset
  each time; process SIGTERM at cycles 5, 10, 17 and 24
  boundaries). Each time the shift was resumed in-session from
  saved state / Omega checkpoint within minutes, ledger preventing
  rework. First resume reused `--hours 6.5`, which the program
  interprets as 26 more cycles from the resume point; after the
  second restart that would never converge, so later resumes used
  `--cycles <remaining to 26> --interval-sec 900`. All of this is
  visible in runs/night-2026-12-19.log; no timestamps were edited.
- Result: `shift complete` 2026-12-19T02:51:17Z (15:51 NZDT),
  span 7h53m, 26/26 cycles succeeded, tests passed every cycle,
  morning report runs/morning-report-2026-12-19.md. Cycle 1:
  scouted 8 (7 local-scan + 1 SonarQube Cloud), fixed 3, reported
  3 for a human (empty catch, TODO debt, and the then-open S4036).
  Tirion 0.5.0.983 was called headlessly per safe issue and
  refused this VM's group-writable home directory
  (`other accounts can rename or replace ~/.tirion/workspaces`);
  changing home permissions was not safe on this shared VM, so
  the deterministic fallback ran and is labelled as such.
  Reporter model: Omega echo (free, offline), labelled in log.
- Test suite after the shift: 9/9 passing.
