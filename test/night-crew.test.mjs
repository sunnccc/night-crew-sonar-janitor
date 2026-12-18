import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { applyFix, hasFixer } from "../src/fixers.mjs";
import { fetchQualityGate, fetchSonarIssues, rankIssues, scanSource } from "../src/issues.mjs";
import { Ledger } from "../src/ledger.mjs";
import { buildTirionPrompt, runTirionFix, tirionAvailable } from "../src/tirion.mjs";
import { applyCoupon, discountFor, parseCoupon, totalWithTax } from "../sample-target/pricing.mjs";

test("scanner finds mechanical issues and leaves == null alone", () => {
  const issues = scanSource('var x = 1;\nif (x == "1") {}\nif (x == null) {}\n', "a.mjs");
  assert.deepEqual(
    issues.map((i) => i.rule),
    ["var-declaration", "loose-equality"],
  );
  assert.ok(issues.every((i) => i.source === "local-scan"));
});

test("rankIssues puts safe fixes first, then severity", () => {
  const ranked = rankIssues([
    { key: "b", safe: false, severity: "BLOCKER" },
    { key: "a", safe: true, severity: "MINOR" },
    { key: "c", safe: true, severity: "MAJOR" },
  ]);
  assert.deepEqual(ranked.map((i) => i.key), ["c", "a", "b"]);
});

test("safe fixers are exact and idempotent", () => {
  const before = 'var x = 1;\nif (x == "1") { console.log(x); }\nconsole.log("done");\n';
  let code = before;
  for (const rule of ["var-declaration", "loose-equality", "console-output"]) {
    code = applyFix(rule, code).code;
  }
  assert.equal(code, 'let x = 1;\nif (x === "1") { console.log(x); }\n');
  assert.equal(applyFix("loose-equality", code).changed, false);
  assert.equal(hasFixer("empty-catch"), false);
  assert.equal(applyFix("empty-catch", code).changed, false);
});

test("ledger records once and survives a torn last line", () => {
  const dir = mkdtempSync(join(tmpdir(), "night-crew-"));
  const file = join(dir, "ledger.jsonl");
  const ledger = new Ledger(file);
  assert.equal(ledger.record("fix:a", { route: "deterministic" }), true);
  assert.equal(ledger.record("fix:a"), false);
  assert.ok(ledger.has("fix:a"));
  appendFileSync(file, '{"key":"fix:torn","at":"2026-');
  const reopened = new Ledger(file);
  assert.equal(reopened.has("fix:torn"), false);
  assert.ok(reopened.has("fix:a"));
  assert.equal(reopened.size, 1);
  assert.match(readFileSync(file, "utf8"), /"key":"fix:a"/);
});

test("sonar API helpers map public responses", async () => {
  const fakeFetch = async (url) => ({
    ok: true,
    json: async () =>
      url.includes("qualitygates")
        ? { projectStatus: { status: "OK" } }
        : { issues: [{ key: "k1", rule: "javascript:S1440", severity: "MAJOR", component: "p:a.mjs", line: 3, message: "m" }] },
  });
  assert.equal(await fetchQualityGate("p", fakeFetch), "OK");
  const issues = await fetchSonarIssues("p", fakeFetch);
  assert.equal(issues[0].source, "sonarqube-cloud");
  assert.equal(issues[0].safe, true); // S1440 is a known mechanical rule
});

test("tirion bridge reports absence honestly and builds a scoped prompt", () => {
  const missing = tirionAvailable("definitely-not-a-real-binary-xyz");
  assert.equal(missing.available, false);
  const prompt = buildTirionPrompt({
    file: "pricing.mjs",
    line: 6,
    sonarRule: "javascript:S1440",
    rule: "loose-equality",
    message: "Use strict equality.",
  });
  assert.match(prompt, /pricing\.mjs, line 6/);
  const failed = runTirionFix(
    { file: "a.mjs", line: 1, sonarRule: "r", rule: "x", message: "m" },
    { bin: "definitely-not-a-real-binary-xyz" },
  );
  assert.equal(failed.ok, false);
  assert.match(failed.reason, /could not start/);
});

test("sample target behaviour is pinned before and after fixes", () => {
  assert.equal(discountFor("gold", 100), 20);
  assert.equal(discountFor("silver", 100), 10);
  assert.equal(discountFor("none", 100), 0);
  assert.equal(totalWithTax(100, 0.15), 115);
  assert.deepEqual(parseCoupon('{"amount":5}'), { amount: 5 });
  assert.equal(parseCoupon("not json"), null);
  assert.equal(applyCoupon(50, null), 50);
  assert.equal(applyCoupon(50, { amount: 80 }), 0);
});

test("crew runs a full Omega cycle on a temp target and writes a report", async () => {
  const { createCrew } = await import("../src/crew.mjs");
  const { mkdirSync, writeFileSync, existsSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "night-crew-cycle-"));
  const target = join(dir, "target");
  mkdirSync(target);
  writeFileSync(join(target, "a.mjs"), 'var x = 1;\nif (x == "1") { x = 2; }\nexport { x };\n');
  mkdirSync(join(dir, "test"));
  writeFileSync(join(dir, "test", "night-crew.test.mjs"), 'import test from "node:test";\ntest("ok", () => {});\n');
  const crew = createCrew({
    repoRoot: dir,
    targetDir: target,
    logFile: join(dir, "runs", "night.log"),
    reportFile: join(dir, "runs", "morning-report.md"),
    ledgerFile: join(dir, "runs", "ledger.jsonl"),
    checkpointFile: join(dir, "runs", "checkpoint.json"),
    stateFile: join(dir, "runs", "state.json"),
    sonarProjectKey: "",
    useTirion: false,
  });
  const { result, facts } = await crew.runCycle(1, "sonar-issues");
  assert.equal(result.status, "succeeded");
  assert.equal(facts.scout.total, 2);
  assert.ok(facts.fix.fixed >= 1);
  assert.equal(facts.verify.testsPassed, true);
  assert.ok(existsSync(join(dir, "runs", "morning-report.md")));
  const second = await crew.runCycle(2, "sonar-issues");
  assert.equal(second.result.status, "succeeded");
  assert.equal(second.facts.scout.total, 0);
});

test("chores: docs drift and summary lines", async () => {
  const { docsDrift, summarizeChore } = await import("../src/chores.mjs");
  assert.deepEqual(docsDrift("see src/crew.mjs and src/ghost.mjs", ["src/crew.mjs"]), ["src/ghost.mjs"]);
  assert.deepEqual(docsDrift("no paths here", []), []);
  assert.equal(summarizeChore("docs-drift", true, "3 files"), "chore docs-drift: ok (3 files)");
  assert.equal(summarizeChore("link-check", false, "down"), "chore link-check: attention (down)");
});
