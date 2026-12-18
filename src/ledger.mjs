import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Append-only side-effect ledger. Every finished unit of work records a
 * stable key here before the workflow moves on, so a process that is
 * killed and restarted can prove what already happened and never redo
 * (or double-apply) a finished fix.
 */
export class Ledger {
  constructor(file) {
    this.file = file;
    this.keys = new Set();
    if (existsSync(file)) {
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          const entry = JSON.parse(line);
          if (entry.key) this.keys.add(entry.key);
        } catch {
          // A torn final line from a kill mid-append is ignored on purpose:
          // that unit of work was not recorded as done, so it may run again.
        }
      }
    }
  }

  has(key) {
    return this.keys.has(key);
  }

  record(key, detail = {}) {
    if (this.keys.has(key)) return false;
    mkdirSync(dirname(this.file), { recursive: true });
    const entry = { key, at: new Date().toISOString(), ...detail };
    appendFileSync(this.file, `${JSON.stringify(entry)}\n`);
    this.keys.add(key);
    return true;
  }

  get size() {
    return this.keys.size;
  }
}
