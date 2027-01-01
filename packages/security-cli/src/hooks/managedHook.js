/**
 * Managed Git pre-commit hook template and ownership helpers.
 * Ownership is the managed marker in file content — not the filename alone.
 */

export const HOOK_MANAGED_BY = "@forbundo/security-cli";

export const HOOK_MARKER_LINES = [
  `# Managed by ${HOOK_MANAGED_BY}`,
  "# Do not edit; run: forbundo-security hooks install | uninstall",
];

/**
 * Normalize to LF and ensure trailing newline for deterministic compare.
 * @param {string} content
 */
export function normalizeHookNewlines(content) {
  let text = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!text.endsWith("\n")) {
    text += "\n";
  }
  return text;
}

/**
 * Canonical managed pre-commit hook (POSIX sh). No CLI version string.
 * Behavior follows the local package binary under node_modules/.bin.
 */
export function buildCanonicalPreCommitHook() {
  return normalizeHookNewlines(`#!/bin/sh
${HOOK_MARKER_LINES.join("\n")}

set -e

ROOT="$(git rev-parse --show-toplevel)"
BIN="$ROOT/node_modules/.bin/forbundo-security"

if [ ! -x "$BIN" ]; then
  echo "forbundo-security pre-commit: local binary not found: $BIN" >&2
  echo "Install @forbundo/security-cli at the Git/workspace root or run: forbundo-security hooks uninstall" >&2
  exit 1
fi

cd "$ROOT"
exec "$BIN" precommit
`);
}

/**
 * @param {string} content
 */
export function isManagedHookContent(content) {
  return normalizeHookNewlines(content).includes(
    `Managed by ${HOOK_MANAGED_BY}`
  );
}

/**
 * @param {string} content
 */
export function isCanonicalHookContent(content) {
  return normalizeHookNewlines(content) === buildCanonicalPreCommitHook();
}

/**
 * Self-contained snippet for manual integration into a user-managed hook.
 */
export function manualIntegrationSnippet() {
  return [
    'ROOT="$(git rev-parse --show-toplevel)"',
    '"$ROOT/node_modules/.bin/forbundo-security" precommit || exit $?',
  ].join("\n");
}
