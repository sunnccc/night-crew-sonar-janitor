# Tirion + Omega feedback (draft for the submission form)

## Tirion
- What worked: one-command install on Linux, headless `--prompt`
  mode is exactly what an Omega worker needs, provider list made
  the free local Ollama route discoverable, `tirion doctor` and
  `tirion providers show ollama` gave clear next steps.
- What broke: with a free local 1.5B model on a small VM, a first
  headless session produced no tool calls in ~100s and had to be
  cancelled. The prompt/context Tirion sends is large for small
  local models; a "small model" mode (trimmed system prompt, fewer
  tools) would make the free route real for hackathon hardware.
- Missing: a documented way to cap context/tool set per headless
  run, and a machine-readable result (files changed, diff) from
  `--prompt` so an orchestrator can verify the edit landed.

## Omega
- What worked: `defineWorkflow` + tool/agent steps, checkpoint
  after every superstep with `onEvent`, `runner.resume` continuing
  exactly where a SIGKILLed process stopped, echo model for
  keyless first runs, cookbook recipes 39/41 matched the real API.
- What broke: step results expose content differently in templates
  (`nodes.x.content`) vs the JS result object (`steps[].output` /
  `toolResult.content`), which cost debugging time. The
  tool-journal-absent warning is loud but the fix path is unclear
  for a first project.
- Missing: a tiny "nightly agent" starter that wires checkpoint
  persistence + resume + a run log together, since that is the
  pattern every long-running agent needs first.
