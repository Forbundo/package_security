import { readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import { getStandardPaths, resolveStandardRoot } from "../paths.js";

const REQUIRED_CONTROL_FIELDS = [
  "id",
  "title",
  "category",
  "severity",
  "requirement",
  "rationale",
  "verification",
  "automation",
  "references",
];

/**
 * Load and validate the security baseline. Fail closed on any integrity issue.
 */
export function loadBaseline(options = {}) {
  const root = options.root ?? resolveStandardRoot();
  const paths = getStandardPaths(root);

  let versionRaw;
  try {
    versionRaw = readFileSync(paths.versionFile, "utf8").trim();
  } catch {
    throw new Error(`VERSION file missing: ${paths.versionFile}`);
  }

  if (!versionRaw) {
    throw new Error("VERSION file is empty");
  }

  let doc;
  try {
    doc = parseYaml(readFileSync(paths.controlsFile, "utf8"));
  } catch (err) {
    throw new Error(`Unable to parse controls.yaml: ${err.message}`);
  }

  if (!doc || typeof doc !== "object") {
    throw new Error("controls.yaml did not parse to an object");
  }

  const standardVersion = String(doc.standard_version ?? "").trim();
  if (!standardVersion) {
    throw new Error("controls.yaml missing standard_version");
  }

  if (standardVersion !== versionRaw) {
    throw new Error(
      `standard_version (${standardVersion}) does not match VERSION (${versionRaw})`
    );
  }

  if (!Array.isArray(doc.controls)) {
    throw new Error("controls.yaml missing controls array");
  }

  const ids = new Set();
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
  const byAutomation = {
    automated: 0,
    partially_automated: 0,
    manual: 0,
  };

  for (const [index, control] of doc.controls.entries()) {
    if (!control || typeof control !== "object") {
      throw new Error(`Control at index ${index} is not an object`);
    }

    for (const field of REQUIRED_CONTROL_FIELDS) {
      if (control[field] === undefined || control[field] === null || control[field] === "") {
        throw new Error(`Control at index ${index} missing required field: ${field}`);
      }
    }

    if (ids.has(control.id)) {
      throw new Error(`Duplicate control id: ${control.id}`);
    }
    ids.add(control.id);

    if (bySeverity[control.severity] === undefined) {
      throw new Error(`Control ${control.id} has invalid severity: ${control.severity}`);
    }
    bySeverity[control.severity] += 1;

    if (byAutomation[control.automation] === undefined) {
      throw new Error(`Control ${control.id} has invalid automation: ${control.automation}`);
    }
    byAutomation[control.automation] += 1;
  }

  return {
    root,
    paths,
    version: versionRaw,
    schemaVersion: doc.schema_version ?? null,
    controls: doc.controls,
    controlIds: ids,
    bySeverity,
    byAutomation,
  };
}
