import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { packageVersion, printHuman, printJson } from "../output.js";
import { inspectPreCommitHook } from "../hooks/inspect.js";
import {
  buildCanonicalPreCommitHook,
  manualIntegrationSnippet,
} from "../hooks/managedHook.js";
import {
  assertHookPathInsideHooksDir,
  canonicalPath,
} from "../hooks/paths.js";

const HOOK_MODE = 0o755;

/**
 * @param {ReturnType<typeof inspectPreCommitHook>} info
 */
function buildPreCommitPayload(info) {
  return {
    status: info.status,
    managed: info.managed,
    path: info.hookPath,
    symlink: info.symlink,
    executable: info.executable,
    contentMatches: info.contentMatches,
    binary: {
      status: info.binary.status,
      path: info.binary.path,
    },
  };
}

/**
 * @param {ReturnType<typeof inspectPreCommitHook>} info
 */
function printConflictGuidance(info) {
  const lines = [
    "Forbundo Security Hooks",
    "",
    "Pre-commit: conflict",
    "",
  ];
  if (info.symlink) {
    lines.push(
      "Existing pre-commit path is a symlink and was not modified.",
      "Remove the symlink manually if you want Forbundo to manage this hook.",
      ""
    );
  } else {
    lines.push(
      "Existing user-managed pre-commit hook was not modified.",
      "",
      "To integrate Forbundo security manually, add these lines to your existing hook:",
      "",
      manualIntegrationSnippet(),
      "",
      "After manual integration, security-cli does not own that hook.",
      "`forbundo-security hooks status` will continue to report conflict — intentional in v1.",
      ""
    );
  }
  printHuman(lines);
}

/**
 * Ensure the Git hooks directory exists when missing (only that directory).
 * @param {string} hooksDir
 * @param {string} hookPath
 */
function ensureHooksDir(hooksDir, hookPath) {
  assertHookPathInsideHooksDir(hooksDir, hookPath);
  if (existsSync(hooksDir)) {
    const st = lstatSync(hooksDir);
    if (st.isSymbolicLink()) {
      throw new Error(
        `Refusing to use symlinked hooks directory: ${hooksDir}`
      );
    }
    if (!st.isDirectory()) {
      throw new Error(`Git hooks path is not a directory: ${hooksDir}`);
    }
    return;
  }
  // Create only the hooks directory itself (and parents if Git path is nested).
  // Destination must still resolve under the reported hooks path parent chain.
  mkdirSync(hooksDir, { recursive: true });
  const created = canonicalPath(hooksDir);
  if (created !== canonicalPath(dirname(hookPath))) {
    throw new Error(
      `Created hooks directory mismatch: ${created} vs ${dirname(hookPath)}`
    );
  }
}

/**
 * Write canonical managed hook (caller must have verified ownership rules).
 * @param {string} hooksDir
 * @param {string} hookPath
 */
function writeManagedHook(hooksDir, hookPath) {
  ensureHooksDir(hooksDir, hookPath);
  if (existsSync(hookPath) && lstatSync(hookPath).isSymbolicLink()) {
    throw new Error(`Refusing to overwrite symlink hook: ${hookPath}`);
  }
  writeFileSync(hookPath, buildCanonicalPreCommitHook(), {
    encoding: "utf8",
    mode: HOOK_MODE,
  });
  chmodSync(hookPath, HOOK_MODE);
}

/**
 * @param {{ json?: boolean, cwd?: string }} [options]
 */
export function runHooksStatus({ json = false, cwd = process.cwd() } = {}) {
  const info = inspectPreCommitHook({ cwd });
  const payload = {
    toolVersion: packageVersion(),
    result: info.status === "conflict" ? "conflict" : "ok",
    preCommit: buildPreCommitPayload(info),
  };

  if (json) {
    printJson(payload);
    return info.status === "conflict" ? 1 : 0;
  }

  const lines = [
    "Forbundo Security Hooks",
    "",
    `Pre-commit: ${info.status}`,
  ];
  if (info.managed) {
    lines.push("Owner: @forbundo/security-cli");
  }
  lines.push(`Path: ${info.hookPath}`);
  lines.push("Command: forbundo-security precommit");
  lines.push(`Binary: ${info.binary.status}`);
  if (info.symlink) {
    lines.push("Note: pre-commit path is a symlink (treated as conflict).");
  }
  if (info.status === "modified") {
    if (!info.contentMatches) {
      lines.push("Note: managed hook content differs from canonical template.");
    }
    if (info.executable === false) {
      lines.push("Note: hook file is not executable.");
    }
  }
  if (info.status === "conflict" && !info.symlink) {
    lines.push("");
    lines.push(
      "Existing hook is not Forbundo-managed. Run install for integration instructions."
    );
  }

  printHuman(lines);
  return info.status === "conflict" ? 1 : 0;
}

/**
 * @param {{ json?: boolean, cwd?: string }} [options]
 */
export function runHooksInstall({ json = false, cwd = process.cwd() } = {}) {
  const before = inspectPreCommitHook({ cwd });

  if (before.symlink) {
    if (json) {
      printJson({
        toolVersion: packageVersion(),
        result: "conflict",
        action: "refused",
        preCommit: buildPreCommitPayload(before),
        error: "pre-commit path is a symlink; refusing to modify",
      });
    } else {
      printConflictGuidance(before);
    }
    return 1;
  }

  if (before.status === "conflict") {
    if (json) {
      printJson({
        toolVersion: packageVersion(),
        result: "conflict",
        action: "refused",
        preCommit: buildPreCommitPayload(before),
        integrationSnippet: manualIntegrationSnippet(),
      });
    } else {
      printConflictGuidance(before);
    }
    return 1;
  }

  /** @type {"created" | "unchanged" | "updated"} */
  let action;
  if (before.status === "not_installed") {
    writeManagedHook(before.hooksDir, before.hookPath);
    action = "created";
  } else if (before.status === "installed") {
    action = "unchanged";
  } else {
    // modified managed — repair content and/or mode
    writeManagedHook(before.hooksDir, before.hookPath);
    action = "updated";
  }

  const after = inspectPreCommitHook({ cwd });
  const payload = {
    toolVersion: packageVersion(),
    result: action,
    action,
    preCommit: buildPreCommitPayload(after),
  };

  if (json) {
    printJson(payload);
    return 0;
  }

  const lines = [
    "Forbundo Security Hooks",
    "",
    `Pre-commit: ${after.status}`,
    `Action: ${action}`,
    "Owner: @forbundo/security-cli",
    `Path: ${after.hookPath}`,
    "Command: forbundo-security precommit",
    `Binary: ${after.binary.status}`,
  ];
  if (after.binary.status === "missing") {
    lines.push("");
    lines.push(
      "Warning: local forbundo-security binary not found at git root node_modules/.bin."
    );
    lines.push(
      "Commits will fail until @forbundo/security-cli is installed at the workspace root."
    );
  }
  printHuman(lines);
  return 0;
}

/**
 * @param {{ json?: boolean, cwd?: string }} [options]
 */
export function runHooksUninstall({ json = false, cwd = process.cwd() } = {}) {
  const before = inspectPreCommitHook({ cwd });

  if (before.status === "not_installed") {
    const payload = {
      toolVersion: packageVersion(),
      result: "noop",
      action: "noop",
      preCommit: buildPreCommitPayload(before),
    };
    if (json) {
      printJson(payload);
    } else {
      printHuman([
        "Forbundo Security Hooks",
        "",
        "Pre-commit: not_installed",
        "Action: noop",
        "No managed hook to remove.",
      ]);
    }
    return 0;
  }

  if (before.symlink || before.status === "conflict" || !before.managed) {
    if (json) {
      printJson({
        toolVersion: packageVersion(),
        result: "conflict",
        action: "refused",
        preCommit: buildPreCommitPayload(before),
        error: before.symlink
          ? "pre-commit path is a symlink; refusing to delete"
          : "unmanaged pre-commit hook was not deleted",
      });
    } else {
      printHuman([
        "Forbundo Security Hooks",
        "",
        "Pre-commit: conflict",
        "",
        before.symlink
          ? "Existing pre-commit path is a symlink and was not deleted."
          : "Existing user-managed pre-commit hook was not deleted.",
        "Only Forbundo-managed hooks (with managed marker) can be uninstalled.",
      ]);
    }
    return 1;
  }

  // Managed (installed or modified) — delete without following symlinks (already checked)
  if (existsSync(before.hookPath) && lstatSync(before.hookPath).isSymbolicLink()) {
    throw new Error(`Refusing to delete symlink hook: ${before.hookPath}`);
  }
  assertHookPathInsideHooksDir(before.hooksDir, before.hookPath);
  unlinkSync(before.hookPath);

  const after = inspectPreCommitHook({ cwd });
  const payload = {
    toolVersion: packageVersion(),
    result: "removed",
    action: "removed",
    preCommit: buildPreCommitPayload(after),
  };

  if (json) {
    printJson(payload);
    return 0;
  }

  printHuman([
    "Forbundo Security Hooks",
    "",
    "Pre-commit: not_installed",
    "Action: removed",
    `Path: ${before.hookPath}`,
  ]);
  return 0;
}

/**
 * @param {{
 *   action: "install" | "status" | "uninstall",
 *   json?: boolean,
 *   cwd?: string,
 * }} options
 */
export function runHooks({ action, json = false, cwd = process.cwd() }) {
  if (action === "install") return runHooksInstall({ json, cwd });
  if (action === "status") return runHooksStatus({ json, cwd });
  if (action === "uninstall") return runHooksUninstall({ json, cwd });
  throw new Error(`Unknown hooks action: ${action}`);
}
