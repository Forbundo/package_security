import { existsSync, readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import { resolveManifestPath } from "../paths.js";

/**
 * Parse YAML text into a manifest object (no filesystem read).
 * @param {string} raw
 * @param {string} sourceLabel used in error messages
 */
export function parseManifestData(raw, sourceLabel = "manifest") {
  let data;
  try {
    data = parseYaml(raw);
  } catch (err) {
    throw new Error(
      `Unable to parse manifest YAML (${sourceLabel}): ${err.message}`
    );
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`Manifest must be a YAML object: ${sourceLabel}`);
  }

  return data;
}

/**
 * Load a manifest from filesystem path and/or in-memory content.
 *
 * When `content` is provided, that YAML is parsed instead of reading the file.
 * `manifestPath` / default path is still used as the display label.
 *
 * @param {{
 *   cwd?: string,
 *   manifestPath?: string,
 *   content?: string,
 * }} [options]
 */
export function loadManifest({
  cwd = process.cwd(),
  manifestPath,
  content,
} = {}) {
  const path = resolveManifestPath(cwd, manifestPath);

  if (content !== undefined) {
    return { path, data: parseManifestData(content, path) };
  }

  if (!existsSync(path)) {
    throw new Error(`Manifest not found: ${path}`);
  }

  return {
    path,
    data: parseManifestData(readFileSync(path, "utf8"), path),
  };
}
