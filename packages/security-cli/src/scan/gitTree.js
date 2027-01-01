import { spawnSync } from "node:child_process";
import { isEligibleStagedSourcePath, runGit } from "./gitChangedFiles.js";
import { normalizeFindingPath } from "./fingerprint.js";

/** Git blob modes we refuse to scan as source text. */
const SKIP_BLOB_MODES = new Set([
  "120000", // symlink
  "160000", // gitlink / submodule
]);

const SHA_RE = /^[0-9a-f]{40,64}$/i;
const CAT_FILE_MAX_BUFFER = 64 * 1024 * 1024;

/**
 * Resolve a user/CI-supplied ref to an immutable commit SHA.
 * Uses argv arrays only — the ref is never interpolated into a shell string.
 *
 * @param {string} repoRoot
 * @param {string} ref
 * @returns {string} full commit SHA
 */
export function resolveCommitSha(repoRoot, ref) {
  if (typeof ref !== "string" || ref.length === 0) {
    throw new Error("Git ref must be a non-empty string");
  }
  if (ref.includes("\0") || /[\r\n]/.test(ref)) {
    throw new Error("Invalid Git ref: contains control characters");
  }

  try {
    const sha = runGit(
      ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`],
      { cwd: repoRoot }
    ).trim();
    if (!SHA_RE.test(sha)) {
      throw new Error(`Unable to resolve Git commit ref: ${ref}`);
    }
    return sha;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/Unable to resolve Git commit ref/.test(message)) throw err;
    throw new Error(`Unable to resolve Git commit ref: ${ref}`);
  }
}

export function shortSha(sha) {
  return String(sha).slice(0, 7);
}

/**
 * @param {string} repoRoot
 * @param {string} commitSha
 * @returns {Array<{ mode: string, sha: string, path: string }>}
 */
export function listCommitBlobs(repoRoot, commitSha) {
  const stdout = runGit(
    ["ls-tree", "-r", "--full-tree", "-z", commitSha],
    { cwd: repoRoot }
  );
  const entries = [];
  for (const rec of stdout.split("\0")) {
    if (!rec) continue;
    const tab = rec.indexOf("\t");
    if (tab === -1) continue;
    const meta = rec.slice(0, tab);
    const path = rec.slice(tab + 1);
    const parts = meta.split(" ");
    if (parts.length < 3) continue;
    const [mode, type, sha] = parts;
    if (type !== "blob") continue;
    if (SKIP_BLOB_MODES.has(mode)) continue;
    entries.push({ mode, sha, path: normalizeFindingPath(path) });
  }
  return entries;
}

/**
 * Parse `git cat-file --batch` stdout (binary-safe).
 * @param {Buffer} buffer
 * @returns {Map<string, string | null>}
 */
export function parseCatFileBatch(buffer) {
  const map = new Map();
  let offset = 0;
  while (offset < buffer.length) {
    const nl = buffer.indexOf(0x0a, offset);
    if (nl === -1) break;
    const header = buffer.slice(offset, nl).toString("utf8");
    offset = nl + 1;

    if (/\smissing$/.test(header)) {
      const sha = header.split(" ")[0];
      map.set(sha, null);
      continue;
    }

    const parsed = /^([0-9a-f]{40,64}) (\S+) (\d+)$/i.exec(header);
    if (!parsed) {
      throw new Error(`Unexpected git cat-file header: ${header}`);
    }
    const sha = parsed[1];
    const size = Number(parsed[3]);
    if (!Number.isFinite(size) || size < 0) {
      throw new Error(`Unexpected git cat-file size in header: ${header}`);
    }
    if (offset + size > buffer.length) {
      throw new Error("Truncated git cat-file --batch output");
    }
    const content = buffer.slice(offset, offset + size).toString("utf8");
    offset += size;
    if (buffer[offset] === 0x0a) offset += 1;
    map.set(sha, content);
  }
  return map;
}

/**
 * Read blob contents by SHA using one `git cat-file --batch` subprocess.
 * @param {string} repoRoot
 * @param {string[]} shas
 * @returns {Map<string, string | null>}
 */
export function readBlobsBySha(repoRoot, shas) {
  const map = new Map();
  if (shas.length === 0) return map;

  const result = spawnSync("git", ["cat-file", "--batch"], {
    cwd: repoRoot,
    input: `${shas.join("\n")}\n`,
    encoding: undefined,
    maxBuffer: CAT_FILE_MAX_BUFFER,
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
    const detail = (result.stderr ?? Buffer.alloc(0)).toString("utf8").trim();
    throw new Error(
      detail || `git cat-file --batch failed (exit ${result.status})`
    );
  }

  const stdout = Buffer.isBuffer(result.stdout)
    ? result.stdout
    : Buffer.from(result.stdout ?? "");
  return parseCatFileBatch(stdout);
}

/**
 * Eligible source units from a commit tree. Never reads the working tree.
 *
 * @param {string} repoRoot
 * @param {string} commitSha
 * @returns {Array<{ relativePath: string, source: string }>}
 */
export function readEligibleSourceUnitsFromCommit(repoRoot, commitSha) {
  const blobs = listCommitBlobs(repoRoot, commitSha);
  const eligible = blobs.filter((b) => isEligibleStagedSourcePath(b.path));
  const uniqueShas = [...new Set(eligible.map((b) => b.sha))];
  const contents = readBlobsBySha(repoRoot, uniqueShas);

  const units = [];
  for (const blob of eligible) {
    const source = contents.get(blob.sha);
    if (source == null) continue;
    units.push({
      relativePath: blob.path,
      source,
    });
  }
  units.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return units;
}

/**
 * Read one blob as UTF-8 text from a commit, or null if it does not exist.
 * Working tree is never consulted.
 *
 * @param {string} repoRoot
 * @param {string} commitSha
 * @param {string} relativePath
 * @returns {string | null}
 */
export function readCommitBlobText(repoRoot, commitSha, relativePath) {
  const path = normalizeFindingPath(relativePath);
  const spec = `${commitSha}:${path}`;
  const exists = spawnSync("git", ["cat-file", "-e", spec], {
    cwd: repoRoot,
    encoding: "utf8",
    shell: false,
  });
  if (exists.error) {
    if (exists.error.code === "ENOENT") {
      throw new Error(
        "git is not installed or not available on PATH (required for git-based scan modes)"
      );
    }
    throw new Error(`Failed to run git: ${exists.error.message}`);
  }
  if (exists.status !== 0) {
    return null;
  }
  return runGit(["show", spec], { cwd: repoRoot });
}
