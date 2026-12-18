import { spawnSync } from "node:child_process";

/**
 * The bridge to Tirion, Sonar's coding agent. The Omega Fixer agent
 * calls Tirion headlessly (`tirion --prompt ...`) for each safe issue,
 * exactly the pattern the Night Shift brief suggests. Tirion needs a
 * model: a free local one via Ollama is the supported route here, and
 * no paid model is ever required. When Tirion or its model is not
 * available, `runTirionFix` reports that plainly and the caller falls
 * back to the deterministic safe-fixer, labelled as such in the log.
 */

export function tirionCandidates(env = process.env) {
  const candidates = [env.TIRION_BIN, "tirion"];
  if (env.HOME) candidates.push(`${env.HOME}/.local/bin/tirion`);
  return [...new Set(candidates.filter(Boolean))];
}

export function tirionAvailable(bin, spawnImpl = spawnSync) {
  const candidates = bin ? [bin] : tirionCandidates();
  for (const candidate of candidates) {
    const probe = spawnImpl(candidate, ["--version"], { encoding: "utf8", timeout: 15000 });
    if (!probe.error && probe.status === 0) {
      return { available: true, bin: candidate, version: (probe.stdout || "").trim().split("\n")[0] || null };
    }
  }
  return { available: false, bin: null, version: null };
}

export function buildTirionPrompt(issue) {
  return [
    `Fix exactly one code-quality issue and nothing else.`,
    `File: sample-target/${issue.file}, line ${issue.line}.`,
    `Rule: ${issue.sonarRule} (${issue.rule}). ${issue.message}`,
    `Make the smallest change that resolves it, keep behaviour identical,`,
    `do not reformat unrelated code, and run the tests if you can.`,
  ].join("\n");
}

export function runTirionFix(issue, { cwd, bin, spawnImpl = spawnSync } = {}) {
  bin = bin || tirionAvailable(undefined, spawnImpl).bin || "tirion";
  const prompt = buildTirionPrompt(issue);
  const run = spawnImpl(bin, ["--prompt", prompt], {
    cwd,
    encoding: "utf8",
    timeout: 3 * 60 * 1000,
  });
  if (run.error) {
    return { ok: false, route: "tirion", reason: `tirion could not start: ${run.error.message}` };
  }
  if (run.status !== 0) {
    const tail = (run.stderr || run.stdout || "").trim().split("\n").slice(-3).join(" ");
    return { ok: false, route: "tirion", reason: `tirion exited ${run.status}: ${tail}` };
  }
  return { ok: true, route: "tirion", summary: (run.stdout || "").trim().split("\n").slice(-3).join(" ") };
}
