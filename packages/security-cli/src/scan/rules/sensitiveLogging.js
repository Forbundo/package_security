import { createFinding } from "../../findings.js";
import { findCalls, isIndexInCommentOrString, lineFromIndex } from "../textUtils.js";

/**
 * CODE-LOG-001 — sensitive logging candidates (pattern-based, conservative).
 */

const LOG_CALL =
  /\b(?:console|logger)\s*\.\s*(?:log|info|warn|error|debug|trace)\s*\(/g;

/**
 * Optional high-signal auth debug helpers (common in Next apps).
 * Kept narrow to avoid *Log persistence helpers (e.g. createInquiryEmailLog).
 */
const AUTH_DEBUG_LOG_CALL = /\b(?:debugAuthLog|authFlowLog)\s*\(/g;

/** Auth / secret material → warning + SECRET-002 or LOG-001 */
const SECRET_PATTERNS = [
  { re: /\bpasswords?\b/i, label: "password" },
  { re: /\bpasswd\b/i, label: "passwd" },
  { re: /\bsecrets?\b/i, label: "secret" },
  { re: /\bsessionTokens?\b/i, label: "sessionToken" },
  { re: /\baccessTokens?\b/i, label: "accessToken" },
  { re: /\brefreshTokens?\b/i, label: "refreshToken" },
  { re: /\bapi[_-]?keys?\b/i, label: "apiKey" },
  { re: /\bauthorization\b/i, label: "authorization" },
  { re: /\bcookies?\b/i, label: "cookie" },
  // "token" but not HTML/CSS "tokenizer" noise — require token as own word,
  // excluding common non-secret tokens like "csrf" still flagged (review OK)
  { re: /\btokens?\b/i, label: "token" },
  { re: /\bsessions?\b/i, label: "session" },
];

/** Personal data candidates → info + LOG-001 */
const PII_PATTERNS = [{ re: /\bemails?\b/i, label: "email" }];

/**
 * True if args look like they explicitly reference the keyword
 * (string literal, object key, or identifier) — not buried in a long prose string only.
 */
function argsExplicitlyReference(args, labelRe, { allowPropertyAccess = true } = {}) {
  const body = sourceFromLabel(labelRe);
  // Object shorthand / key: { password } or { password: ... } or password:
  if (
    new RegExp(`(?:\\{|\\,)\\s*${body}\\s*(?:\\}|,|:)`).test(args) ||
    new RegExp(`(?:\\{|\\,)\\s*["'\`]${body}["'\`]\\s*:`).test(args)
  ) {
    return true;
  }
  // String label argument: "token", 'password', `secret`
  if (new RegExp(`["'\`]${body}["'\`]`, "i").test(args)) {
    return true;
  }
  // Bare identifier argument: console.log(token) / console.log(user, password)
  if (
    new RegExp(`(?:^|[,(\\s])${body}(?:\\s*[,)]|$)`, "i").test(args)
  ) {
    return true;
  }
  // property access ending with keyword: user.password, data.accessToken
  // (disabled for PII — too many hasEmail / Boolean(x?.email) presence checks)
  if (allowPropertyAccess && new RegExp(`\\.\\s*${body}\\b`, "i").test(args)) {
    return true;
  }
  return false;
}

function sourceFromLabel(labelRe) {
  // labelRe is like /\bpasswords?\b/i — extract inner for composition carefully.
  // Prefer fixed labels instead when possible; fall back to source without fences.
  const raw = labelRe.source
    .replace(/\\b/g, "")
    .replace(/^\^/, "")
    .replace(/\$$/, "");
  return raw;
}

/**
 * @param {{ source: string, relativePath: string }} ctx
 */
export function scanSensitiveLogging({ source, relativePath }) {
  const findings = [];
  const calls = [
    ...findCalls(source, LOG_CALL),
    ...findCalls(source, AUTH_DEBUG_LOG_CALL),
  ];

  for (const call of calls) {
    if (isIndexInCommentOrString(source, call.index)) continue;

    const secretHit = SECRET_PATTERNS.find((p) =>
      argsExplicitlyReference(call.args, p.re)
    );
    if (secretHit) {
      findings.push(
        createFinding({
          id: "CODE-LOG-001",
          severity: "warning",
          category: "logging",
          controlId: "LOG-001",
          path: relativePath,
          line: lineFromIndex(source, call.index),
          matchText: source.slice(call.index, call.end + 1),
          message: `Detected pattern: log call appears to reference sensitive material ("${secretHit.label}"). Requires review — potential secret/auth data in logs (also relevant to SECRET-002).`,
          remediation:
            "Avoid logging passwords, tokens, sessions, cookies, or other credentials. Redact or omit sensitive fields.",
        })
      );
      continue;
    }

    const piiHit = PII_PATTERNS.find((p) =>
      argsExplicitlyReference(call.args, p.re, { allowPropertyAccess: false })
    );
    if (piiHit) {
      findings.push(
        createFinding({
          id: "CODE-LOG-001",
          severity: "info",
          category: "logging",
          controlId: "LOG-001",
          path: relativePath,
          line: lineFromIndex(source, call.index),
          matchText: source.slice(call.index, call.end + 1),
          message: `Detected pattern: log call appears to reference personal data ("${piiHit.label}"). Requires review — potential unnecessary personal data in logs.`,
          remediation:
            "Confirm whether email/personal data is necessary in logs; prefer identifiers that are not direct PII when possible.",
        })
      );
    }
  }

  return findings;
}
