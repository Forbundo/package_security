import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFinding, resultFromSummary, summarizeFindings } from "./findings.js";

export function printHuman(lines) {
  process.stdout.write(`${lines.join("\n")}\n`);
}

export function printJson(payload) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

export function formatSchemaErrors(errors) {
  const lines = [];
  for (const err of errors) {
    lines.push(`  ${err.path}`);
    lines.push(`  ${err.message}`);
    lines.push("");
  }
  return lines;
}

export function formatFindingLine(finding) {
  const tag =
    finding.severity === "error" ? "FAIL" : finding.severity === "warning" ? "WARN" : "INFO";
  const path = finding.path ? ` (${finding.path})` : "";
  return `${tag}  ${finding.id}: ${finding.message}${path}`;
}

let cachedPackageVersion;

/**
 * CLI package version from package.json (not baseline VERSION).
 * Used for toolVersion / cursor metadata cliVersion.
 */
export function packageVersion() {
  if (!cachedPackageVersion) {
    const pkgPath = join(dirname(fileURLToPath(import.meta.url)), "..", "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    if (!pkg.version || typeof pkg.version !== "string") {
      throw new Error(`package.json is missing a valid version field: ${pkgPath}`);
    }
    cachedPackageVersion = pkg.version;
  }
  return cachedPackageVersion;
}

export function buildCheckPayload({
  baseline,
  manifestPath,
  schemaValid,
  schemaErrors,
  findings,
}) {
  const allFindings = [...findings];
  if (!schemaValid) {
    for (const err of schemaErrors) {
      allFindings.push(
        createFinding({
          id: "SCHEMA",
          severity: "error",
          category: "schema",
          message: err.message,
          path: err.path,
        })
      );
    }
  }

  const summary = summarizeFindings(allFindings);
  return {
    toolVersion: packageVersion(),
    baselineVersion: baseline.version,
    manifest: manifestPath,
    result: resultFromSummary(summary),
    summary,
    findings: allFindings,
  };
}
