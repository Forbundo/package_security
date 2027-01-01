/**
 * CI enforcement policy — owned by this CLI version, not by consumer YAML.
 *
 * v1: every CODE-* finding is warn_only, including newly introduced ones.
 * Later versions may set per-rule `new: "block"` here without changing
 * GitHub workflow files. No consumer config / suppressions file in v1.
 */
export const CI_POLICY = Object.freeze({
  version: 1,
  codeFindings: "warn_only",
  blockNewCodeFindings: false,
});

/**
 * @param {object} finding
 */
export function isCodeFinding(finding) {
  return typeof finding?.id === "string" && finding.id.startsWith("CODE-");
}
