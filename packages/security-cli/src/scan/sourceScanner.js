import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resultFromScanFindings, summarizeFindings } from "../findings.js";
import { packageVersion } from "../output.js";
import { discoverSourceFiles, displayPath } from "./discoverFiles.js";
import {
  discoverChangedSourceFiles,
  discoverStagedSourceUnits,
  resolveGitRepoRoot,
} from "./gitChangedFiles.js";
import { readEligibleSourceUnitsFromCommit } from "./gitTree.js";
import { scanDangerousHtml } from "./rules/dangerousHtml.js";
import { scanErrorDisclosure } from "./rules/errorDisclosure.js";
import { scanRawExecution } from "./rules/rawExecution.js";
import { scanSensitiveLogging } from "./rules/sensitiveLogging.js";

const RULES = [
  scanErrorDisclosure,
  scanSensitiveLogging,
  scanDangerousHtml,
  scanRawExecution,
];

/**
 * @typedef {{
 *   relativePath: string,
 *   source: string,
 *   filePath?: string,
 * }} ScanUnit
 */

/**
 * @param {string} source
 */
function isLikelyMinifiedSource(source) {
  const firstNl = source.indexOf("\n");
  const firstLineLen = firstNl === -1 ? source.length : firstNl;
  return firstLineLen > 5000 && source.length > 10000;
}

/**
 * Run pattern rules against in-memory source units (filesystem or Git index).
 * @param {ScanUnit[]} units
 * @returns {object[]}
 */
export function scanSourceUnits(units) {
  const findings = [];

  for (const unit of units) {
    const { source, relativePath } = unit;
    if (isLikelyMinifiedSource(source)) continue;

    const ctx = {
      source,
      relativePath,
      filePath: unit.filePath,
    };

    for (const rule of RULES) {
      findings.push(...rule(ctx));
    }
  }

  findings.sort((a, b) => {
    const byPath = (a.path ?? "").localeCompare(b.path ?? "");
    if (byPath !== 0) return byPath;
    const byLine = (a.line ?? 0) - (b.line ?? 0);
    if (byLine !== 0) return byLine;
    return (a.id ?? "").localeCompare(b.id ?? "");
  });

  return findings;
}

/**
 * @param {{
 *   scanPath?: string,
 *   cwd?: string,
 *   mode?: "full" | "changed" | "staged",
 * }} [options]
 * @returns {{
 *   toolVersion: string,
 *   result: "pass" | "review",
 *   mode: "full" | "changed" | "staged",
 *   scanPath: string,
 *   filesScanned: number,
 *   summary: { errors: number, warnings: number, info: number },
 *   findings: object[],
 *   notes: Array<{ type: string, path: string, message: string }>,
 * }}
 */
export function runSourceScan({
  scanPath,
  cwd = process.cwd(),
  mode = "full",
} = {}) {
  let root;
  /** @type {ScanUnit[]} */
  let units = [];
  /** @type {Array<{ type: string, path: string, message: string }>} */
  const notes = [];
  let filesScanned = 0;

  if (mode === "staged") {
    const discovered = discoverStagedSourceUnits({ cwd });
    root = discovered.repoRoot;
    for (const unit of discovered.units) {
      units.push({
        relativePath: unit.relativePath,
        source: unit.source,
      });
      if (unit.partiallyStaged) {
        notes.push({
          type: "partial_staging",
          path: unit.relativePath,
          message:
            "Partial staging detected. Scanned staged content only (not the working tree).",
        });
      }
    }
    filesScanned = units.length;
  } else if (mode === "changed") {
    const discovered = discoverChangedSourceFiles({ cwd });
    root = discovered.repoRoot;
    filesScanned = discovered.files.length;
    for (const filePath of discovered.files) {
      let source;
      try {
        source = readFileSync(filePath, "utf8");
      } catch {
        continue;
      }
      units.push({
        relativePath: displayPath(root, filePath),
        source,
        filePath,
      });
    }
  } else {
    root = resolve(cwd, scanPath ?? ".");
    const files = discoverSourceFiles(root);
    filesScanned = files.length;
    for (const filePath of files) {
      let source;
      try {
        source = readFileSync(filePath, "utf8");
      } catch {
        continue;
      }
      units.push({
        relativePath: displayPath(root, filePath),
        source,
        filePath,
      });
    }
  }

  const findings = scanSourceUnits(units);

  return {
    toolVersion: packageVersion(),
    result: resultFromScanFindings(findings),
    mode,
    scanPath: root,
    filesScanned,
    summary: summarizeFindings(findings),
    findings,
    notes,
  };
}

/**
 * Scan source blobs of a Git commit. Never reads the working tree or index.
 *
 * @param {{ cwd?: string, commitSha: string }} options
 */
export function scanCommitTree({ cwd = process.cwd(), commitSha }) {
  const repoRoot = resolveGitRepoRoot(cwd);
  const units = readEligibleSourceUnitsFromCommit(repoRoot, commitSha);
  const findings = scanSourceUnits(units);
  return {
    toolVersion: packageVersion(),
    result: resultFromScanFindings(findings),
    commitSha,
    repoRoot,
    filesScanned: units.length,
    summary: summarizeFindings(findings),
    findings,
  };
}
