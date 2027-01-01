import { existsSync, lstatSync, readFileSync } from "node:fs";
import {
  isCanonicalHookContent,
  isManagedHookContent,
} from "./managedHook.js";
import {
  isExecutableMode,
  resolveHookPaths,
  resolveLocalBinaryPath,
} from "./paths.js";

/**
 * @typedef {"installed" | "not_installed" | "modified" | "conflict"} PreCommitStatus
 * @typedef {"found" | "missing"} BinaryStatus
 */

/**
 * Inspect pre-commit hook + local binary without writing.
 * Symlinks at the hook path are never followed for ownership decisions.
 *
 * @param {{ cwd?: string }} [options]
 */
export function inspectPreCommitHook({ cwd = process.cwd() } = {}) {
  const { repoRoot, hooksDir, hookPath } = resolveHookPaths(cwd);
  const binaryPath = resolveLocalBinaryPath(repoRoot);

  /** @type {BinaryStatus} */
  let binaryStatus = "missing";
  if (existsSync(binaryPath)) {
    try {
      // `[ -x path ]` checks the path itself (symlink node may carry +x).
      if (isExecutableMode(lstatSync(binaryPath))) {
        binaryStatus = "found";
      }
    } catch {
      binaryStatus = "missing";
    }
  }

  if (!existsSync(hookPath)) {
    return {
      repoRoot,
      hooksDir,
      hookPath,
      status: /** @type {PreCommitStatus} */ ("not_installed"),
      managed: false,
      symlink: false,
      executable: null,
      contentMatches: false,
      binary: { status: binaryStatus, path: binaryPath },
    };
  }

  const stat = lstatSync(hookPath);
  if (stat.isSymbolicLink()) {
    return {
      repoRoot,
      hooksDir,
      hookPath,
      status: /** @type {PreCommitStatus} */ ("conflict"),
      managed: false,
      symlink: true,
      executable: null,
      contentMatches: false,
      binary: { status: binaryStatus, path: binaryPath },
    };
  }

  if (!stat.isFile()) {
    return {
      repoRoot,
      hooksDir,
      hookPath,
      status: /** @type {PreCommitStatus} */ ("conflict"),
      managed: false,
      symlink: false,
      executable: null,
      contentMatches: false,
      binary: { status: binaryStatus, path: binaryPath },
    };
  }

  const raw = readFileSync(hookPath, "utf8");
  const managed = isManagedHookContent(raw);
  const contentMatches = isCanonicalHookContent(raw);
  const executable = isExecutableMode(stat);

  /** @type {PreCommitStatus} */
  let status;
  if (!managed) {
    status = "conflict";
  } else if (contentMatches && executable) {
    status = "installed";
  } else {
    // Managed but drifted content and/or missing +x
    status = "modified";
  }

  return {
    repoRoot,
    hooksDir,
    hookPath,
    status,
    managed,
    symlink: false,
    executable,
    contentMatches,
    binary: { status: binaryStatus, path: binaryPath },
  };
}
