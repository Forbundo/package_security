"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { describe, it } = require("node:test");
const {
  EVAL_ONCE,
  SAFE_JS,
  VALID_DRAFT,
  cliBin,
  createRepo,
  runAction,
  runBundledJson,
  runCliJson,
} = require("./helpers.cjs");

function comparable(payload) {
  return {
    toolVersion: payload.toolVersion,
    result: payload.result,
    mode: payload.mode,
    policy: payload.policy,
    manifest: {
      status: payload.manifest.status,
      errors: payload.manifest.errors,
      warnings: payload.manifest.warnings,
      findingIds: payload.manifest.findings.map((f) => f.id).sort(),
    },
    scan: {
      headFiles: payload.scan.head.filesScanned,
      headIds: payload.scan.head.findings.map((f) => f.id).sort(),
      headFingerprints: payload.scan.head.findings
        .map((f) => f.fingerprint)
        .sort(),
      baseFiles: payload.scan.base ? payload.scan.base.filesScanned : null,
      comparison: payload.scan.comparison
        ? {
            new: payload.scan.comparison.counts.new,
            existing: payload.scan.comparison.counts.existing,
            removed: payload.scan.comparison.counts.removed,
            newIds: payload.scan.comparison.new.map((f) => f.id).sort(),
            existingIds: payload.scan.comparison.existing.map((f) => f.id).sort(),
            removedIds: payload.scan.comparison.removed.map((f) => f.id).sort(),
            newFingerprints: payload.scan.comparison.new
              .map((f) => f.fingerprint)
              .sort(),
          }
        : null,
    },
  };
}

describe("CLI result parity", () => {
  it("inventory matches source CLI", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("inv");
      const cli = runCliJson(fx.root);
      const bundled = runBundledJson(fx.root);
      assert.equal(cli.proc.status, 0, cli.proc.stderr);
      assert.equal(bundled.proc.status, cli.proc.status);
      assert.deepEqual(comparable(bundled.payload), comparable(cli.payload));
      assert.equal(bundled.payload.toolVersion, "0.1.1");
      assert.equal(cli.payload.toolVersion, "0.1.1");
    } finally {
      fx.cleanup();
    }
  });

  it("comparison matches source CLI for new/existing/removed", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      const base = fx.commit("base");
      fx.write("src/app.js", SAFE_JS);
      fx.commit("fixed");
      const cli = runCliJson(fx.root, ["--base", base]);
      const bundled = runBundledJson(fx.root, ["--base", base]);
      assert.equal(cli.proc.status, 0, cli.proc.stderr);
      assert.equal(bundled.proc.status, cli.proc.status);
      assert.deepEqual(comparable(bundled.payload), comparable(cli.payload));
      assert.equal(bundled.payload.scan.comparison.counts.removed, 1);
      assert.equal(bundled.payload.scan.comparison.counts.new, 0);
      assert.equal(bundled.payload.result, "pass");
    } finally {
      fx.cleanup();
    }
  });

  it("launcher Step Summary matches source CLI", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      fx.commit("sum");
      const cliSummary = join(fx.root, "cli-summary.md");
      const { spawnSync } = require("node:child_process");
      const cliProc = spawnSync(process.execPath, [cliBin, "ci"], {
        cwd: fx.root,
        encoding: "utf8",
        env: { ...process.env, GITHUB_STEP_SUMMARY: cliSummary },
        shell: false,
      });
      assert.equal(cliProc.status, 0, cliProc.stderr);
      const launched = runAction(fx.root, { summaryName: "action-summary.md" });
      assert.equal(launched.proc.status, cliProc.status);
      const cliText = readFileSync(cliSummary, "utf8");
      assert.equal(launched.summary, cliText);
      assert.doesNotMatch(launched.summary, /matchText/);
      assert.match(launched.summary, /CODE-EXEC-001/);
    } finally {
      fx.cleanup();
    }
  });

  it("blocked manifest has matching exit code", () => {
    const fx = createRepo();
    try {
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("missing");
      const cli = runCliJson(fx.root);
      const bundled = runBundledJson(fx.root);
      const launched = runAction(fx.root);
      assert.equal(cli.proc.status, 1);
      assert.equal(bundled.proc.status, 1);
      assert.equal(launched.proc.status, 1);
      assert.equal(bundled.payload.result, cli.payload.result);
      assert.equal(bundled.payload.result, "blocked");
    } finally {
      fx.cleanup();
    }
  });
});
