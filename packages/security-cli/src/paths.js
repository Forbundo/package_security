import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Path resolution for security-standard assets.
 *
 * Order:
 *   1. FORBUNDO_SECURITY_STANDARD_ROOT (explicit override)
 *   2. Bundled <package>/standard/  ← normal published/packed runtime
 *   3. Monorepo fallback ONLY in identifiable development checkout
 *      (package lives at <repo>/packages/security-cli and repo has SoT files)
 *
 * Installed packages must never walk parent directories looking for a
 * random security-standard repo. Missing/corrupt bundled data fails closed.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
export const packageRoot = resolve(__dirname, "..");

export function looksLikeStandardRoot(dir) {
  return (
    existsSync(join(dir, "VERSION")) &&
    existsSync(join(dir, "controls", "controls.yaml")) &&
    existsSync(join(dir, "manifest", "schema.json"))
  );
}

/**
 * True only when this package checkout is the monorepo package path:
 *   <repo>/packages/security-cli
 */
export function isMonorepoDevelopmentCheckout(root = packageRoot) {
  const repoCandidate = resolve(root, "../..");
  if (!looksLikeStandardRoot(repoCandidate)) {
    return false;
  }
  const expectedPackageDir = resolve(repoCandidate, "packages", "security-cli");
  return expectedPackageDir === resolve(root);
}

/**
 * @param {{ packageRoot?: string, env?: NodeJS.ProcessEnv }} [options]
 * @returns {{ root: string, source: "env" | "bundled" | "monorepo" }}
 */
export function resolveStandardLocation(options = {}) {
  const root = resolve(options.packageRoot ?? packageRoot);
  const env = options.env ?? process.env;

  const fromEnv = env.FORBUNDO_SECURITY_STANDARD_ROOT;
  if (fromEnv) {
    const resolved = resolve(fromEnv);
    if (!looksLikeStandardRoot(resolved)) {
      throw new Error(
        `FORBUNDO_SECURITY_STANDARD_ROOT does not look like a security-standard root: ${resolved}`
      );
    }
    return { root: resolved, source: "env" };
  }

  const bundled = join(root, "standard");
  if (looksLikeStandardRoot(bundled)) {
    return { root: bundled, source: "bundled" };
  }

  if (isMonorepoDevelopmentCheckout(root)) {
    const monorepoRoot = resolve(root, "../..");
    return { root: monorepoRoot, source: "monorepo" };
  }

  throw new Error(
    "Bundled security-standard assets are missing or incomplete under package/standard/. " +
      "Reinstall the package or run npm run prepare-standard during development."
  );
}

export function resolveStandardRoot(options = {}) {
  return resolveStandardLocation(options).root;
}

export function getStandardPaths(root = resolveStandardRoot()) {
  return {
    root,
    versionFile: join(root, "VERSION"),
    controlsFile: join(root, "controls", "controls.yaml"),
    schemaFile: join(root, "manifest", "schema.json"),
    cursorRulesDir: join(root, "cursor", "rules"),
    cursorReadme: join(root, "cursor", "README.md"),
  };
}

export function resolveManifestPath(cwd = process.cwd(), manifestOption) {
  if (manifestOption) {
    return resolve(cwd, manifestOption);
  }
  return resolve(cwd, "security.manifest.yaml");
}
