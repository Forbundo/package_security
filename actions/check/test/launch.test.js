"use strict";

const assert = require("node:assert/strict");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { describe, it } = require("node:test");
const {
  EVAL_ONCE,
  SAFE_JS,
  VALID_DRAFT,
  createRepo,
  runAction,
} = require("./helpers.cjs");

describe("Forbundo Security Action launcher", () => {
  it("A. inventory: valid HEAD → WARNED/PASS, exit 0", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("safe");
      const { proc, summary } = runAction(fx.root);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Result: PASS/);
      assert.match(proc.stdout, /inventory/i);
      assert.match(summary, /\*\*Result:\*\* PASS/);
    } finally {
      fx.cleanup();
    }
  });

  it("B. comparison: base SHA → new/existing/removed", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      const base = fx.commit("base");
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("head");
      const { proc, summary } = runAction(fx.root, { baseSha: base });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Mode: PR comparison/);
      assert.match(proc.stdout, /Existing findings: 1/);
      assert.match(proc.stdout, /New findings: 0/);
      assert.match(proc.stdout, /Removed findings: 0/);
      assert.match(summary, /PR comparison/);
      assert.match(summary, /Existing findings: 1/);
    } finally {
      fx.cleanup();
    }
  });

  it("C. invalid base → exit 1", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("safe");
      const { proc, summary } = runAction(fx.root, {
        baseSha: "not-a-valid-git-ref",
      });
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /BLOCKED/);
      assert.match(summary, /BLOCKED/);
    } finally {
      fx.cleanup();
    }
  });

  it("D. manifest missing → exit 1", () => {
    const fx = createRepo();
    try {
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("no-manifest");
      const { proc } = runAction(fx.root);
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /MANIFEST-MISSING|BLOCKED/);
    } finally {
      fx.cleanup();
    }
  });

  it("E. CODE-* finding → WARNED / exit 0", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      fx.commit("eval");
      const { proc, summary } = runAction(fx.root);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Result: WARNED/);
      assert.match(proc.stdout, /CODE-EXEC-001/);
      assert.doesNotMatch(proc.stdout, /matchText/);
      assert.match(summary, /WARNED/);
      assert.doesNotMatch(summary, /matchText/);
    } finally {
      fx.cleanup();
    }
  });

  it("empty base-sha is inventory, not --base empty", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("safe");
      const { proc } = runAction(fx.root, { baseSha: "   " });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /inventory/i);
    } finally {
      fx.cleanup();
    }
  });

  it("missing GITHUB_WORKSPACE → exit 1 without running a scan", () => {
    const { spawnSync } = require("node:child_process");
    const { actionMain } = require("./helpers.cjs");
    const cwd = mkdtempSync(join(tmpdir(), "forbundo-action-nows-"));
    const env = { ...process.env };
    delete env.GITHUB_WORKSPACE;
    env["INPUT_BASE-SHA"] = "";
    const proc = spawnSync(process.execPath, [actionMain], {
      cwd,
      env,
      encoding: "utf8",
      shell: false,
    });
    assert.equal(proc.status, 1);
    assert.match(proc.stderr, /GITHUB_WORKSPACE/);
  });
});
