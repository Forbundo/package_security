import { createHash } from "node:crypto";

/** Identity version baked into the hash so later algorithms do not collide silently. */
const FINGERPRINT_VERSION = "forbundo-fp-v1";

/** Cap hash input so a pathological match cannot dominate the digest payload. */
const FINGERPRINT_MATCH_MAX = 500;

/**
 * POSIX repo-relative path for finding identity.
 * @param {string} path
 */
export function normalizeFindingPath(path) {
  return String(path ?? "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/{2,}/g, "/")
    .trim();
}

/**
 * Collapse irrelevant whitespace in matched source (CRLF, indent, spaces
 * around punctuation). Keeps word separators so `new Function` ≠ `newFunction`.
 * @param {string} text
 */
export function normalizeMatchText(text) {
  return String(text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\s+/g, " ")
    .replace(/\s*([()[\]{},;:=])\s*/g, "$1")
    .trim();
}

/**
 * Deterministic finding identity. Does NOT include line numbers.
 *
 * @param {{
 *   ruleId: string,
 *   path: string,
 *   matchText: string,
 * }} input
 * @returns {string} `sha256:<hex>`
 */
export function fingerprintFinding({ ruleId, path, matchText }) {
  const normPath = normalizeFindingPath(path);
  let normMatch = normalizeMatchText(matchText);
  if (normMatch.length > FINGERPRINT_MATCH_MAX) {
    normMatch = normMatch.slice(0, FINGERPRINT_MATCH_MAX);
  }
  const payload = `${FINGERPRINT_VERSION}\0${ruleId}\0${normPath}\0${normMatch}`;
  const hex = createHash("sha256").update(payload, "utf8").digest("hex");
  return `sha256:${hex}`;
}
