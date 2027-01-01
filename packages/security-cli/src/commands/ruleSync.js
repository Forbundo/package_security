import { printHuman, printJson } from "../output.js";
import { RULE_TOOLS } from "../cursor/managedRule.js";
import { syncRules } from "../cursor/sync.js";

/**
 * @param {{
 *   target?: string,
 *   json?: boolean,
 *   dryRun?: boolean,
 *   cwd?: string,
 *   tool?: "cursor" | "claude",
 * }} options
 */
export function runRuleSync({
  target,
  json = false,
  dryRun = false,
  cwd = process.cwd(),
  tool = "cursor",
} = {}) {
  const payload = syncRules({
    tool,
    targetRoot: target ?? cwd,
    dryRun,
  });

  if (json) {
    printJson({
      toolVersion: payload.toolVersion,
      baselineVersion: payload.baselineVersion,
      result: payload.result,
      target: payload.target,
      metadata: payload.metadata,
      metadataAction: payload.metadataAction,
      dryRun: payload.dryRun,
      summary: payload.summary,
      files: payload.files,
    });
    return payload.exitCode;
  }

  const lines = [
    `Forbundo ${RULE_TOOLS[tool].label} Security Rules`,
    "",
    `Target: ${payload.target}`,
  ];
  if (payload.dryRun) {
    lines.push("Mode: dry-run (no filesystem changes)");
  }
  lines.push("");

  const actionLabel = {
    created: "CREATE",
    updated: "UPDATE",
    unchanged: "UNCHANGED",
    removed: "REMOVE",
    conflict: "WARN",
  };

  for (const file of payload.files) {
    const tag = actionLabel[file.action] ?? file.action.toUpperCase();
    if (file.action === "conflict") {
      lines.push(
        `${tag}  ${file.id}: ${file.message}`
      );
      lines.push(`      ${file.path}`);
    } else {
      lines.push(`${tag.padEnd(9)} ${file.file}`);
    }
  }

  if (payload.metadataAction !== "unchanged") {
    lines.push(
      `${(payload.metadataAction === "created" ? "CREATE" : "UPDATE").padEnd(9)} ${payload.metadata}`
    );
  }

  lines.push("");
  lines.push("Summary:");
  lines.push(`Created: ${payload.summary.created}`);
  lines.push(`Updated: ${payload.summary.updated}`);
  lines.push(`Unchanged: ${payload.summary.unchanged}`);
  lines.push(`Removed: ${payload.summary.removed}`);
  lines.push(`Conflicts: ${payload.summary.conflicts}`);
  lines.push("");
  lines.push(
    "Note: Synced rules are development guidance derived from the security baseline — not compliance evidence or enforcement."
  );

  printHuman(lines);
  return payload.exitCode;
}
