# Night Crew — Sonar Debt Janitor

A small team of AI agents that takes the night shift on tech debt:
they read SonarQube issues, hand the safe ones to Tirion to fix,
verify with tests and the SonarQube quality gate, and leave a
morning report. Built for the WeMakeDevs Night Shift hackathon
(Dec 17–23, 2026): **Tirion in the loop, run on Omega**
(Tirion sessions and their honest outcomes: `docs/build-log.md`).

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=sunnccc_night-crew-sonar-janitor&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=sunnccc_night-crew-sonar-janitor)

SonarQube Cloud project (main branch):
https://sonarcloud.io/project/overview?id=sunnccc_night-crew-sonar-janitor

## How it works

Four roles hand work to each other in one Omega workflow
(`@future-agi/omega-core`, checkpoints after every superstep):

1. **Scout** (Omega tool step) — reads open issues from SonarQube
   Cloud's public API when `SONAR_PROJECT_KEY` is set, plus a small
   local scanner over the target directory covering the same
   mechanical rule families (loose equality, `var`, empty catch,
   leftover console output, TODO debt). Local findings are labelled
   `source: "local-scan"` in every log line, never passed off as
   Sonar output. Safe mechanical fixes are ranked first.
2. **Fixer** (Omega tool step) — hands each safe issue to Tirion
   headlessly (`tirion --prompt ...`, on by default; `--no-tirion`
   opts out). If Tirion edits the file, its edit is kept as-is and
   the ledger records `route: "tirion"`. If Tirion or its model is
   unavailable or changes nothing, a deterministic safe-fixer runs
   instead and the log says so plainly (`route: "deterministic"`).
   Issues that need judgement (empty catch, TODO debt, Sonar issues
   outside the known mechanical rules) are reported for a human,
   never guessed at.
3. **Verifier** (Omega tool step) — runs the test suite and reads
   the SonarQube quality gate. If tests fail, every file touched
   this cycle is rolled back to its pre-cycle state and the fixes
   are not accepted.
4. **Reporter** (Omega agent step) — summarises the cycle facts;
   the crew writes them to a morning report in `runs/`.

Progress is checkpointed to disk after every superstep, and an
append-only ledger records every finished fix, so killing the
process mid-job and restarting resumes from the last saved step
without redoing finished work — the pull-the-plug test. A night run
also saves its next cycle number, so a restart continues the shift
instead of starting over.

## Run it

Requires Node.js 22.18+.

```sh
npm install
npm test                 # unit + full-cycle tests
npm run reset-fixture    # restore the dirty sample + clear run state
npm run demo             # one short end-to-end cycle on the sample
npm run night            # unattended long run (6.5h, log in runs/)
```

The demo edits `sample-target/pricing.mjs` (that is the point);
run `npm run reset-fixture` to restore it before running again.
`sample-target/` is an intentionally dirty fixture, which is why
`sonar-project.properties` excludes it from Sonar analysis of the
product code in `src/`.

### Pull-the-plug test

```sh
npm run reset-fixture
NIGHT_CREW_STEP_DELAY_SEC=8 npm run demo   # kill it (Ctrl-C / SIGKILL) during the verifier hold
npm run demo                              # resumes from the Omega checkpoint, fixes are not redone
```

Watch for `resuming cycle 1 from saved Omega checkpoint` and check
`runs/ledger.jsonl`: fix timestamps predate the kill.

### Configuration (all optional, no paid model ever)

| Variable | Meaning |
|---|---|
| `SONAR_PROJECT_KEY` | SonarQube Cloud project key; enables issue + quality-gate reads |
| `OLLAMA_MODEL` | Free local model for the Reporter agent, e.g. `qwen2.5-coder:1.5b` |
| `OLLAMA_BASE_URL` | Default `http://localhost:11434/v1` |
| `TIRION_BIN` | Tirion binary path if not on `PATH` or in `~/.local/bin` |

Without `OLLAMA_MODEL`, the Reporter runs on Omega's built-in echo
model (free, offline) and the log labels it as such. Tirion needs a
model too: a free local one via Ollama is the supported route.

## Layout

- `src/` — Omega workflow (`crew.mjs`), Scout (`issues.mjs`),
  safe-fixers (`fixers.mjs`), Tirion bridge (`tirion.mjs`),
  rotating chores (`chores.mjs`, generated in a Tirion session),
  ledger (`ledger.mjs`), entry point (`main.mjs`)
- `sample-target/` — dirty fixture the crew fixes at runtime
- `runs/` — timestamped run logs, ledger, checkpoints, morning reports
- `test/` — unit tests plus a full Omega cycle test
- `docs/build-log.md` — tools disclosure and Tirion session record

## Night run evidence (2026-12-19)

`runs/night-2026-12-19.log` is one full night shift: started
2026-12-18T18:57:42Z, `shift complete` 2026-12-19T02:51:17Z —
7h53m across 26 cycles (900s sleep between cycles), every cycle's tests
passed, final morning report in `runs/morning-report-2026-12-19.md`.
Honest wrinkles, all visible in the log: the host VM restarted four
times mid-shift (killing the process each time); each restart
resumed from the saved state/checkpoint (`resuming night run at
cycle 5/10/17/24`) without redoing finished fixes, which is the
pull-the-plug behaviour working as designed, not a single
uninterrupted process. Cycle 1 fixed 3 sample issues and reported 3
for a human; Tirion was really called per safe issue but refused
this machine's group-writable home directory, so those fixes are
labelled `deterministic` fallback in the log. The SonarQube quality
gate read OK in 15 cycles and `unreachable (fetch failed)` in 11
(network drops on this VM); it is OK on the main branch now — see
`docs/build-log.md` for the ERROR it briefly showed on 2026-12-18
and the fix. The two earlier attempts that died on 2026-12-18 are
kept under `runs/attempts-2026-12-18-died/`, not deleted. Before
running the demo or another shift yourself, run
`npm run reset-fixture` to restore the dirty sample and clear the
committed run state.

## Tools disclosure

Built around Tirion (Sonar's coding agent) and running on Omega:
Tirion generated `src/chores.mjs` in a logged session and is
called headlessly per safe issue at runtime.
Other AI assistance used for planning, drafting and review is
disclosed in `docs/build-log.md`, session by session, as the
hackathon rules require.
