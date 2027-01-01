/**
 * Cursor rule bundling helpers shared by prepare-standard and `cursor sync`.
 *
 * Source of truth (repo root cursor/rules/*.mdc) stays unmarked.
 * Bundled/synced copies get a managed HTML comment after YAML frontmatter.
 */

export const MANAGED_BY = "@forbundo/security-cli";

export const MANAGED_MARKER_LINE =
  `<!-- Managed by ${MANAGED_BY}. Do not edit directly; update the @forbundo/security-cli package and run \`forbundo-security cursor sync\`. -->`;

export const MANAGED_FILE_PREFIX = "forbundo-";

export const METADATA_RELATIVE_PATH = joinCursorMetaPath();

function joinCursorMetaPath() {
  return ".cursor/forbundo-security.json";
}

/**
 * @param {string} content
 */
export function normalizeNewlines(content) {
  return content.replace(/\r\n/g, "\n");
}

/**
 * @param {string} content
 */
export function isManagedContent(content) {
  return normalizeNewlines(content).includes(`Managed by ${MANAGED_BY}`);
}

/**
 * Deterministic transform: inject managed marker after frontmatter (or at top).
 * Idempotent if marker already present. Always ends with a trailing newline.
 * @param {string} sourceContent
 */
export function injectManagedMarker(sourceContent) {
  let text = normalizeNewlines(sourceContent);
  if (!text.endsWith("\n")) {
    text += "\n";
  }

  if (isManagedContent(text)) {
    return text;
  }

  if (text.startsWith("---\n")) {
    const closeIdx = text.indexOf("\n---\n", 4);
    if (closeIdx !== -1) {
      const afterFrontmatter = closeIdx + "\n---\n".length;
      const head = text.slice(0, afterFrontmatter);
      const body = text.slice(afterFrontmatter).replace(/^\n+/, "");
      return `${head}\n${MANAGED_MARKER_LINE}\n\n${body}`;
    }
  }

  return `${MANAGED_MARKER_LINE}\n\n${text}`;
}

/**
 * @param {string} sourceFileName e.g. security-general.mdc
 */
export function toManagedFileName(sourceFileName) {
  if (sourceFileName.startsWith(MANAGED_FILE_PREFIX)) {
    return sourceFileName;
  }
  return `${MANAGED_FILE_PREFIX}${sourceFileName}`;
}

/**
 * @param {string} managedFileName e.g. forbundo-security-general.mdc
 */
export function fromManagedFileName(managedFileName) {
  if (!managedFileName.startsWith(MANAGED_FILE_PREFIX)) {
    return managedFileName;
  }
  return managedFileName.slice(MANAGED_FILE_PREFIX.length);
}

/**
 * Claude Code reads .claude/rules/*.md. A rule with `paths` is loaded only for
 * matching files; a rule without it always applies. Cursor calls the same thing
 * `globs` and `alwaysApply`.
 * @param {string} cursorContent
 */
export function toClaudeRule(cursorContent) {
  const text = normalizeNewlines(cursorContent).replace("security cursor sync`", "security claude sync`");
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) {
    return text;
  }
  const head = match[1]
    .split("\n")
    .filter((line) => !line.startsWith("alwaysApply:"))
    .map((line) => (line === "globs:" ? "paths:" : line))
    .join("\n");
  return `---\n${head}\n---\n${text.slice(match[0].length)}`;
}

/** Where each tool keeps its rules. */
export const RULE_TOOLS = Object.freeze({
  cursor: {
    label: "Cursor",
    folder: ".cursor",
    extension: ".mdc",
    metadata: METADATA_RELATIVE_PATH,
    conflictId: "CURSOR-001",
    convert: (content) => content,
  },
  claude: {
    label: "Claude",
    folder: ".claude",
    extension: ".md",
    metadata: ".claude/forbundo-security.json",
    conflictId: "CLAUDE-001",
    convert: toClaudeRule,
  },
});
