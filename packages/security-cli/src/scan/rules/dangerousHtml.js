import { createFinding } from "../../findings.js";
import { isIndexInCommentOrString, lineFromIndex } from "../textUtils.js";

/**
 * CODE-XSS-001 — dangerous HTML usage (code smell / review signal).
 * Not a confirmed XSS vulnerability.
 *
 * Match property/JSX usage (`dangerouslySetInnerHTML=` or `:`) rather than
 * bare mentions in docs/regex source, to keep signal high.
 */

const DANGEROUS_HTML = /\bdangerouslySetInnerHTML\s*[=:]/g;

/**
 * @param {{ source: string, relativePath: string }} ctx
 */
export function scanDangerousHtml({ source, relativePath }) {
  const findings = [];
  let m;
  const re = new RegExp(DANGEROUS_HTML.source, "g");
  while ((m = re.exec(source)) !== null) {
    if (isIndexInCommentOrString(source, m.index)) continue;
    findings.push(
      createFinding({
        id: "CODE-XSS-001",
        severity: "warning",
        category: "application_security",
        controlId: null,
        path: relativePath,
        line: lineFromIndex(source, m.index),
        matchText: m[0],
        message:
          "Detected pattern: dangerouslySetInnerHTML usage. Requires review — ensure HTML is trusted or sanitized before render (potential XSS risk if untrusted input reaches this sink).",
        remediation:
          "Prefer safe React text rendering. If HTML is required, sanitize with a vetted library and only allow trusted content.",
      })
    );
  }
  return findings;
}
