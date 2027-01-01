import { existsSync, lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import {
  resolveGitRepoRoot,
  runGit,
} from "../scan/gitChangedFiles.js";

/**
 * @param {string} path
 */
export function canonicalPath(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * Resolve Git's hooks directory for this worktree/repo (worktree-safe).
 * Prefer `git rev-parse --git-path hooks` over assuming `<root>/.git/hooks`.
 *
 * @param {string} [cwd]
 * @returns {{ repoRoot: string, hooksDir: string, hookPath: string }}
 */
export function resolveHookPaths(cwd = process.cwd()) {
  const repoRoot = resolveGitRepoRoot(cwd);
  const rawHooks = runGit(["rev-parse", "--git-path", "hooks"], {
    cwd: repoRoot,
  }).trim();
  if (!rawHooks) {
    throw new Error("git rev-parse --git-path hooks returned empty path");
  }

  const hooksDirAbs = isAbsolute(rawHooks)
    ? resolve(rawHooks)
    : resolve(repoRoot, rawHooks);

  // Prefer realpath when the directory exists; otherwise keep resolved absolute.
  const hooksDir = existsSync(hooksDirAbs)
    ? canonicalPath(hooksDirAbs)
    : hooksDirAbs;

  const hookPath = join(hooksDir, "pre-commit");
  return { repoRoot, hooksDir, hookPath };
}

/**
 * Expected local CLI binary path (v1 monorepo assumption: git root node_modules).
 * @param {string} repoRoot
 */
export function resolveLocalBinaryPath(repoRoot) {
  return join(repoRoot, "node_modules", ".bin", "forbundo-security");
}

/**
 * True if path is executable by owner/group/other.
 * @param {import("node:fs").Stats} stat
 */
export function isExecutableMode(stat) {
  return (stat.mode & 0o111) !== 0;
}

/**
 * Ensure write target is exactly `<hooksDir>/pre-commit`.
 * @param {string} hooksDir
 * @param {string} hookPath
 */
export function assertHookPathInsideHooksDir(hooksDir, hookPath) {
  const expected = join(resolve(hooksDir), "pre-commit");
  const actual = resolve(hookPath);
  if (actual !== expected) {
    throw new Error(
      `Refusing hook path outside Git hooks directory: ${actual} (expected ${expected})`
    );
  }
}

/**
 * @param {string} path
 */
export function inspectPath(path) {
  if (!existsSync(path)) {
    return { exists: false, isSymlink: false, isFile: false };
  }
  const stat = lstatSync(path);
  return {
    exists: true,
    isSymlink: stat.isSymbolicLink(),
    isFile: stat.isFile(),
    mode: stat.mode,
  };
}
