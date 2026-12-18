import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * The Scout's eyes. Two sources, both honest about what they are:
 *  - SonarQube Cloud's public issues API for a configured project key.
 *  - A small local scanner for the bundled sample target, covering the
 *    same mechanical rule families Sonar flags (loose equality, `var`,
 *    empty catch, leftover console output, TODO debt). It exists so the
 *    demo and the long run work offline and deterministically; it is
 *    labelled `source: "local-scan"` in every log line, never passed
 *    off as Sonar output.
 */

const RULES = [
  {
    id: "loose-equality",
    sonarRule: "javascript:S1440",
    severity: "MAJOR",
    safe: true,
    pattern: /(?<![=!<>])==(?!=)(?!\s*(null|undefined)\b)/,
    message: "Use strict equality (===) instead of loose equality (==).",
  },
  {
    id: "var-declaration",
    sonarRule: "javascript:S3504",
    severity: "MINOR",
    safe: true,
    test: (line) => line.trimStart().startsWith("var "),
    message: "Use let/const instead of var.",
  },
  {
    id: "empty-catch",
    sonarRule: "javascript:S2486",
    severity: "MAJOR",
    safe: false,
    test: (line) => line.includes("catch") && line.replace(/\s/g, "").includes("{}"),
    message: "Empty catch block swallows errors; needs a human decision.",
  },
  {
    id: "console-output",
    sonarRule: "javascript:S2228",
    severity: "MINOR",
    safe: true,
    pattern: /console\.(log|debug)\(/,
    message: "Remove leftover console output from production code.",
  },
  {
    id: "todo-debt",
    sonarRule: "javascript:S1135",
    severity: "INFO",
    safe: false,
    pattern: /\b(TODO|FIXME)\b/,
    message: "Tracked TODO/FIXME debt; reported, not auto-fixed.",
  },
];

export function scanSource(code, file) {
  const issues = [];
  const lines = code.split("\n");
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      if (rule.test ? rule.test(line) : rule.pattern.test(line)) {
        issues.push({
          key: `${file}:${index + 1}:${rule.id}`,
          rule: rule.id,
          sonarRule: rule.sonarRule,
          severity: rule.severity,
          safe: rule.safe,
          file,
          line: index + 1,
          message: rule.message,
          source: "local-scan",
        });
      }
    }
  });
  return issues;
}

export function scanDirectory(dir, base = dir) {
  const issues = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      issues.push(...scanDirectory(path, base));
    } else if (/\.(mjs|js|cjs)$/.test(name)) {
      issues.push(...scanSource(readFileSync(path, "utf8"), relative(base, path)));
    }
  }
  return issues;
}

const SEVERITY_RANK = { BLOCKER: 0, CRITICAL: 1, MAJOR: 2, MINOR: 3, INFO: 4 };

export function rankIssues(issues) {
  return [...issues].sort((a, b) => {
    if (a.safe !== b.safe) return a.safe ? -1 : 1;
    const bySeverity = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
    if (bySeverity !== 0) return bySeverity;
    return a.key.localeCompare(b.key);
  });
}

/** Fetch open issues for a public SonarQube Cloud project. No token needed for public projects. */
export async function fetchSonarIssues(projectKey, fetchImpl = fetch) {
  const url =
    "https://sonarcloud.io/api/issues/search?resolved=false&ps=100&componentKeys=" +
    encodeURIComponent(projectKey);
  const response = await fetchImpl(url, { headers: { accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`SonarQube Cloud issues API returned ${response.status}`);
  }
  const body = await response.json();
  return (body.issues ?? []).map((issue) => ({
    key: issue.key,
    rule: issue.rule,
    sonarRule: issue.rule,
    severity: issue.severity,
    // Mechanical rules the crew knows how to fix safely; the Fixer still
    // only touches files inside the target directory.
    safe: ["javascript:S1440", "javascript:S3504", "javascript:S2228"].includes(issue.rule),
    file: issue.component,
    line: issue.line ?? null,
    message: issue.message,
    source: "sonarqube-cloud",
  }));
}

/** Quality-gate status for a public SonarQube Cloud project: OK, ERROR, WARN or NONE. */
export async function fetchQualityGate(projectKey, fetchImpl = fetch) {
  const url =
    "https://sonarcloud.io/api/qualitygates/project_status?projectKey=" +
    encodeURIComponent(projectKey);
  const response = await fetchImpl(url, { headers: { accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`SonarQube Cloud quality gate API returned ${response.status}`);
  }
  const body = await response.json();
  return body.projectStatus?.status ?? "NONE";
}
