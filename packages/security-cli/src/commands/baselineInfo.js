import { loadBaseline } from "../baseline/load.js";
import { packageVersion, printHuman, printJson } from "../output.js";

export function runBaselineInfo({ json = false } = {}) {
  const baseline = loadBaseline();

  if (json) {
    printJson({
      toolVersion: packageVersion(),
      baselineVersion: baseline.version,
      schemaVersion: baseline.schemaVersion,
      controls: baseline.controls.length,
      bySeverity: baseline.bySeverity,
      byAutomation: baseline.byAutomation,
    });
    return 0;
  }

  printHuman([
    "Forbundo Security Baseline",
    "",
    `Version: ${baseline.version}`,
    `Schema version: ${baseline.schemaVersion ?? "n/a"}`,
    `Controls: ${baseline.controls.length}`,
    "",
    "By severity:",
    `critical: ${baseline.bySeverity.critical}`,
    `high: ${baseline.bySeverity.high}`,
    `medium: ${baseline.bySeverity.medium}`,
    `low: ${baseline.bySeverity.low}`,
    "",
    "By automation:",
    `automated: ${baseline.byAutomation.automated}`,
    `partially_automated: ${baseline.byAutomation.partially_automated}`,
    `manual: ${baseline.byAutomation.manual}`,
  ]);

  return 0;
}
