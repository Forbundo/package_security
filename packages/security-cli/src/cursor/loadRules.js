import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { injectManagedMarker, toManagedFileName } from "./managedRule.js";
import { getStandardPaths, resolveStandardRoot } from "../paths.js";

/**
 * @param {string} [standardRoot]
 */
export function getCursorRulesDir(standardRoot = resolveStandardRoot()) {
  return join(standardRoot, "cursor", "rules");
}

/**
 * Fail closed when bundled Cursor rules are missing or empty.
 * @param {string} [standardRoot]
 * @returns {{ sourceName: string, managedName: string, content: string, path: string }[]}
 */
export function loadBundledCursorRules(standardRoot = resolveStandardRoot()) {
  const paths = getStandardPaths(standardRoot);
  const rulesDir = join(paths.root, "cursor", "rules");

  if (!existsSync(rulesDir)) {
    throw new Error(
      `Bundled Cursor rules are missing: ${rulesDir}. ` +
        "Reinstall the package or run npm run prepare-standard during development."
    );
  }

  const names = readdirSync(rulesDir)
    .filter((name) => name.endsWith(".mdc"))
    .sort();

  if (names.length === 0) {
    throw new Error(
      `Bundled Cursor rules directory is empty: ${rulesDir}. ` +
        "Fail closed — refusing to sync an empty rule set."
    );
  }

  return names.map((sourceName) => {
    const path = join(rulesDir, sourceName);
    const raw = readFileSync(path, "utf8");
    // Bundled copies already include the marker; transform is idempotent for SoT/env roots.
    const content = injectManagedMarker(raw);
    return {
      sourceName,
      managedName: toManagedFileName(sourceName),
      content,
      path,
    };
  });
}
