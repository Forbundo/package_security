import { summarizeFindings } from "../findings.js";
import { printHuman, printJson } from "../output.js";
import { runSourceScan } from "../scan/sourceScanner.js";

function formatScanFinding(finding) {
  const loc =
    finding.line != null ? `${finding.path}:${finding.line}` : finding.path;
  const tag =
    finding.severity === "error"
      ? "ERROR"
      : finding.severity === "warning"
        ? "WARN"
        : "INFO";
  const lines = [`${tag} ${finding.id} ${loc}`, `     ${finding.message}`];
  if (finding.controlId != null) {
    lines.push(`     Control: ${finding.controlId}`);
  } else if (finding.controlId === null) {
    lines.push(`     Control: (none — no matching baseline control)`);
  }
  return lines;
}

function formatNote(note) {
  if (note.type === "partial_staging") {
    return [
      `INFO Partial staging detected for ${note.path}.`,
      `     Scanned staged content only.`,
    ];
  }
  return [`INFO ${note.message}`];
}

/**
 * @param {{
 *   scanPath?: string,
 *   changed?: boolean,
 *   staged?: boolean,
 *   json?: boolean,
 *   cwd?: string,
 * }} options
 */
export function runScan({
  scanPath,
  changed = false,
  staged = false,
  json = false,
  cwd = process.cwd(),
} = {}) {
  const scopeFlags = [
    changed ? "--changed" : null,
    staged ? "--staged" : null,
    scanPath ? "--scan-path" : null,
  ].filter(Boolean);

  if (scopeFlags.length > 1) {
    throw new Error(
      `Cannot combine ${scopeFlags.join(" and ")} (use one scan scope)`
    );
  }

  const mode = staged ? "staged" : changed ? "changed" : "full";
  const payload = runSourceScan({ scanPath, cwd, mode });

  if (json) {
    const jsonPayload = {
      toolVersion: payload.toolVersion,
      result: payload.result,
      mode: payload.mode,
      filesScanned: payload.filesScanned,
      summary: payload.summary,
      findings: payload.findings,
    };
    if (payload.notes.length > 0) {
      jsonPayload.notes = payload.notes;
    }
    printJson(jsonPayload);
    // Pattern findings must not block in v0.1
    return 0;
  }

  const lines = [
    "Forbundo Security Source Scan",
    "",
    `Mode: ${payload.mode}`,
    `Files scanned: ${payload.filesScanned}`,
    "",
  ];

  if (payload.mode === "changed" && payload.filesScanned === 0) {
    lines.push("PASS No changed source files to scan.");
    printHuman(lines);
    return 0;
  }

  if (payload.mode === "staged" && payload.filesScanned === 0) {
    lines.push("PASS No staged source files to scan.");
    printHuman(lines);
    return 0;
  }

  if (payload.notes.length > 0) {
    lines.push("Notes:");
    for (const note of payload.notes) {
      lines.push(...formatNote(note));
      lines.push("");
    }
  }

  if (payload.findings.length === 0) {
    lines.push("Findings:");
    lines.push("PASS  No pattern findings");
  } else {
    lines.push("Findings:");
    for (const finding of payload.findings) {
      lines.push(...formatScanFinding(finding));
      lines.push("");
    }
  }

  const summary = summarizeFindings(payload.findings);
  lines.push("Summary:");
  lines.push(`Errors: ${summary.errors}`);
  lines.push(`Warnings: ${summary.warnings}`);
  lines.push(`Info: ${summary.info}`);
  lines.push("");
  lines.push(
    "Note: This scanner is pattern-based. PASS means none of the implemented patterns were found — not that the code is secure. It is not a replacement for code review, SAST, or penetration testing."
  );

  printHuman(lines);
  return 0;
}
