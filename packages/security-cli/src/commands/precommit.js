import { loadBaseline } from "../baseline/load.js";
import { createFinding, summarizeFindings } from "../findings.js";
import { evaluateManifestData } from "../manifest/evaluate.js";
import { parseManifestData } from "../manifest/load.js";
import {
  formatSchemaErrors,
  packageVersion,
  printHuman,
  printJson,
} from "../output.js";
import {
  SECURITY_MANIFEST_REL,
  inspectStagedManifest,
} from "../scan/gitChangedFiles.js";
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

function formatManifestFinding(finding) {
  const path = finding.path ? ` ${finding.path}` : "";
  const tag =
    finding.severity === "error"
      ? "FAIL"
      : finding.severity === "warning"
        ? "WARN"
        : "INFO";
  return [`${tag} ${finding.id}${path}`, `     ${finding.message}`];
}

function formatNote(note) {
  if (note.type === "partial_staging") {
    return [
      `INFO Partial staging detected for ${note.path}.`,
      `     Scanned staged content only.`,
    ];
  }
  if (note.type === "partial_staging_manifest") {
    return [
      `INFO Partial staging detected for ${note.path}.`,
      `     Validated staged content only.`,
    ];
  }
  return [`INFO ${note.message}`];
}

/**
 * @param {{
 *   schemaErrors: object[],
 *   semanticFindings: object[],
 *   deletionBlocked: boolean,
 *   parseError?: string,
 * }} manifestEval
 * @param {object[]} scanFindings
 */
function resolvePrecommitResult(manifestEval, scanFindings) {
  const semanticErrors = manifestEval.semanticFindings.filter(
    (f) => f.severity === "error"
  );
  const semanticWarnings = manifestEval.semanticFindings.filter(
    (f) => f.severity === "warning"
  );
  const blocking =
    manifestEval.deletionBlocked ||
    Boolean(manifestEval.parseError) ||
    manifestEval.schemaErrors.length > 0 ||
    semanticErrors.length > 0;

  if (blocking) return "blocked";

  const scanSummary = summarizeFindings(scanFindings);
  const hasWarnSignal =
    scanFindings.length > 0 ||
    scanSummary.warnings > 0 ||
    scanSummary.info > 0 ||
    semanticWarnings.length > 0;

  // Notes alone (e.g. partial staging) do not elevate PASS → WARNED.
  return hasWarnSignal ? "warned" : "pass";
}

/**
 * @param {{ json?: boolean, cwd?: string }} [options]
 */
export function runPrecommit({ json = false, cwd = process.cwd() } = {}) {
  const manifestInfo = inspectStagedManifest({ cwd });
  const scan = runSourceScan({ cwd, mode: "staged" });

  /** @type {Array<{ type: string, path?: string, message: string }>} */
  const notes = [...scan.notes];

  /** @type {"skipped" | "validated"} */
  let manifestStatus = "skipped";
  let schemaErrors = [];
  /** @type {object[]} */
  let semanticFindings = [];
  let deletionBlocked = false;
  /** @type {string | undefined} */
  let parseError;

  if (manifestInfo.state === "staged_deleted") {
    manifestStatus = "validated";
    deletionBlocked = true;
  } else if (manifestInfo.state === "staged") {
    manifestStatus = "validated";
    if (manifestInfo.partiallyStaged) {
      notes.push({
        type: "partial_staging_manifest",
        path: SECURITY_MANIFEST_REL,
        message:
          "Partial staging detected. Validated staged content only (not the working tree).",
      });
    }

    try {
      const data = parseManifestData(
        manifestInfo.content ?? "",
        SECURITY_MANIFEST_REL
      );
      const baseline = loadBaseline();
      const evaluated = evaluateManifestData(data, baseline);
      schemaErrors = evaluated.schema.errors;
      semanticFindings = evaluated.semanticFindings;
    } catch (err) {
      parseError = err instanceof Error ? err.message : String(err);
    }
  }

  const result = resolvePrecommitResult(
    { schemaErrors, semanticFindings, deletionBlocked, parseError },
    scan.findings
  );

  const semanticSummary = summarizeFindings(semanticFindings);
  const manifestErrors =
    (deletionBlocked ? 1 : 0) +
    (parseError ? 1 : 0) +
    schemaErrors.length +
    semanticSummary.errors;
  const manifestWarnings = semanticSummary.warnings;

  const payload = {
    toolVersion: packageVersion(),
    result,
    scope: "staged",
    manifest: {
      status: manifestStatus,
      errors: manifestErrors,
      warnings: manifestWarnings,
    },
    scan: {
      filesScanned: scan.filesScanned,
      summary: scan.summary,
      findings: scan.findings,
    },
  };

  if (notes.length > 0) {
    payload.notes = notes;
  }

  if (deletionBlocked) {
    payload.manifest.findings = [
      createFinding({
        id: "MANIFEST-DELETE",
        severity: "error",
        category: "precommit",
        message:
          "Staged deletion of security.manifest.yaml is not allowed. Consumer repos that adopted the security manifest must not remove it unnoticed.",
        path: SECURITY_MANIFEST_REL,
      }),
    ];
  } else if (parseError) {
    payload.manifest.findings = [
      createFinding({
        id: "MANIFEST-PARSE",
        severity: "error",
        category: "precommit",
        message: parseError,
        path: SECURITY_MANIFEST_REL,
      }),
    ];
  } else if (manifestStatus === "validated") {
    const findings = [];
    for (const err of schemaErrors) {
      findings.push(
        createFinding({
          id: "SCHEMA",
          severity: "error",
          category: "schema",
          message: err.message,
          path: err.path,
        })
      );
    }
    findings.push(...semanticFindings);
    if (findings.length > 0) {
      payload.manifest.findings = findings;
    }
  }

  if (json) {
    printJson(payload);
    return result === "blocked" ? 1 : 0;
  }

  const lines = [
    "Forbundo Security Pre-commit",
    "",
    "Scope: staged",
    `Manifest: ${manifestStatus}`,
    `Files scanned: ${scan.filesScanned}`,
    "",
  ];

  if (result === "blocked") {
    lines.push(
      `BLOCKED: ${manifestErrors} manifest error${
        manifestErrors === 1 ? "" : "s"
      } require attention`
    );
    lines.push("");

    if (deletionBlocked) {
      lines.push(
        ...formatManifestFinding(payload.manifest.findings[0]),
        ""
      );
    } else if (parseError) {
      lines.push(
        ...formatManifestFinding(payload.manifest.findings[0]),
        ""
      );
    } else {
      if (schemaErrors.length > 0) {
        lines.push(...formatSchemaErrors(schemaErrors));
      }
      for (const finding of semanticFindings.filter(
        (f) => f.severity === "error"
      )) {
        lines.push(...formatManifestFinding(finding));
        lines.push("");
      }
    }

    if (notes.length > 0) {
      lines.push("Notes:");
      for (const note of notes) {
        lines.push(...formatNote(note));
        lines.push("");
      }
    }

    lines.push("Result: BLOCKED");
    lines.push("");
    lines.push("Fix the blocking errors before committing.");
    printHuman(lines);
    return 1;
  }

  const emptyRelevant =
    scan.filesScanned === 0 &&
    manifestStatus === "skipped" &&
    scan.findings.length === 0;

  if (emptyRelevant) {
    lines.push("PASS No staged security-relevant files to check.");
    lines.push("");
    lines.push("Result: PASS");
    printHuman(lines);
    return 0;
  }

  if (scan.findings.length > 0 || semanticFindings.length > 0) {
    lines.push("Findings:");
    for (const finding of semanticFindings) {
      lines.push(...formatManifestFinding(finding));
      lines.push("");
    }
    for (const finding of scan.findings) {
      lines.push(...formatScanFinding(finding));
      lines.push("");
    }
  } else if (result === "pass") {
    lines.push("Findings:");
    lines.push("PASS  No findings");
    lines.push("");
  }

  if (notes.length > 0) {
    lines.push("Notes:");
    for (const note of notes) {
      lines.push(...formatNote(note));
      lines.push("");
    }
  }

  lines.push(`Result: ${result.toUpperCase()}`);

  if (result === "warned" && scan.findings.length > 0) {
    lines.push("");
    lines.push(
      "Pattern findings do not block commits in this CLI version."
    );
  }

  printHuman(lines);
  return 0;
}
