import { createFinding } from "../../findings.js";
import { findCalls, isIndexInCommentOrString, lineFromIndex } from "../textUtils.js";

/**
 * CODE-ERR-001 — raw error.message / err.message returned via client response sinks.
 *
 * Focus: INTERNAL/UNKNOWN exceptions leaking to clients.
 * Suppress: responses clearly guarded by `if (err instanceof NamedType)` (domain/user-facing).
 */

const RESPONSE_CALL =
  /(?:(?:Next)?Response\.json|(?:\bres\.status\s*\([^)]*\)\s*\.json)|(?:\bres\.json))\s*\(/g;

const ERROR_MESSAGE_IN_ARGS = /\b(?:error|err)\.message\b/;

/** Built-in Error is not a domain classification. */
const GENERIC_ERROR_TYPES = new Set(["Error", "TypeError", "RangeError", "SyntaxError"]);

/**
 * @param {{ match: string, args: string }} call
 * @returns {number | null}
 */
export function extractResponseStatus(call) {
  const fromResStatus = call.match.match(/\.status\s*\(\s*(\d{3})\s*\)\s*\.json/);
  if (fromResStatus) return Number(fromResStatus[1]);

  const statuses = [...call.args.matchAll(/\bstatus\s*:\s*(\d{3})\b/g)];
  if (statuses.length > 0) {
    return Number(statuses[statuses.length - 1][1]);
  }
  return null;
}

/**
 * Walk backward from index; if enclosed by `if (error instanceof NamedType)` (or else if),
 * return the first non-generic type name. Handles multiline conditions.
 *
 * @param {string} source
 * @param {number} index
 * @returns {{ type: string } | null}
 */
export function findEnclosingInstanceofGuard(source, index) {
  let depth = 0;
  let i = index - 1;

  while (i >= 0) {
    const ch = source[i];

    if (ch === "}") {
      depth += 1;
      i -= 1;
      continue;
    }

    if (ch === "{") {
      if (depth === 0) {
        const guard = parseInstanceofIfBeforeBrace(source, i);
        if (guard) return guard;
        // Not an instanceof-if — continue outward to outer blocks
      } else {
        depth -= 1;
      }
      i -= 1;
      continue;
    }

    i -= 1;
  }

  return null;
}

/**
 * @param {string} source
 * @param {number} braceIndex index of `{`
 * @returns {{ type: string } | null}
 */
function parseInstanceofIfBeforeBrace(source, braceIndex) {
  const before = source.slice(Math.max(0, braceIndex - 500), braceIndex);
  const trimmedEnd = before.replace(/\s+$/, "");

  // Find matching `if (` / `else if (` immediately before `{`
  const ifTail = trimmedEnd.match(/(?:else\s+)?if\s*\(([\s\S]*)$/);
  if (!ifTail) return null;

  const openFromEnd = ifTail[1];
  // openFromEnd starts inside the if (... — need balanced close before end
  // We sliced so the final `)` of the if should be at end of trimmedEnd
  if (!trimmedEnd.endsWith(")")) return null;

  const cond = extractLastIfCondition(trimmedEnd);
  if (cond == null) return null;

  const types = [
    ...cond.matchAll(/\b(?:error|err)\s+instanceof\s+([A-Za-z_$][\w$.]*)/g),
  ].map((m) => m[1]);

  const custom = types.find((t) => !GENERIC_ERROR_TYPES.has(t));
  if (!custom) return null;
  return { type: custom };
}

/**
 * Extract condition text of the trailing `if (...)` in `text` (text ends with `)`).
 * @param {string} text
 * @returns {string | null}
 */
function extractLastIfCondition(text) {
  const ifIdx = findLastIfKeyword(text);
  if (ifIdx < 0) return null;

  const openParen = text.indexOf("(", ifIdx);
  if (openParen < 0) return null;

  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escape = false;

  for (let i = openParen; i < text.length; i += 1) {
    const ch = text[i];
    if (inSingle || inDouble || inTemplate) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (inSingle && ch === "'") inSingle = false;
      else if (inDouble && ch === '"') inDouble = false;
      else if (inTemplate && ch === "`") inTemplate = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "`") {
      inTemplate = true;
      continue;
    }
    if (ch === "(") {
      depth += 1;
      continue;
    }
    if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        if (i !== text.length - 1) {
          // Trailing content after if-condition before `{` should only be whitespace
          // (already trimmed). If not at end, fail closed.
          return null;
        }
        return text.slice(openParen + 1, i);
      }
    }
  }
  return null;
}

function findLastIfKeyword(text) {
  const re = /(?:^|[^\w$])((?:else\s+)?if)\s*\(/g;
  let last = -1;
  let m;
  while ((m = re.exec(text)) !== null) {
    last = m.index + m[0].indexOf(m[1]);
  }
  return last;
}

/**
 * True if call sits in a catch block (heuristic: nearest enclosing `catch (` when walking out).
 * @param {string} source
 * @param {number} index
 */
export function isInsideCatchBlock(source, index) {
  let depth = 0;
  let i = index - 1;
  while (i >= 0) {
    const ch = source[i];
    if (ch === "}") {
      depth += 1;
      i -= 1;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) {
        const before = source.slice(Math.max(0, i - 80), i).replace(/\s+$/, "");
        if (/catch\s*\([^)]*\)\s*$/.test(before)) return true;
      } else {
        depth -= 1;
      }
      i -= 1;
      continue;
    }
    i -= 1;
  }
  return false;
}

/**
 * Decide severity / suppress for a raw error.message response.
 * @returns {"warning" | "info" | null} null = no finding
 */
export function classifyErrorDisclosure({ status, instanceofGuard, inCatch }) {
  // Explicit domain / user-facing classification → suppress
  if (instanceofGuard) {
    return null;
  }

  if (status != null && status >= 500) {
    return "warning";
  }

  if (status != null && status >= 400 && status < 500) {
    // Generic catch (or unclassified) returning 4xx with raw message — lower confidence
    return inCatch ? "info" : "info";
  }

  // Unknown status
  if (inCatch) {
    return "warning";
  }

  // Response with raw message outside clear catch — still review, medium confidence
  return "warning";
}

/**
 * @param {{ source: string, relativePath: string }} ctx
 */
export function scanErrorDisclosure({ source, relativePath }) {
  const findings = [];
  const calls = findCalls(source, RESPONSE_CALL);

  for (const call of calls) {
    if (isIndexInCommentOrString(source, call.index)) continue;
    if (!ERROR_MESSAGE_IN_ARGS.test(call.args)) continue;

    const msgMatch = call.args.match(ERROR_MESSAGE_IN_ARGS);
    const lineOffset = msgMatch ? call.argsStart + msgMatch.index : call.index;

    const status = extractResponseStatus(call);
    const instanceofGuard = findEnclosingInstanceofGuard(source, call.index);
    const inCatch = isInsideCatchBlock(source, call.index);
    const severity = classifyErrorDisclosure({
      status,
      instanceofGuard,
      inCatch,
    });

    if (!severity) continue;

    const statusHint =
      status != null ? ` (HTTP ${status})` : " (status not determined)";
    const catchHint = inCatch ? " in a catch path" : "";

    findings.push(
      createFinding({
        id: "CODE-ERR-001",
        severity,
        category: "secure-design",
        controlId: "ERR-001",
        path: relativePath,
        line: lineFromIndex(source, lineOffset),
        matchText: source.slice(call.index, call.end + 1),
        message:
          severity === "warning"
            ? `Detected pattern: raw error.message / err.message returned to a client response${statusHint}${catchHint} without clear domain-error classification. Requires review — potential internal error disclosure.`
            : `Detected pattern: raw error.message / err.message in a client response${statusHint}${catchHint}. Lower-confidence review — confirm the message is intentional/user-facing.`,
        remediation:
          "For unexpected errors, return a stable client-safe message and log details server-side. Only return error.message for explicitly classified domain/validation errors.",
      })
    );
  }

  return findings;
}
