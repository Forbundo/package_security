import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { loadBaseline } from "../baseline/load.js";
import {
  isManagedContent,
  MANAGED_BY,
  RULE_TOOLS,
} from "./managedRule.js";
import { loadBundledCursorRules } from "./loadRules.js";
import { packageVersion } from "../output.js";
import { resolveStandardRoot } from "../paths.js";

/**
 * @typedef {"created" | "updated" | "unchanged" | "removed" | "conflict"} SyncFileAction
 *
 * @typedef {{
 *   action: SyncFileAction,
 *   file: string,
 *   path: string,
 *   id?: string,
 *   message?: string,
 * }} SyncFileResult
 */

/**
 * Plan and optionally apply rule sync into a consumer repo, for Cursor or Claude.
 *
 * @param {{
 *   targetRoot?: string,
 *   dryRun?: boolean,
 *   standardRoot?: string,
 *   tool?: "cursor" | "claude",
 * }} [options]
 */
export function syncRules({
  targetRoot = process.cwd(),
  dryRun = false,
  standardRoot = resolveStandardRoot(),
  tool = "cursor",
} = {}) {
  const { label, folder, extension, metadata, conflictId, convert } = RULE_TOOLS[tool];
  const root = resolve(targetRoot);
  const rulesDir = join(root, folder, "rules");
  const metadataPath = join(root, metadata);
  const rulesRel = relative(root, rulesDir) || `${folder}/rules`;

  const bundled = loadBundledCursorRules(standardRoot).map((rule) => ({
    ...rule,
    managedName: rule.managedName.replace(/\.mdc$/, extension),
    content: convert(rule.content),
  }));
  const desired = new Map(bundled.map((r) => [r.managedName, r]));

  const baseline = loadBaseline({ root: standardRoot });
  const desiredMetadata = {
    managedBy: MANAGED_BY,
    cliVersion: packageVersion(),
    baselineVersion: baseline.version,
    rules: [...desired.keys()].sort(),
  };
  const desiredMetadataText = `${JSON.stringify(desiredMetadata, null, 2)}\n`;

  /** @type {SyncFileResult[]} */
  const files = [];

  if (!dryRun) {
    mkdirSync(rulesDir, { recursive: true });
  }

  const existingNames = existsSync(rulesDir)
    ? readdirSync(rulesDir).filter((name) => name.endsWith(extension))
    : [];

  for (const rule of bundled) {
    const targetPath = join(rulesDir, rule.managedName);
    const relPath = join(rulesRel, rule.managedName);

    if (!existsSync(targetPath)) {
      files.push({
        action: "created",
        file: rule.managedName,
        path: relPath,
      });
      if (!dryRun) {
        writeFileSync(targetPath, rule.content, "utf8");
      }
      continue;
    }

    const existing = readFileSync(targetPath, "utf8");
    if (!isManagedContent(existing)) {
      files.push({
        action: "conflict",
        file: rule.managedName,
        path: relPath,
        id: conflictId,
        message:
          `Existing unmanaged ${label} rule conflicts with Forbundo managed filename. File was not overwritten.`,
      });
      continue;
    }

    if (existing === rule.content) {
      files.push({
        action: "unchanged",
        file: rule.managedName,
        path: relPath,
      });
    } else {
      files.push({
        action: "updated",
        file: rule.managedName,
        path: relPath,
      });
      if (!dryRun) {
        writeFileSync(targetPath, rule.content, "utf8");
      }
    }
  }

  for (const name of existingNames.sort()) {
    if (desired.has(name)) {
      continue;
    }

    const targetPath = join(rulesDir, name);
    const relPath = join(rulesRel, name);
    const existing = readFileSync(targetPath, "utf8");

    if (!isManagedContent(existing)) {
      // Prefix alone is not ownership — leave unmanaged files alone.
      continue;
    }

    files.push({
      action: "removed",
      file: name,
      path: relPath,
    });
    if (!dryRun) {
      rmSync(targetPath, { force: true });
    }
  }

  const summary = {
    created: files.filter((f) => f.action === "created").length,
    updated: files.filter((f) => f.action === "updated").length,
    unchanged: files.filter((f) => f.action === "unchanged").length,
    removed: files.filter((f) => f.action === "removed").length,
    conflicts: files.filter((f) => f.action === "conflict").length,
  };

  let metadataAction = "unchanged";
  const existingMeta = existsSync(metadataPath)
    ? readFileSync(metadataPath, "utf8")
    : null;
  if (existingMeta !== desiredMetadataText) {
    metadataAction = existingMeta == null ? "created" : "updated";
    if (!dryRun) {
      mkdirSync(join(root, folder), { recursive: true });
      writeFileSync(metadataPath, desiredMetadataText, "utf8");
    }
  }

  const changed =
    summary.created + summary.updated + summary.removed > 0 ||
    metadataAction !== "unchanged";

  let result;
  if (summary.conflicts > 0) {
    result = "conflict";
  } else if (changed) {
    result = "synced";
  } else {
    result = "unchanged";
  }

  return {
    toolVersion: packageVersion(),
    baselineVersion: baseline.version,
    result,
    target: rulesRel,
    metadata,
    metadataAction,
    dryRun,
    summary,
    files,
    exitCode: summary.conflicts > 0 ? 1 : 0,
  };
}
