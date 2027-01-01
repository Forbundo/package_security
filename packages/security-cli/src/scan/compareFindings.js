/**
 * Multiset comparison of scanner findings by fingerprint.
 *
 * BASE 2 × fp, HEAD 3 × fp → existing 2, new 1
 * BASE 2 × fp, HEAD 1 × fp → existing 1, removed 1
 *
 * Existing entries are taken from HEAD (current locations).
 * Removed entries are taken from BASE.
 */

/**
 * @param {object[]} findings
 * @returns {Map<string, object[]>}
 */
function queueByFingerprint(findings) {
  const map = new Map();
  for (const finding of findings) {
    const fp =
      typeof finding.fingerprint === "string" && finding.fingerprint.length > 0
        ? finding.fingerprint
        : `__anon:${finding.id}:${finding.path}:${finding.line}:${map.size}`;
    const list = map.get(fp);
    if (list) list.push(finding);
    else map.set(fp, [finding]);
  }
  return map;
}

function sortFindings(findings) {
  return [...findings].sort((a, b) => {
    const byPath = String(a.path ?? "").localeCompare(String(b.path ?? ""));
    if (byPath !== 0) return byPath;
    const byLine = (a.line ?? 0) - (b.line ?? 0);
    if (byLine !== 0) return byLine;
    const byId = String(a.id ?? "").localeCompare(String(b.id ?? ""));
    if (byId !== 0) return byId;
    return String(a.fingerprint ?? "").localeCompare(String(b.fingerprint ?? ""));
  });
}

/**
 * @param {object[]} baseFindings
 * @param {object[]} headFindings
 * @returns {{
 *   counts: { new: number, existing: number, removed: number },
 *   new: object[],
 *   existing: object[],
 *   removed: object[],
 * }}
 */
export function classifyFindings(baseFindings, headFindings) {
  const baseQ = queueByFingerprint(sortFindings(baseFindings));
  const headQ = queueByFingerprint(sortFindings(headFindings));
  const keys = [...new Set([...baseQ.keys(), ...headQ.keys()])].sort();

  const added = [];
  const existing = [];
  const removed = [];

  for (const fp of keys) {
    const baseList = baseQ.get(fp) ?? [];
    const headList = headQ.get(fp) ?? [];
    const nExist = Math.min(baseList.length, headList.length);
    existing.push(...headList.slice(0, nExist));
    added.push(...headList.slice(nExist));
    removed.push(...baseList.slice(nExist));
  }

  return {
    counts: {
      new: added.length,
      existing: existing.length,
      removed: removed.length,
    },
    new: sortFindings(added),
    existing: sortFindings(existing),
    removed: sortFindings(removed),
  };
}
