/**
 * CLI finding model (distinct from baseline control severity).
 *
 * severity: error | warning | info
 *
 * Source-scan findings carry a fingerprint (identity without line numbers).
 * matchText is fingerprint input only — it is never copied onto the public
 * finding object, so JSON/CI logs do not echo matched source literals
 * (tokens, credentials, emails, etc.).
 */

import { fingerprintFinding } from "./scan/fingerprint.js";

export function createFinding({
  id,
  severity,
  category,
  message,
  controlId = undefined,
  path = undefined,
  line = undefined,
  remediation = undefined,
  matchText = undefined,
}) {
  const finding = { id, severity, category, message };
  if (controlId !== undefined) finding.controlId = controlId;
  if (path !== undefined) finding.path = path;
  if (line !== undefined) finding.line = line;
  if (remediation !== undefined) finding.remediation = remediation;
  if (matchText !== undefined && matchText !== null) {
    if (id && path !== undefined && path !== null) {
      finding.fingerprint = fingerprintFinding({
        ruleId: id,
        path,
        matchText: String(matchText),
      });
    }
  }
  return finding;
}

export function summarizeFindings(findings) {
  const summary = { errors: 0, warnings: 0, info: 0 };
  for (const f of findings) {
    if (f.severity === "error") summary.errors += 1;
    else if (f.severity === "warning") summary.warnings += 1;
    else if (f.severity === "info") summary.info += 1;
  }
  return summary;
}

export function resultFromSummary(summary) {
  return summary.errors > 0 ? "fail" : "pass";
}

/** Source scan: pattern findings are review signals, not hard failures. */
export function resultFromScanFindings(findings) {
  return findings.length === 0 ? "pass" : "review";
}
