"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { describe, it } = require("node:test");
const {
  SAFE_JS,
  VALID_DRAFT,
  actionRoot,
  bundledCli,
  createRepo,
  runBundledJson,
  standardRoot,
} = require("./helpers.cjs");

const runtime = JSON.parse(
  readFileSync(join(actionRoot, "runtime.json"), "utf8")
);

describe("baseline 0.3.0 action coupling", () => {
  it("runtime.json pins action 0.1.2 → CLI 0.1.2 / baseline 0.3.0 / schema 1", () => {
    assert.equal(runtime.actionVersion, "0.1.2");
    assert.equal(runtime.cliVersion, "0.1.2");
    assert.equal(runtime.baselineVersion, "0.3.0");
    assert.equal(runtime.manifestSchemaVersion, "1");
  });

  it("bundled CLI reports baseline 0.3.0 with 37 controls", () => {
    const proc = spawnSync(
      process.execPath,
      [bundledCli, "baseline", "info", "--json"],
      {
        encoding: "utf8",
        cwd: actionRoot,
        env: {
          ...process.env,
          FORBUNDO_SECURITY_STANDARD_ROOT: standardRoot,
        },
        shell: false,
      }
    );
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    const payload = JSON.parse(proc.stdout);
    assert.equal(payload.toolVersion, "0.1.2");
    assert.equal(payload.baselineVersion, "0.3.0");
    assert.equal(String(payload.schemaVersion), "1");
    assert.equal(payload.controls, 37);
  });

  it("accepts application.baseline_version 0.3.0 without MANIFEST-001", () => {
    const fx = createRepo();
    try {
      assert.match(VALID_DRAFT, /baseline_version:\s*"0\.3\.0"/);
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("baseline-030");

      const { proc, payload } = runBundledJson(fx.root);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.ok(payload);
      assert.equal(payload.toolVersion, "0.1.2");
      assert.equal(payload.result, "pass");
      assert.equal(payload.manifest.status, "validated");
      assert.equal(payload.manifest.errors, 0);
      assert.equal(
        payload.manifest.findings.some((f) => f.id === "MANIFEST-001"),
        false
      );
    } finally {
      fx.cleanup();
    }
  });

  it("rejects stale baseline 0.2.0 with MANIFEST-001", () => {
    const fx = createRepo();
    try {
      fx.write(
        "security.manifest.yaml",
        VALID_DRAFT.replace(
          'baseline_version: "0.3.0"',
          'baseline_version: "0.2.0"'
        )
      );
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("stale-baseline");

      const { proc, payload } = runBundledJson(fx.root);
      assert.equal(proc.status, 1);
      assert.ok(payload);
      assert.equal(payload.result, "blocked");
      assert.ok(
        payload.manifest.findings.some(
          (f) => f.id === "MANIFEST-001" && f.severity === "error"
        )
      );
    } finally {
      fx.cleanup();
    }
  });
});
