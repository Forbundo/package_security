import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import {
  isIgnoredDirectoryName,
  isPathInsideRoot,
  isScannableSourceFile,
} from "./discoverFiles.js";

/** Git object modes we refuse to scan as source text. */
const SKIP_INDEX_MODES = new Set([
  "120000", // symlink
  "160000", // gitlink / submodule
]);

/**
 * Resolve to a canonical absolute path when possible (handles /var → /private/var).
 * @param {string} path
 */
function canonicalPath(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}
/**
 * Run git with a fixed argv array (no shell).
 * @param {string[]} args
 * @param {{ cwd: string, input?: string | Buffer, maxBuffer?: number }} options
 * @returns {string} stdout
 */
export function runGit(args, { cwd, input, maxBuffer = 16 * 1024 * 1024 } = {}) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    input,
    maxBuffer,
    // Explicit: never invoke a shell — argv is passed directly to git.
    shell: false,
  });

  if (result.error) {
    if (result.error.code === "ENOENT") {
      throw new Error(
        "git is not installed or not available on PATH (required for git-based scan modes)"
      );
    }
    throw new Error(`Failed to run git: ${result.error.message}`);
  }

  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim();
    throw new Error(
      detail || `git ${args.join(" ")} failed (exit ${result.status})`
    );
  }

  return result.stdout ?? "";
}

/**
 * @param {string} cwd
 * @returns {string} absolute repo root
 */
export function resolveGitRepoRoot(cwd) {
  const start = resolve(cwd);
  try {
    const root = runGit(["rev-parse", "--show-toplevel"], {
      cwd: start,
    }).trim();
    if (!root) {
      throw new Error(`Not a git repository: ${start}`);
    }
    return canonicalPath(root);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/not a git repository/i.test(message)) {
      throw new Error(`Not a git repository: ${canonicalPath(start)}`);
    }
    throw err;
  }
}

/**
 * Parse `git diff --name-status` lines. For renames/copies, keep the new path.
 * @param {string} stdout
 * @returns {string[]} paths relative to repo root
 */
export function parseNameStatusPaths(stdout) {
  const paths = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line) continue;
    // status may be "M", "A", "D", "R100", "C050", …
    const tab = line.indexOf("\t");
    if (tab === -1) continue;
    const status = line.slice(0, tab);
    const rest = line.slice(tab + 1);
    const parts = rest.split("\t");
    if (/^[RC]/.test(status)) {
      // rename/copy: old \t new — scan new path when it exists
      const next = parts[parts.length - 1];
      if (next) paths.push(next);
    } else if (status.startsWith("D")) {
      // deleted — skip
      continue;
    } else {
      const path = parts[0];
      if (path) paths.push(path);
    }
  }
  return paths;
}

/**
 * True if any directory segment of a repo-relative path is ignored by full scan.
 * @param {string} relativePath
 */
export function hasIgnoredDirectorySegment(relativePath) {
  const parts = relativePath.split(/[/\\]/).filter(Boolean);
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (isIgnoredDirectoryName(parts[i])) return true;
  }
  return false;
}

/**
 * Apply the same eligibility rules as full-tree discovery to a candidate path.
 * @param {string} repoRoot absolute
 * @param {string} relativePath repo-relative (from git)
 * @returns {string | null} absolute path to scan, or null to skip
 */
export function resolveEligibleChangedFile(repoRoot, relativePath) {
  const normalized = relativePath.split(/[/\\]/).join("/");
  if (!normalized || normalized === ".") return null;
  if (hasIgnoredDirectorySegment(normalized)) return null;

  const absolute = resolve(repoRoot, normalized);
  if (!isPathInsideRoot(repoRoot, absolute)) return null;

  if (!existsSync(absolute)) return null;

  let stat;
  try {
    stat = lstatSync(absolute);
  } catch {
    return null;
  }

  let target = absolute;
  if (stat.isSymbolicLink()) {
    try {
      target = realpathSync(absolute);
    } catch {
      return null;
    }
    if (!isPathInsideRoot(repoRoot, target)) return null;
    try {
      stat = lstatSync(target);
    } catch {
      return null;
    }
  }

  if (!stat.isFile()) return null;
  if (!isScannableSourceFile(target)) return null;
  return target;
}

/**
 * Discover changed source files vs HEAD: staged + unstaged + untracked.
 * Paths are absolute; display paths should be relative to repo root.
 *
 * @param {{ cwd?: string }} [options]
 * @returns {{ repoRoot: string, files: string[] }}
 */
export function discoverChangedSourceFiles({ cwd = process.cwd() } = {}) {
  const repoRoot = resolveGitRepoRoot(cwd);

  try {
    runGit(["rev-parse", "--verify", "HEAD"], { cwd: repoRoot });
  } catch {
    throw new Error(
      `Git repository has no commits yet (no HEAD): ${repoRoot}`
    );
  }

  // Staged + unstaged modifications relative to HEAD; exclude deletes.
  // Renames/copies: name-status yields the destination path.
  const diffOut = runGit(
    ["diff", "--name-status", "--diff-filter=ACMR", "HEAD"],
    { cwd: repoRoot }
  );
  const untrackedOut = runGit(
    ["ls-files", "--others", "--exclude-standard"],
    { cwd: repoRoot }
  );

  const candidates = new Set([
    ...parseNameStatusPaths(diffOut),
    ...untrackedOut
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
  ]);

  const files = [];
  for (const rel of candidates) {
    const absolute = resolveEligibleChangedFile(repoRoot, rel);
    if (absolute) files.push(absolute);
  }

  files.sort((a, b) => a.localeCompare(b));
  return { repoRoot, files };
}

/**
 * Path-only eligibility for staged blobs (no working-tree existence required).
 * @param {string} relativePath
 * @returns {boolean}
 */
export function isEligibleStagedSourcePath(relativePath) {
  const normalized = relativePath.split(/[/\\]/).join("/");
  if (!normalized || normalized === ".") return false;
  if (hasIgnoredDirectorySegment(normalized)) return false;
  if (!isScannableSourceFile(normalized)) return false;
  return true;
}

/**
 * Ensure the repository has commits (HEAD exists).
 * @param {string} repoRoot
 */
function assertGitHead(repoRoot) {
  try {
    runGit(["rev-parse", "--verify", "HEAD"], { cwd: repoRoot });
  } catch {
    throw new Error(
      `Git repository has no commits yet (no HEAD): ${repoRoot}`
    );
  }
}

/**
 * Read blob text from the Git index (stage 0) for a path.
 * @param {string} repoRoot
 * @param {string} relativePath
 * @returns {string}
 */
export function readIndexBlob(repoRoot, relativePath) {
  // Single argv element — spaces/special chars are safe without a shell.
  return runGit(["show", `:0:${relativePath}`], { cwd: repoRoot });
}

/**
 * @param {string} repoRoot
 * @param {string} relativePath
 * @returns {string | null} mode string (e.g. 100644) or null if missing
 */
export function readIndexMode(repoRoot, relativePath) {
  const out = runGit(["ls-files", "--stage", "--", relativePath], {
    cwd: repoRoot,
  }).trim();
  if (!out) return null;
  // Prefer stage 0 line: <mode> <sha> <stage>\t<path>
  for (const line of out.split(/\r?\n/)) {
    const m = /^([0-9]{6})\s+[0-9a-f]+\s+(\d+)\t/.exec(line);
    if (!m) continue;
    if (m[2] === "0") return m[1];
  }
  const first = /^([0-9]{6})\s+/.exec(out);
  return first ? first[1] : null;
}

/**
 * True when the working tree differs from the index for this path.
 * @param {string} repoRoot
 * @param {string} relativePath
 */
export function hasUnstagedChanges(repoRoot, relativePath) {
  const result = spawnSync(
    "git",
    ["diff", "--quiet", "--", relativePath],
    {
      cwd: repoRoot,
      encoding: "utf8",
      shell: false,
    }
  );
  if (result.error) {
    if (result.error.code === "ENOENT") {
      throw new Error(
        "git is not installed or not available on PATH (required for git-based scan modes)"
      );
    }
    throw new Error(`Failed to run git: ${result.error.message}`);
  }
  // exit 0 = no unstaged diff; 1 = differences; other = error
  if (result.status === 0) return false;
  if (result.status === 1) return true;
  const detail = (result.stderr || result.stdout || "").trim();
  throw new Error(
    detail || `git diff --quiet failed (exit ${result.status})`
  );
}

/** Canonical consumer-repo manifest path (repo root). */
export const SECURITY_MANIFEST_REL = "security.manifest.yaml";

/**
 * Normalize a git path to forward-slash relative form.
 * @param {string} relativePath
 */
function normalizeRel(relativePath) {
  return relativePath.split(/[/\\]/).join("/");
}

/**
 * Inspect whether `security.manifest.yaml` is part of the staged commit.
 *
 * - not_staged: not in the index diff (precommit skips validate/check)
 * - staged: added/modified/renamed-to — content is the index blob
 * - staged_deleted: deleted or renamed-away — no index blob
 *
 * @param {{ cwd?: string }} [options]
 * @returns {{
 *   repoRoot: string,
 *   state: "not_staged" | "staged" | "staged_deleted",
 *   content?: string,
 *   partiallyStaged?: boolean,
 * }}
 */
export function inspectStagedManifest({ cwd = process.cwd() } = {}) {
  const repoRoot = resolveGitRepoRoot(cwd);
  assertGitHead(repoRoot);

  const diffOut = runGit(["diff", "--cached", "--name-status"], {
    cwd: repoRoot,
  });

  /** @type {"not_staged" | "staged" | "staged_deleted"} */
  let state = "not_staged";

  for (const line of diffOut.split(/\r?\n/)) {
    if (!line) continue;
    const tab = line.indexOf("\t");
    if (tab === -1) continue;
    const status = line.slice(0, tab);
    const parts = line.slice(tab + 1).split("\t");

    if (/^[RC]/.test(status)) {
      const from = normalizeRel(parts[0] ?? "");
      const to = normalizeRel(parts[parts.length - 1] ?? "");
      if (to === SECURITY_MANIFEST_REL) {
        state = "staged";
      } else if (from === SECURITY_MANIFEST_REL) {
        state = "staged_deleted";
      }
    } else if (status.startsWith("D")) {
      if (normalizeRel(parts[0] ?? "") === SECURITY_MANIFEST_REL) {
        state = "staged_deleted";
      }
    } else if (normalizeRel(parts[0] ?? "") === SECURITY_MANIFEST_REL) {
      // A/M/T/… — path present in the next commit
      state = "staged";
    }
  }

  if (state === "not_staged") {
    return { repoRoot, state };
  }

  if (state === "staged_deleted") {
    return { repoRoot, state };
  }

  const content = readIndexBlob(repoRoot, SECURITY_MANIFEST_REL);
  const partiallyStaged = hasUnstagedChanges(repoRoot, SECURITY_MANIFEST_REL);
  return { repoRoot, state, content, partiallyStaged };
}

/**
 * Discover staged source units from the Git index (next commit content).
 *
 * @param {{ cwd?: string }} [options]
 * @returns {{
 *   repoRoot: string,
 *   units: Array<{
 *     relativePath: string,
 *     source: string,
 *     partiallyStaged: boolean,
 *   }>
 * }}
 */
export function discoverStagedSourceUnits({ cwd = process.cwd() } = {}) {
  const repoRoot = resolveGitRepoRoot(cwd);
  assertGitHead(repoRoot);

  const diffOut = runGit(
    ["diff", "--cached", "--name-status", "--diff-filter=ACMR"],
    { cwd: repoRoot }
  );

  const candidates = [...new Set(parseNameStatusPaths(diffOut))];
  const units = [];

  for (const rel of candidates) {
    const normalized = rel.split(/[/\\]/).join("/");
    if (!isEligibleStagedSourcePath(normalized)) continue;

    const mode = readIndexMode(repoRoot, normalized);
    if (mode && SKIP_INDEX_MODES.has(mode)) continue;

    let source;
    try {
      source = readIndexBlob(repoRoot, normalized);
    } catch {
      continue;
    }

    units.push({
      relativePath: normalized,
      source,
      partiallyStaged: hasUnstagedChanges(repoRoot, normalized),
    });
  }

  units.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return { repoRoot, units };
}
