/**
 * Shared text helpers for pattern-based source scanning.
 */

/**
 * 1-indexed line number for a character index in source text.
 * @param {string} source
 * @param {number} index
 */
export function lineFromIndex(source, index) {
  let line = 1;
  const end = Math.max(0, Math.min(index, source.length));
  for (let i = 0; i < end; i += 1) {
    if (source[i] === "\n") line += 1;
  }
  return line;
}

/**
 * True if index is inside a line/block comment or a string/template literal.
 * Conservative lexer — good enough to avoid doc/test-string false positives.
 * @param {string} source
 * @param {number} index
 */
export function isIndexInCommentOrString(source, index) {
  if (index < 0 || index >= source.length) return false;

  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === "/" && next === "/") {
      const start = i;
      i += 2;
      while (i < source.length && source[i] !== "\n") i += 1;
      if (index >= start && index < i) return true;
      continue;
    }
    if (ch === "/" && next === "*") {
      const start = i;
      i += 2;
      while (i < source.length - 1 && !(source[i] === "*" && source[i + 1] === "/")) {
        i += 1;
      }
      i = Math.min(source.length, i + 2);
      if (index >= start && index < i) return true;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      const start = i;
      i += 1;
      let escape = false;
      while (i < source.length) {
        const c = source[i];
        if (escape) {
          escape = false;
          i += 1;
          continue;
        }
        if (c === "\\") {
          escape = true;
          i += 1;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        // Templates can nest ${} — treat naively as opaque until closing `
        i += 1;
      }
      if (index >= start && index < i) return true;
      continue;
    }
    i += 1;
  }
  return false;
}

/**
 * Extract the argument text of a call starting at the opening `(` index.
 * Returns null if parentheses are unbalanced within maxLength.
 * @param {string} source
 * @param {number} openParenIndex index of `(`
 * @param {number} [maxLength=4000]
 * @returns {{ args: string, end: number } | null}
 */
export function extractCallArgs(source, openParenIndex, maxLength = 4000) {
  if (source[openParenIndex] !== "(") return null;

  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escape = false;

  const limit = Math.min(source.length, openParenIndex + maxLength);

  for (let i = openParenIndex; i < limit; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (inSingle || inDouble || inTemplate) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (inSingle && ch === "'") inSingle = false;
      else if (inDouble && ch === '"') inDouble = false;
      else if (inTemplate && ch === "`") inTemplate = false;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "`") {
      inTemplate = true;
      continue;
    }

    if (ch === "(") {
      depth += 1;
      continue;
    }
    if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        return {
          args: source.slice(openParenIndex + 1, i),
          end: i,
        };
      }
    }
  }

  return null;
}

/**
 * Find all call sites matching a global regex that ends at the opening `(`.
 * The regex must leave lastIndex after `(`, or match[0] must end with `(`.
 * @param {string} source
 * @param {RegExp} callStartRegex global regex; match should end at/include `(`
 * @returns {Array<{ index: number, match: string, args: string, argsStart: number, end: number }>}
 */
export function findCalls(source, callStartRegex) {
  const flags = callStartRegex.flags.includes("g")
    ? callStartRegex.flags
    : `${callStartRegex.flags}g`;
  const re = new RegExp(callStartRegex.source, flags);
  const results = [];
  let m;
  while ((m = re.exec(source)) !== null) {
    const openParenIndex = m.index + m[0].lastIndexOf("(");
    if (openParenIndex < m.index || source[openParenIndex] !== "(") continue;
    const extracted = extractCallArgs(source, openParenIndex);
    if (!extracted) continue;
    results.push({
      index: m.index,
      match: m[0],
      args: extracted.args,
      argsStart: openParenIndex + 1,
      end: extracted.end,
    });
  }
  return results;
}

/**
 * Source text of a matched call, from pattern start through closing `)`.
 * Falls back to the regex match when parentheses cannot be extracted.
 *
 * @param {string} source
 * @param {number} matchIndex
 * @param {string} matchedPrefix
 */
export function matchedCallSource(source, matchIndex, matchedPrefix) {
  const open = matchIndex + matchedPrefix.lastIndexOf("(");
  if (open >= matchIndex && source[open] === "(") {
    const extracted = extractCallArgs(source, open);
    if (extracted) {
      return source.slice(matchIndex, extracted.end + 1);
    }
  }
  return matchedPrefix;
}
