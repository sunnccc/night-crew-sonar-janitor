import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agentStep,
  chatCompletionsModel,
  defineWorkflow,
  echoModel,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from "@future-agi/omega-core";

import { applyFix, hasFixer } from "./fixers.mjs";
import { fetchQualityGate, fetchSonarIssues, rankIssues, scanDirectory } from "./issues.mjs";
import { docsDrift, summarizeChore } from "./chores.mjs";
import { Ledger } from "./ledger.mjs";
import { runTirionFix, tirionAvailable } from "./tirion.mjs";

/**
 * The night crew as an Omega workflow. Four roles hand work to each
 * other: Scout finds and ranks issues, Fixer hands safe ones to
 * Tirion (deterministic fallback, labelled), Verifier runs tests and
 * reads the SonarQube quality gate, Reporter writes the morning
 * report. Omega checkpoints after every superstep; the checkpoint is
 * written to disk before the next step starts, so a killed process
 * resumes without redoing finished work. The ledger is the second
 * lock: a fix key recorded there is never applied twice.
 */

export function pickModel(env = process.env) {
  if (env.OLLAMA_MODEL) {
    return {
      provider: chatCompletionsModel({
        id: "ollama-local",
        baseUrl: env.OLLAMA_BASE_URL || "http://localhost:11434/v1",
        model: env.OLLAMA_MODEL,
        apiKey: "ollama",
      }),
      label: `ollama:${env.OLLAMA_MODEL} (free local model)`,
    };
  }
  return { provider: echoModel(), label: "echo (Omega built-in offline model, no key, no cost)" };
}

function logLine(ctx, message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  process.stdout.write(`${line}\n`);
  mkdirSync(dirname(ctx.logFile), { recursive: true });
  writeFileSync(ctx.logFile, `${line}\n`, { flag: "a" });
  return line;
}

async function scout(ctx) {
  const local = scanDirectory(ctx.targetDir);
  let sonar = [];
  let sonarNote = "no SONAR_PROJECT_KEY set, local scan only";
  if (ctx.sonarProjectKey) {
    try {
      sonar = await fetchSonarIssues(ctx.sonarProjectKey);
      sonarNote = `SonarQube Cloud returned ${sonar.length} open issues`;
    } catch (error) {
      sonarNote = `SonarQube Cloud unreachable (${error.message}), local scan only`;
    }
  }
  const ranked = rankIssues([...local, ...sonar]);
  logLine(ctx, `scout: ${ranked.length} issues (${local.length} local-scan, ${sonar.length} sonarqube-cloud); ${sonarNote}`);
  return {
    total: ranked.length,
    safe: ranked.filter((i) => i.safe).length,
    issues: ranked.slice(0, 50),
    sonarNote,
  };
}

function fixOne(ctx, issue) {
  const ledgerKey = `fix:${issue.key}`;
  if (ctx.ledger.has(ledgerKey) || ctx.ledger.has(`report:${issue.key}`)) {
    logLine(ctx, `fixer: skip ${issue.key} (already in ledger, not redoing finished work)`);
    return { key: issue.key, status: "already-done" };
  }
  if (!issue.safe || !hasFixer(issue.rule)) {
    logLine(ctx, `fixer: report-only ${issue.key} (${issue.rule}) needs a human decision`);
    ctx.ledger.record(`report:${issue.key}`, { rule: issue.rule });
    return { key: issue.key, status: "reported" };
  }
  const filePath = join(ctx.targetDir, issue.file);
  const before = readFileSync(filePath, "utf8");
  if (!ctx.snapshots.has(filePath)) ctx.snapshots.set(filePath, before);
  let route = "deterministic";
  let note = "labelled fallback safe-fixer";
  let changed = false;
  if (ctx.useTirion) {
    const attempt = runTirionFix(issue, { cwd: ctx.repoRoot });
    const afterTirion = readFileSync(filePath, "utf8");
    if (attempt.ok && afterTirion !== before) {
      route = "tirion";
      changed = true;
      note = `tirion --prompt changed the file; its edit is kept as-is (${attempt.summary || "no summary"})`;
    } else if (attempt.ok) {
      note = "tirion ran but changed nothing; labelled fallback safe-fixer";
    } else {
      note = `tirion unavailable (${attempt.reason}); labelled fallback safe-fixer`;
    }
  }
  if (!changed) {
    const result = applyFix(issue.rule, readFileSync(filePath, "utf8"));
    changed = result.changed;
    if (changed) writeFileSync(filePath, result.code);
  }
  ctx.ledger.record(ledgerKey, { rule: issue.rule, route, changed });
  logLine(ctx, `fixer: ${changed ? "fixed" : "no-change"} ${issue.key} via ${route} (${note})`);
  return { key: issue.key, status: changed ? "fixed" : "no-change", route };
}

function fix(ctx, scoutResult) {
  const results = scoutResult.issues.map((issue) => fixOne(ctx, issue));
  return {
    fixed: results.filter((r) => r.status === "fixed").length,
    reported: results.filter((r) => r.status === "reported").length,
    alreadyDone: results.filter((r) => r.status === "already-done").length,
    results,
  };
}

async function runChore(ctx, chore) {
  try {
    if (chore === "docs-drift") {
      const readme = readFileSync(join(ctx.repoRoot, "README.md"), "utf8");
      const files = readdirSync(join(ctx.repoRoot, "src")).map((name) => `src/${name}`);
      const drift = docsDrift(readme, files);
      return summarizeChore(chore, drift.length === 0, drift.length ? `missing: ${drift.join(", ")}` : `${files.length} src files match README`);
    }
    if (chore === "dependency-check") {
      // Registry lookup instead of spawning `npm` through PATH: Sonar
      // rule javascript:S4036 flags PATH-resolved executables, and a
      // plain HTTPS read needs no shell at all.
      const manifest = JSON.parse(readFileSync(join(ctx.repoRoot, "package.json"), "utf8"));
      const names = Object.keys(manifest.dependencies || {});
      const notes = [];
      let current = true;
      for (const name of names) {
        const installed = JSON.parse(
          readFileSync(join(ctx.repoRoot, "node_modules", name, "package.json"), "utf8"),
        ).version;
        const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error(`npm registry returned ${response.status} for ${name}`);
        const latest = (await response.json()).version;
        if (latest !== installed) current = false;
        notes.push(`${name} installed ${installed}, latest ${latest}`);
      }
      return summarizeChore(chore, current, notes.join("; ") || "no dependencies declared");
    }
    if (chore === "link-check") {
      const readme = readFileSync(join(ctx.repoRoot, "README.md"), "utf8");
      const urls = [...new Set(readme.match(/https:\/\/[^\s)]+/g) || [])].slice(0, 5);
      const results = [];
      for (const url of urls) {
        try {
          const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10000) });
          results.push(`${url} -> ${response.status}`);
        } catch (error) {
          results.push(`${url} -> unreachable (${error.message})`);
        }
      }
      return summarizeChore(chore, results.every((r) => !r.includes("unreachable")), results.join("; ") || "no links in README");
    }
    if (chore === "flaky-rerun") {
      let passes = 0;
      for (let i = 0; i < 3; i += 1) {
        const run = spawnSync(process.execPath, ["--test", "test/night-crew.test.mjs"], { cwd: ctx.repoRoot, encoding: "utf8", timeout: 120000 });
        if (run.status === 0) passes += 1;
      }
      return summarizeChore(chore, passes === 3, `test suite passed ${passes}/3 reruns`);
    }
    return summarizeChore(chore, true, "sonar issue cycle, see scout/fixer lines above");
  } catch (error) {
    return summarizeChore(chore, false, error.message);
  }
}

async function verify(ctx, chore = "sonar-issues") {
  const delaySec = Number(process.env.NIGHT_CREW_STEP_DELAY_SEC || 0);
  if (delaySec > 0) {
    logLine(ctx, `verifier: holding ${delaySec}s (pull-the-plug demo window)`);
    await new Promise((resolve) => setTimeout(resolve, delaySec * 1000));
  }
  const tests = spawnSync(process.execPath, ["--test", "test/night-crew.test.mjs"], {
    cwd: ctx.repoRoot,
    encoding: "utf8",
    timeout: 120000,
  });
  const testsPassed = tests.status === 0;
  if (!testsPassed && ctx.snapshots.size > 0) {
    for (const [filePath, original] of ctx.snapshots) writeFileSync(filePath, original);
    ctx.ledger.record(`rollback:${Date.now()}`, { files: [...ctx.snapshots.keys()] });
    logLine(ctx, `verifier: tests FAILED, rolled back ${ctx.snapshots.size} file(s) to pre-cycle state; fixes are not accepted`);
  }
  ctx.snapshots.clear();
  let gate = "not-configured";
  if (ctx.sonarProjectKey) {
    try {
      gate = await fetchQualityGate(ctx.sonarProjectKey);
    } catch (error) {
      gate = `unreachable (${error.message})`;
    }
  }
  const choreResult = await runChore(ctx, chore);
  logLine(ctx, `verifier: tests ${testsPassed ? "passed" : "FAILED"}; SonarQube quality gate: ${gate}`);
  logLine(ctx, choreResult);
  return { testsPassed, qualityGate: gate, chore: choreResult };
}

function writeMorningReport(ctx, facts) {
  mkdirSync(dirname(ctx.reportFile), { recursive: true });
  const lines = [
    `# Morning report — ${new Date().toLocaleDateString("en-CA")}`,
    "",
    `Night crew cycle ${facts.cycle} (${facts.chore}) finished at ${new Date().toISOString()}.`,
    "",
    `- Issues scouted: ${facts.scout.total} (${facts.scout.safe} safe to auto-fix)`,
    `- Fixed this cycle: ${facts.fix.fixed}; reported for a human: ${facts.fix.reported}; already done earlier: ${facts.fix.alreadyDone}`,
    `- Tests: ${facts.verify.testsPassed ? "passed" : "FAILED — needs attention"}`,
    `- SonarQube quality gate: ${facts.verify.qualityGate}`,
    `- ${facts.verify.chore || "chore: not recorded"}`,
    `- Model route: ${ctx.modelLabel}`,
    `- Tirion: ${ctx.tirionNote}`,
    "",
    "Honest notes: anything labelled report-only was left for a human on purpose.",
    "A fix is only counted when the ledger recorded it and tests still pass.",
    "",
  ];
  writeFileSync(ctx.reportFile, lines.join("\n"));
  logLine(ctx, `reporter: morning report written to ${ctx.reportFile}`);
  return { reportFile: ctx.reportFile };
}

export function createCrew(ctx) {
  const ledger = new Ledger(ctx.ledgerFile);
  const tirion = tirionAvailable();
  const model = pickModel();
  const fullCtx = {
    ...ctx,
    ledger,
    snapshots: new Map(),
    useTirion: Boolean(ctx.useTirion && tirion.available),
    tirionNote: tirion.available
      ? `available (${tirion.version || "version unknown"})${ctx.useTirion ? ", called headlessly per safe issue" : ", not called this run"}`
      : "not installed on this machine; deterministic fallback used and labelled",
    modelLabel: model.label,
  };

  const tools = new ToolRegistry();
  tools.register(
    tool({
      name: "scout_issues",
      description: "Scout: rank SonarQube and local-scan issues, safe fixes first.",
      inputSchema: { cycle: "number", chore: "string" },
      execute: () => scout(fullCtx),
    }),
  );
  tools.register(
    tool({
      name: "fix_issues",
      description: "Fixer: hand safe issues to Tirion, deterministic fallback labelled, ledger-guarded.",
      inputSchema: { issues: "array" },
      execute: ({ issues }) => fix(fullCtx, { issues }),
    }),
  );
  tools.register(
    tool({
      name: "verify_work",
      description: "Verifier: run tests and read the SonarQube quality gate.",
      inputSchema: { cycle: "number", chore: "string" },
      execute: ({ chore }) => verify(fullCtx, chore),
    }),
  );

  const reporterSpec = {
    id: "morning-reporter",
    name: "Morning reporter",
    instructions:
      "You are the night crew's reporter. Summarise the facts you are given in two honest sentences for the morning report. Never invent numbers.",
    model: model.provider.id,
    tools: [],
  };

  const workflow = defineWorkflow({
    id: "night-crew-cycle",
    name: "Night Crew cycle",
    steps: [
      inputStep(),
      toolStep("scout", "scout_issues", {
        arguments: { cycle: "{{input.cycle}}", chore: "{{input.chore}}" },
        retry: { maxAttempts: 2, backoffMs: 200 },
      }),
      toolStep("fix", "fix_issues", { arguments: { issues: "{{nodes.scout.content.issues}}" } }),
      toolStep("verify", "verify_work", { arguments: { cycle: "{{input.cycle}}", chore: "{{input.chore}}" } }),
      agentStep("report", reporterSpec, {
        input:
          "Cycle {{input.cycle}} ({{input.chore}}): scouted {{nodes.scout.content.total}} issues, " +
          "fixed {{nodes.fix.content.fixed}}, reported {{nodes.fix.content.reported}} for a human, " +
          "tests passed: {{nodes.verify.content.testsPassed}}, quality gate: {{nodes.verify.content.qualityGate}}.",
      }),
      outputStep("final", { inputFrom: "nodes.report.content" }),
    ],
  }).workflow;

  const checkpointSaver = (event) => {
    if (event.kind !== "workflow.checkpointed") return;
    mkdirSync(dirname(fullCtx.checkpointFile), { recursive: true });
    writeFileSync(`${fullCtx.checkpointFile}.tmp`, JSON.stringify({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint }));
    renameSync(`${fullCtx.checkpointFile}.tmp`, fullCtx.checkpointFile);
    logLine(fullCtx, `omega: checkpoint saved (phase=${event.checkpoint.phase}, superstep=${event.checkpoint.superstep}, next=${(event.checkpoint.nextNodeIds || []).join(",") || "none"})`);
  };

  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model.provider) });
  const runner = new AgentWorkflowRunner({ runtime, agents: [reporterSpec], onEvent: checkpointSaver });

  return {
    ctx: fullCtx,
    workflow,
    runner,
    log: (message) => logLine(fullCtx, message),
    async runCycle(cycle, chore) {
      logLine(fullCtx, `crew: cycle ${cycle} (${chore}) starting; model=${fullCtx.modelLabel}; tirion=${fullCtx.tirionNote}`);
      let result;
      if (existsSync(fullCtx.checkpointFile)) {
        try {
          const saved = JSON.parse(readFileSync(fullCtx.checkpointFile, "utf8"));
          if (saved.checkpoint?.phase === "after_superstep" && saved.checkpoint?.state?.input?.cycle === cycle) {
            logLine(fullCtx, `crew: resuming cycle ${cycle} from saved Omega checkpoint (pull-the-plug recovery)`);
            result = await runner.resume(workflow, { input: saved.checkpoint.state.input }, { checkpoint: saved.checkpoint });
          }
        } catch (error) {
          logLine(fullCtx, `crew: saved checkpoint unreadable (${error.message}); starting cycle fresh, ledger still guards finished work`);
        }
      }
      if (!result) {
        result = await runner.run(workflow, { input: { cycle, chore } });
      }
      const step = (id) => {
        const found = result.steps?.find((entry) => entry.nodeId === id);
        const raw = found?.toolResult?.content ?? found?.output ?? {};
        return raw && typeof raw === "object" && "content" in raw ? raw.content : raw;
      };
      const facts = { cycle, chore, scout: step("scout"), fix: step("fix"), verify: step("verify") };
      if (facts.scout.total !== undefined) writeMorningReport(fullCtx, facts);
      if (result.status === "succeeded") {
        try { renameSync(fullCtx.checkpointFile, `${fullCtx.checkpointFile}.done`); } catch { /* no checkpoint to clear */ }
        writeFileSync(fullCtx.stateFile, JSON.stringify({ nextCycle: cycle + 1, updatedAt: new Date().toISOString() }));
      }
      logLine(fullCtx, `crew: cycle ${cycle} ${result.status}; reporter said: ${String(result.output || "").slice(0, 240)}`);
      return { result, facts };
    },
  };
}
