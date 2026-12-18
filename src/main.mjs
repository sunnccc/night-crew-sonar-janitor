import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createCrew } from "./crew.mjs";

/**
 * Entry point.
 *   node src/main.mjs --mode demo                 one short cycle
 *   node src/main.mjs --mode night --hours 6.5    unattended long run
 *   node src/main.mjs --cycles 3 --interval-sec 5 pull-the-plug demo
 *
 * The long run rotates chores, checkpoints every Omega superstep,
 * and writes a timestamped log plus a morning report under runs/.
 * Kill it mid-cycle and start it again: the saved checkpoint and the
 * ledger resume the work without redoing finished fixes.
 */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHORES = ["sonar-issues", "docs-drift", "dependency-check", "link-check", "flaky-rerun", "sonar-issues"];

export function parseArgs(argv) {
  const args = { mode: "demo", hours: 6.5, cycles: null, intervalSec: null, useTirion: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--mode") args.mode = argv[++i];
    else if (arg === "--hours") args.hours = Number(argv[++i]);
    else if (arg === "--cycles") args.cycles = Number(argv[++i]);
    else if (arg === "--interval-sec") args.intervalSec = Number(argv[++i]);
    else if (arg === "--use-tirion") args.useTirion = true;
    else if (arg === "--no-tirion") args.useTirion = false;
  }
  return args;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  // Local calendar date for file names; log lines themselves stay UTC ISO.
  const stamp = new Date().toLocaleDateString("en-CA");
  const runsDir = join(repoRoot, "runs");
  const crew = createCrew({
    repoRoot,
    targetDir: join(repoRoot, "sample-target"),
    logFile: join(runsDir, `night-${stamp}.log`),
    reportFile: join(runsDir, `morning-report-${stamp}.md`),
    ledgerFile: join(runsDir, "ledger.jsonl"),
    checkpointFile: join(runsDir, "checkpoint.json"),
    stateFile: join(runsDir, "state.json"),
    sonarProjectKey: process.env.SONAR_PROJECT_KEY || "",
    useTirion: args.useTirion,
  });

  const totalCycles = args.cycles ?? (args.mode === "night" ? Math.max(1, Math.round(args.hours * 4)) : 1);
  const intervalSec = args.intervalSec ?? (args.mode === "night" ? 15 * 60 : 0);
  crew.log(
    `night-crew: mode=${args.mode} cycles=${totalCycles} intervalSec=${intervalSec} ` +
      `plannedSleepHours=${((Math.max(0, totalCycles - 1) * intervalSec) / 3600).toFixed(2)}`,
  );

  let startCycle = 1;
  try {
    const { readFileSync } = await import("node:fs");
    const state = JSON.parse(readFileSync(join(runsDir, "state.json"), "utf8"));
    if (args.mode === "night" && Number.isInteger(state.nextCycle) && state.nextCycle > 1) {
      startCycle = state.nextCycle;
      crew.log(`night-crew: resuming night run at cycle ${startCycle} from saved state`);
    }
  } catch { /* fresh run */ }
  for (let cycle = startCycle; cycle < startCycle + totalCycles; cycle += 1) {
    const chore = CHORES[(cycle - 1) % CHORES.length];
    const { result } = await crew.runCycle(cycle, chore);
    if (result.status !== "succeeded") {
      crew.log(`night-crew: cycle ${cycle} ended with status ${result.status}; continuing to next cycle`);
    }
    if (cycle < startCycle + totalCycles - 1 && intervalSec > 0) {
      crew.log(`night-crew: sleeping ${intervalSec}s before cycle ${cycle + 1} (unattended)`);
      await sleep(intervalSec * 1000);
    }
  }
  crew.log("night-crew: shift complete; morning report is ready");
}

if (process.argv[1] && process.argv[1].endsWith("main.mjs")) main().catch((error) => {
  process.stderr.write(`[${new Date().toISOString()}] night-crew: fatal: ${error.stack || error.message}\n`);
  process.exitCode = 1;
});
