import { loadBaseline } from "../baseline/load.js";
import { CI_POLICY } from "../ci/policy.js";
import { appendGitHubStepSummary } from "../ci/stepSummary.js";
import { createFinding } from "../findings.js";
import { evaluateManifestData } from "../manifest/evaluate.js";
import { parseManifestData } from "../manifest/load.js";
import {
  packageVersion,
  printHuman,
  printJson,
} from "../output.js";
import { classifyFindings } from "../scan/compareFindings.js";
import {
  resolveGitRepoRoot,
  SECURITY_MANIFEST_REL,
} from "../scan/gitChangedFiles.js";
import {
  readCommitBlobText,
  resolveCommitSha,
  shortSha,
} from "../scan/gitTree.js";
import { scanCommitTree } from "../scan/sourceScanner.js";

function formatScanFinding(finding) {
  const loc =
    finding.line != null ? `${finding.path}:${finding.line}` : finding.path;
  const tag =
    finding.severity === "error"
      ? "ERROR"
      : finding.severity === "warning"
        ? "WARN"
        : "INFO";
  const lines = [`${tag} ${finding.id} ${loc}`, `     ${finding.message}`];
  if (finding.fingerprint) {
    lines.push(`     Fingerprint: ${finding.fingerprint}`);
  }
  if (finding.controlId != null) {
    lines.push(`     Control: ${finding.controlId}`);
  } else if (finding.controlId === null) {
    lines.push(`     Control: (none — no matching baseline control)`);
  }
  return lines;
}

function formatManifestFinding(finding) {
  const path = finding.path ? ` ${finding.path}` : "";
  const tag =
    finding.severity === "error"
      ? "FAIL"
      : finding.severity === "warning"
        ? "WARN"
        : "INFO";
  return [`${tag} ${finding.id}${path}`, `     ${finding.message}`];
}

function manifestStatusLabel(manifest) {
  if (manifest.status === "blocked") return "BLOCKED";
  if (manifest.warnings > 0) return "WARNED";
  return "PASS";
}

function resolveCiResult(manifest, headFindings) {
  if (manifest.status === "blocked" || manifest.errors > 0) return "blocked";
  if (manifest.warnings > 0) return "warned";
  if (headFindings.length > 0) return "warned";
  return "pass";
}

function evaluateHeadManifest(raw) {
  if (raw == null) {
    const finding = createFinding({
      id: "MANIFEST-MISSING",
      severity: "error",
      category: "ci",
      message:
        "security.manifest.yaml is missing on HEAD. Repos that run forbundo-security ci are treated as adopted and must keep a manifest in the commit tree.",
      path: SECURITY_MANIFEST_REL,
    });
    return {
      status: "blocked",
      errors: 1,
      warnings: 0,
      findings: [finding],
    };
  }

  let data;
  try {
    data = parseManifestData(raw, SECURITY_MANIFEST_REL);
  } catch (err) {
    const finding = createFinding({
      id: "MANIFEST-PARSE",
      severity: "error",
      category: "ci",
      message: err instanceof Error ? err.message : String(err),
      path: SECURITY_MANIFEST_REL,
    });
    return {
      status: "blocked",
      errors: 1,
      warnings: 0,
      findings: [finding],
    };
  }

  const baseline = loadBaseline();
  const evaluated = evaluateManifestData(data, baseline);
  const semanticErrors = evaluated.semanticFindings.filter(
    (f) => f.severity === "error"
  );
  const semanticWarnings = evaluated.semanticFindings.filter(
    (f) => f.severity === "warning"
  );

  const findings = [];
  for (const err of evaluated.schema.errors) {
    findings.push(
      createFinding({
        id: "SCHEMA",
        severity: "error",
        category: "schema",
        message: err.message,
        path: err.path,
      })
    );
  }
  findings.push(...evaluated.semanticFindings);

  const errors = evaluated.schema.errors.length + semanticErrors.length;
  const warnings = semanticWarnings.length;
  return {
    status: errors > 0 ? "blocked" : "validated",
    errors,
    warnings,
    findings,
  };
}

function buildStepSummary(payload) {
  const lines = [
    "# Forbundo Security",
    "",
    `**Result:** ${payload.result.toUpperCase()}`,
    `**Mode:** ${payload.mode === "comparison" ? "PR comparison" : "inventory"}`,
    "",
    `- HEAD: \`${shortSha(payload.git.head)}\``,
  ];
  if (payload.git.base) {
    lines.push(`- BASE: \`${shortSha(payload.git.base)}\``);
  }
  lines.push("");
  lines.push(`**Manifest:** ${manifestStatusLabel(payload.manifest)}`);
  lines.push(
    `${payload.manifest.errors} errors, ${payload.manifest.warnings} warnings`
  );
  lines.push("");
  lines.push("**Source scan**");
  lines.push(`- HEAD files: ${payload.scan.head.filesScanned}`);
  if (payload.scan.base) {
    lines.push(`- BASE files: ${payload.scan.base.filesScanned}`);
  }
  if (payload.scan.comparison) {
    const c = payload.scan.comparison.counts;
    lines.push(`- New findings: ${c.new}`);
    lines.push(`- Existing findings: ${c.existing} (not blocking)`);
    lines.push(`- Removed findings: ${c.removed}`);
    lines.push("");
    if (c.new > 0) {
      lines.push("## New review signals");
      lines.push("");
      for (const finding of payload.scan.comparison.new) {
        const loc =
          finding.line != null
            ? `${finding.path}:${finding.line}`
            : finding.path;
        lines.push(`- \`${finding.id}\` \`${loc}\``);
        lines.push(`  ${finding.message}`);
      }
    }
  } else {
    lines.push(`- HEAD findings: ${payload.scan.head.findings.length}`);
    if (payload.scan.head.findings.length > 0) {
      lines.push("");
      lines.push("## HEAD review signals");
      lines.push("");
      for (const finding of payload.scan.head.findings) {
        const loc =
          finding.line != null
            ? `${finding.path}:${finding.line}`
            : finding.path;
        lines.push(`- \`${finding.id}\` \`${loc}\``);
      }
    }
  }
  lines.push("");
  lines.push(
    "Pattern findings do not block CI in this CLI version. Result is not a security or compliance certification."
  );
  return `${lines.join("\n")}\n`;
}

function emitToolBlocked(json, env, { error, mode, git }) {
  const payload = {
    toolVersion: packageVersion(),
    result: "blocked",
    mode,
    git: git ?? { head: null, base: null },
    error,
    policy: {
      codeFindings: CI_POLICY.codeFindings,
      blockNewCodeFindings: CI_POLICY.blockNewCodeFindings,
    },
  };
  const summaryWrite = appendGitHubStepSummary(
    ["# Forbundo Security", "", "**Result:** BLOCKED", "", error, ""].join("\n") +
      "\n",
    { env }
  );
  if (summaryWrite.error) {
    process.stderr.write(
      `WARN  Could not write GitHub Step Summary: ${summaryWrite.error}\n`
    );
  }
  if (json) {
    printJson(payload);
  } else {
    printHuman([
      "Forbundo Security CI",
      "",
      `BLOCKED: ${error}`,
      "",
      "Result: BLOCKED",
    ]);
  }
  return 1;
}

/**
 * @param {{
 *   base?: string,
 *   head?: string,
 *   json?: boolean,
 *   cwd?: string,
 *   env?: NodeJS.ProcessEnv,
 * }} [options]
 */
export function runCi({
  base,
  head,
  json = false,
  cwd = process.cwd(),
  env = process.env,
} = {}) {
  const modeHint = base != null ? "comparison" : "inventory";
  let repoRoot;
  try {
    repoRoot = resolveGitRepoRoot(cwd);
  } catch (err) {
    return emitToolBlocked(json, env, {
      error: err instanceof Error ? err.message : String(err),
      mode: modeHint,
    });
  }

  let headSha;
  try {
    headSha = resolveCommitSha(repoRoot, head ?? "HEAD");
  } catch (err) {
    return emitToolBlocked(json, env, {
      error: err instanceof Error ? err.message : String(err),
      mode: modeHint,
      git: { head: null, base: null },
    });
  }

  let baseSha = null;
  try {
    if (base != null) {
      baseSha = resolveCommitSha(repoRoot, base);
    }
  } catch (err) {
    return emitToolBlocked(json, env, {
      error: err instanceof Error ? err.message : String(err),
      mode: "comparison",
      git: { head: headSha, base: null },
    });
  }

  const mode = baseSha ? "comparison" : "inventory";

  try {
    return runCiOnResolvedRefs({
      repoRoot,
      headSha,
      baseSha,
      mode,
      json,
      env,
    });
  } catch (err) {
    return emitToolBlocked(json, env, {
      error: err instanceof Error ? err.message : String(err),
      mode,
      git: { head: headSha, base: baseSha },
    });
  }
}

function runCiOnResolvedRefs({
  repoRoot,
  headSha,
  baseSha,
  mode,
  json,
  env,
}) {

  const manifestRaw = readCommitBlobText(
    repoRoot,
    headSha,
    SECURITY_MANIFEST_REL
  );
  const manifest = evaluateHeadManifest(manifestRaw);

  const headScan = scanCommitTree({ cwd: repoRoot, commitSha: headSha });
  const baseScan = baseSha
    ? scanCommitTree({ cwd: repoRoot, commitSha: baseSha })
    : null;
  const comparison = baseScan
    ? classifyFindings(baseScan.findings, headScan.findings)
    : null;

  const result = resolveCiResult(manifest, headScan.findings);

  const payload = {
    toolVersion: packageVersion(),
    result,
    mode,
    policy: {
      codeFindings: CI_POLICY.codeFindings,
      blockNewCodeFindings: CI_POLICY.blockNewCodeFindings,
    },
    git: {
      head: headSha,
      base: baseSha,
    },
    manifest: {
      status: manifest.status,
      errors: manifest.errors,
      warnings: manifest.warnings,
      findings: manifest.findings,
    },
    scan: {
      head: {
        filesScanned: headScan.filesScanned,
        summary: headScan.summary,
        findings: headScan.findings,
      },
      base: baseScan
        ? {
            filesScanned: baseScan.filesScanned,
            summary: baseScan.summary,
            findings: baseScan.findings,
          }
        : null,
      comparison,
    },
  };

  const summaryWrite = appendGitHubStepSummary(buildStepSummary(payload), {
    env,
  });
  if (summaryWrite.error) {
    process.stderr.write(
      `WARN  Could not write GitHub Step Summary: ${summaryWrite.error}\n`
    );
  }

  const exitCode = result === "blocked" ? 1 : 0;

  if (json) {
    printJson(payload);
    return exitCode;
  }

  const lines = [
    "Forbundo Security CI",
    "",
    `Mode: ${mode === "comparison" ? "PR comparison" : "inventory"}`,
    `HEAD: ${shortSha(headSha)}`,
  ];
  if (baseSha) {
    lines.push(`BASE: ${shortSha(baseSha)}`);
  }
  lines.push("");
  lines.push("Manifest:");
  lines.push(manifestStatusLabel(manifest));
  lines.push(`${manifest.errors} errors, ${manifest.warnings} warnings`);
  lines.push("");

  if (manifest.findings.length > 0) {
    for (const finding of manifest.findings) {
      lines.push(...formatManifestFinding(finding));
      lines.push("");
    }
  }

  lines.push("Source scan:");
  lines.push(`HEAD files: ${headScan.filesScanned}`);
  if (baseScan) {
    lines.push(`BASE files: ${baseScan.filesScanned}`);
  }
  lines.push("");

  if (comparison) {
    lines.push(`New findings: ${comparison.counts.new}`);
    lines.push(`Existing findings: ${comparison.counts.existing}`);
    lines.push(`Removed findings: ${comparison.counts.removed}`);
    lines.push("");
    if (comparison.new.length > 0) {
      lines.push("New review signals:");
      lines.push("");
      for (const finding of comparison.new) {
        lines.push(...formatScanFinding(finding));
        lines.push("");
      }
    }
    lines.push(
      `Existing findings: ${comparison.counts.existing} (not blocking)`
    );
    lines.push("");
  } else {
    lines.push(`HEAD findings: ${headScan.findings.length}`);
    lines.push("");
    if (headScan.findings.length > 0) {
      lines.push("HEAD review signals:");
      lines.push("");
      for (const finding of headScan.findings) {
        lines.push(...formatScanFinding(finding));
        lines.push("");
      }
    } else {
      lines.push("PASS  No pattern findings on HEAD");
      lines.push("");
    }
  }

  lines.push(`Result: ${result.toUpperCase()}`);
  lines.push("");
  if (headScan.findings.length > 0) {
    lines.push(
      "Pattern findings do not block CI in this CLI version."
    );
  }
  lines.push(
    "PASS/WARNED means this CLI version found no blocking manifest or tool errors — not that the application is secure or compliant."
  );

  printHuman(lines);
  return exitCode;
}