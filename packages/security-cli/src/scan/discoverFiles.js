import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";

const SOURCE_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
]);

const IGNORED_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "coverage",
  "vendor",
  ".turbo",
  ".vercel",
  ".cache",
  "out",
  "generated",
  "__generated__",
  ".output",
]);

/**
 * @param {string} name directory basename
 */
export function isIgnoredDirectoryName(name) {
  if (IGNORED_DIR_NAMES.has(name)) return true;
  // Skip other dot-directories (e.g. .idea) but allow scanning normal dirs
  if (name.startsWith(".") && name !== ".") return true;
  return false;
}

/**
 * @param {string} filePath
 */
export function isMinifiedFileName(filePath) {
  const base = filePath.split(/[/\\]/).pop() ?? "";
  if (/\.min\.(js|mjs|cjs|jsx|ts|tsx)$/i.test(base)) return true;
  if (/-min\.(js|mjs|cjs)$/i.test(base)) return true;
  return false;
}

/**
 * @param {string} filePath
 */
export function isScannableSourceFile(filePath) {
  const ext = extname(filePath).toLowerCase();
  if (!SOURCE_EXTENSIONS.has(ext)) return false;
  if (isMinifiedFileName(filePath)) return false;
  return true;
}

/**
 * @param {string} root absolute
 * @param {string} candidate absolute
 */
export function isPathInsideRoot(root, candidate) {
  const normalizedRoot = resolve(root);
  const normalized = resolve(candidate);
  if (normalized === normalizedRoot) return true;
  const prefix = normalizedRoot.endsWith(sep)
    ? normalizedRoot
    : normalizedRoot + sep;
  return normalized.startsWith(prefix);
}

/**
 * Relative path for display (posix-style separators).
 * @param {string} root
 * @param {string} filePath
 */
export function displayPath(root, filePath) {
  const resolvedRoot = resolve(root);
  const resolvedFile = resolve(filePath);
  try {
    if (lstatSync(resolvedRoot).isFile()) {
      return resolvedFile.split(/[/\\]/).pop() ?? ".";
    }
  } catch {
    // fall through to relative
  }
  const rel = relative(resolvedRoot, resolvedFile);
  return rel.split(sep).join("/") || ".";
}

/**
 * Discover source files under root. Does not follow symlinks that escape root.
 *
 * @param {string} rootDir absolute or relative path
 * @returns {string[]} absolute file paths, sorted
 */
export function discoverSourceFiles(rootDir) {
  const root = resolve(rootDir);
  let rootStat;
  try {
    rootStat = lstatSync(root);
  } catch (err) {
    throw new Error(`Scan path does not exist: ${root}`);
  }

  if (rootStat.isFile() || (rootStat.isSymbolicLink() && !rootStat.isDirectory())) {
    let target = root;
    if (rootStat.isSymbolicLink()) {
      try {
        target = realpathSync(root);
      } catch {
        throw new Error(`Scan path symlink could not be resolved: ${root}`);
      }
      if (!isPathInsideRoot(resolve(root, ".."), target) && resolve(target) !== resolve(root)) {
        // Allow scanning a single file when the path itself is the file argument
      }
    }
    const fileStat = lstatSync(target);
    if (fileStat.isFile() && isScannableSourceFile(target)) {
      return [target];
    }
    throw new Error(`Scan path is not a directory or source file: ${root}`);
  }

  const resolvedRoot = rootStat.isSymbolicLink() ? realpathSync(root) : root;
  const files = [];
  const stack = [resolvedRoot];

  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = join(current, entry.name);

      let stat;
      try {
        stat = lstatSync(fullPath);
      } catch {
        continue;
      }

      if (stat.isSymbolicLink()) {
        let real;
        try {
          real = realpathSync(fullPath);
        } catch {
          continue;
        }
        if (!isPathInsideRoot(resolvedRoot, real)) {
          continue;
        }
        let realStat;
        try {
          realStat = lstatSync(real);
        } catch {
          continue;
        }
        if (realStat.isDirectory()) {
          if (isIgnoredDirectoryName(entry.name)) continue;
          stack.push(real);
        } else if (realStat.isFile() && isScannableSourceFile(real)) {
          files.push(real);
        }
        continue;
      }

      if (stat.isDirectory()) {
        if (isIgnoredDirectoryName(entry.name)) continue;
        stack.push(fullPath);
        continue;
      }

      if (stat.isFile() && isScannableSourceFile(fullPath)) {
        files.push(fullPath);
      }
    }
  }

  files.sort((a, b) => a.localeCompare(b));
  return files;
}
