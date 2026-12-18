# Night Crew — Sonar Debt Janitor

A small team of AI agents that takes the night shift on tech debt:
they read SonarQube issues, hand the safe ones to Tirion to fix,
verify with tests and the SonarQube quality gate, and leave a
morning report. Built for the WeMakeDevs Night Shift hackathon
(Dec 17–23, 2026): **built with Tirion, run on Omega.**

## How it works

1. **Scout** (Omega agent) — reads open issues from SonarQube Cloud
   (public API) and from the bundled sample target, ranks the safe,
   mechanical ones first.
2. **Fixer** (Omega agent) — hands each safe issue to Tirion
   headlessly (`tirion --prompt ...`) and records exactly what
   changed. If Tirion or a model is unavailable, a deterministic
   safe-fixer runs instead and the log says so plainly.
3. **Verifier** (Omega agent) — runs the test suite and checks the
   SonarQube quality gate. A fix is only accepted when tests pass
   and the gate stays green.
4. **Reporter** (Omega agent) — writes the morning report: what was
   fixed, what was skipped and why, what needs a human.

Progress is checkpointed to disk after every step (Omega workflow
checkpoints plus an idempotent side-effect ledger), so killing the
process mid-job and restarting resumes from the last saved step
without redoing finished work — the pull-the-plug test.

## Run it

Requires Node.js 22.18+.

```sh
npm install
npm test            # unit tests
npm run demo        # short end-to-end run on the sample target
npm run night       # long unattended run, timestamped log in runs/
```

Optional: install Tirion and a free local model (Ollama) so the
Fixer can call `tirion --prompt`. Without them the deterministic
safe-fixer still runs and every log line is labelled with which
route was taken. No paid model is ever required.

## Layout

- `src/` — Omega workflow, agents, tools, checkpoint/ledger code
- `sample-target/` — a small JS project with typical Sonar-style
  issues and tests, used for the demo and the long run
- `runs/` — timestamped run logs and morning reports
- `test/` — unit tests

## Tools disclosure

Built with Tirion (Sonar's coding agent) as the main tool, running
on Omega (`@future-agi/omega-core`). Other AI assistance used for
planning and review is disclosed here as required; see
`docs/build-log.md` for the session-by-session record.
