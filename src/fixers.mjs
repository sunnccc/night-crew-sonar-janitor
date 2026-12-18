/**
 * Deterministic safe fixes for the mechanical rule families the Scout
 * ranks as safe. Each fixer is a pure string transform with a unit
 * test, so the Verifier can trust it at 3 AM. Anything that needs a
 * judgement call (empty catch, TODO debt) has no fixer here on
 * purpose: the crew reports it for a human instead of guessing.
 *
 * When Tirion is available the Fixer agent hands the issue to
 * `tirion --prompt` first (see tirion.mjs); these transforms are the
 * labelled fallback and the safety net that keeps a long unattended
 * run moving with no model at all.
 */

export function fixLooseEquality(code) {
  // `== null` is a deliberate idiom (matches null and undefined); leave it.
  return code.replace(/(?<![=!<>])==(?!=)(?!\s*(null|undefined)\b)/g, "===");
}

export function fixVarDeclaration(code) {
  return code
    .split("\n")
    .map((line) => {
      const trimmed = line.trimStart();
      if (!trimmed.startsWith("var ")) return line;
      return `${line.slice(0, line.length - trimmed.length)}let ${trimmed.slice(4)}`;
    })
    .join("\n");
}

export function fixConsoleOutput(code) {
  return code
    .split("\n")
    .filter((line) => !/^\s*console\.(log|debug)\(/.test(line))
    .join("\n");
}

const FIXERS = {
  "loose-equality": fixLooseEquality,
  "var-declaration": fixVarDeclaration,
  "console-output": fixConsoleOutput,
};

export function hasFixer(ruleId) {
  return ruleId in FIXERS;
}

/** Apply the safe fix for one issue to a file's contents. Returns {code, changed}. */
export function applyFix(ruleId, code) {
  const fixer = FIXERS[ruleId];
  if (!fixer) return { code, changed: false };
  const next = fixer(code);
  return { code: next, changed: next !== code };
}
