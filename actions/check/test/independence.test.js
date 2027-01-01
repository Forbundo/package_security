"use strict";

const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { describe, it } = require("node:test");
const {
  EVAL_ONCE,
  SAFE_JS,
  VALID_DRAFT,
  createRepo,
  runAction,
  runBundledJson,
} = require("./helpers.cjs");

describe("consumer independence", () => {
  it("runs without package.json, package-lock, or node_modules", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("no-node");
      assert.equal(existsSync(join(fx.root, "package.json")), false);
      assert.equal(existsSync(join(fx.root, "package-lock.json")), false);
      assert.equal(existsSync(join(fx.root, "node_modules")), false);

      const { proc, payload } = runBundledJson(fx.root);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.toolVersion, "0.1.1");
      assert.equal(payload.result, "pass");

      const launched = runAction(fx.root);
      assert.equal(launched.proc.status, 0, launched.proc.stderr);
      assert.match(launched.proc.stdout, /Result: PASS/);
    } finally {
      fx.cleanup();
    }
  });

  it("ignores consumer package.json version when reporting toolVersion", () => {
    const fx = createRepo();
    try {
      fx.write(
        "package.json",
        JSON.stringify({ name: "consumer", version: "9.9.9" }, null, 2)
      );
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      fx.commit("consumer-pkg");
      const { proc, payload } = runBundledJson(fx.root);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.toolVersion, "0.1.1");
      assert.equal(payload.result, "warned");
    } finally {
      fx.cleanup();
    }
  });
});
