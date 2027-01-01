import { createFinding } from "../../findings.js";
import {
  isIndexInCommentOrString,
  lineFromIndex,
  matchedCallSource,
} from "../textUtils.js";

/**
 * CODE-EXEC-001 — dangerous execution primitives (review-oriented).
 * Does not claim command injection without data-flow evidence.
 */

const PATTERNS = [
  {
    re: /\bchild_process\s*\.\s*(?:exec|execSync|spawn|spawnSync)\s*\(/g,
    label: "child_process execution API",
  },
  {
    re: /\b(?:execSync|spawnSync)\s*\(/g,
    label: "execSync/spawnSync",
  },
  {
    // Bare spawn( — not preceded by "." (avoids some method chains)
    re: /(?<![.\w$])spawn\s*\(/g,
    label: "spawn",
  },
  {
    // Bare exec( but NOT .exec( (RegExp.exec / stmt.exec)
    re: /(?<![.\w$])exec\s*\(/g,
    label: "exec",
  },
  {
    re: /\beval\s*\(/g,
    label: "eval",
  },
  {
    re: /\bnew\s+Function\s*\(/g,
    label: "new Function",
  },
];

/**
 * @param {{ source: string, relativePath: string }} ctx
 */
export function scanRawExecution({ source, relativePath }) {
  const findings = [];
  const seen = new Set();

  for (const { re, label } of PATTERNS) {
    const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
    const globalRe = new RegExp(re.source, flags);
    let m;
    while ((m = globalRe.exec(source)) !== null) {
      if (isIndexInCommentOrString(source, m.index)) continue;
      const key = `${m.index}:${m[0]}`;
      if (seen.has(key)) continue;
      seen.add(key);

      findings.push(
        createFinding({
          id: "CODE-EXEC-001",
          severity: "warning",
          category: "application_security",
          controlId: null,
          path: relativePath,
          line: lineFromIndex(source, m.index),
          matchText: matchedCallSource(source, m.index, m[0]),
          message: `Detected pattern: ${label}. Requires review — verify that no untrusted input can reach command/code execution (potential risk if user-controlled data flows here).`,
          remediation:
            "Avoid dynamic code execution. Prefer safe APIs; if process spawning is required, use fixed commands/args and never concatenate untrusted input.",
        })
      );
    }
  }

  return findings;
}
