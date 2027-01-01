import { loadBaseline } from "../baseline/load.js";
import { summarizeFindings } from "../findings.js";
import { evaluateManifestData } from "../manifest/evaluate.js";
import { loadManifest } from "../manifest/load.js";
import {
  buildCheckPayload,
  formatFindingLine,
  formatSchemaErrors,
  printHuman,
  printJson,
} from "../output.js";

export function runCheck({
  cwd = process.cwd(),
  manifestPath,
  json = false,
} = {}) {
  const baseline = loadBaseline();
  const { path, data } = loadManifest({ cwd, manifestPath });
  const { schema, semanticFindings } = evaluateManifestData(data, baseline);

  const payload = buildCheckPayload({
    baseline,
    manifestPath: path,
    schemaValid: schema.valid,
    schemaErrors: schema.errors,
    findings: semanticFindings,
  });

  if (json) {
    printJson(payload);
    return payload.result === "pass" ? 0 : 1;
  }

  const lines = [
    "Forbundo Security Check",
    "",
    "Baseline",
    `PASS  ${baseline.version} loaded`,
    `PASS  ${baseline.controls.length} controls`,
    "",
    "Manifest",
  ];

  if (schema.valid) {
    lines.push("PASS  Schema valid");
  } else {
    lines.push("FAIL  Schema invalid");
    lines.push("");
    lines.push(...formatSchemaErrors(schema.errors));
  }

  lines.push("");
  lines.push("Semantic checks");

  if (!schema.valid) {
    lines.push("INFO  Skipped (schema must pass first)");
  } else if (semanticFindings.length === 0) {
    lines.push("PASS  No semantic findings");
  } else {
    for (const finding of semanticFindings) {
      lines.push(formatFindingLine(finding));
    }
  }

  const summary = summarizeFindings(payload.findings);
  lines.push("");
  lines.push("Summary");
  lines.push(`Errors: ${summary.errors}`);
  lines.push(`Warnings: ${summary.warnings}`);
  lines.push(`Info: ${summary.info}`);
  lines.push("");
  lines.push(
    "Note: PASS does not mean the application is secure or compliant — only that this CLI version found no errors."
  );

  printHuman(lines);
  return payload.result === "pass" ? 0 : 1;
}
