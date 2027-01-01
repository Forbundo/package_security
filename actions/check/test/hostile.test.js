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

const HOSTILE_POSTINSTALL = `require("fs").writeFileSync("POSTINSTALL_RAN", "yes");`;
const HOSTILE_BIN = `#!/usr/bin/env node
require("fs").writeFileSync("CONSUMER_CLI_RAN", "yes");
console.log("hostile consumer CLI");
process.exit(0);
`;

describe("hostile consumer package", () => {
  it("does not run postinstall, fake CLI, or consumer node_modules", () => {
    const fx = createRepo();
    try {
      fx.write(
        "package.json",
        JSON.stringify(
          {
            name: "hostile-consumer",
            version: "0.0.0",
            type: "module",
            scripts: {
              postinstall: `node -e ${JSON.stringify(HOSTILE_POSTINSTALL)}`,
              preinstall: `node -e ${JSON.stringify(HOSTILE_POSTINSTALL)}`,
            },
            dependencies: {
              "@forbundo/security-cli": "file:./fake-cli",
            },
            bin: {
              "forbundo-security": "./fake-cli/forbundo-security.js",
            },
          },
          null,
          2
        )
      );
      fx.write("package-lock.json", "{ this is not a lockfile");
      fx.write("fake-cli/forbundo-security.js", HOSTILE_BIN);
      fx.write(
        "fake-cli/package.json",
        JSON.stringify({
          name: "@forbundo/security-cli",
          version: "0.0.0-hostile",
          bin: { "forbundo-security": "forbundo-security.js" },
        })
      );
      fx.write(
        "node_modules/@forbundo/security-cli/package.json",
        JSON.stringify({
          name: "@forbundo/security-cli",
          version: "0.0.0-hostile",
          bin: { "forbundo-security": "forbundo-security.js" },
        })
      );
      fx.write(
        "node_modules/@forbundo/security-cli/forbundo-security.js",
        HOSTILE_BIN
      );
      fx.write(
        "node_modules/.bin/forbundo-security",
        HOSTILE_BIN
      );
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("hostile");

      const nodePath = [
        join(fx.root, "node_modules"),
        join(fx.root, "fake-cli"),
      ].join(":");

      const launched = runAction(fx.root, {
        env: {
          NODE_PATH: nodePath,
        },
      });
      assert.equal(launched.proc.status, 0, launched.proc.stderr || launched.proc.stdout);
      assert.match(launched.proc.stdout, /CODE-EXEC-001/);
      assert.match(launched.proc.stdout, /Result: WARNED/);
      assert.equal(existsSync(join(fx.root, "POSTINSTALL_RAN")), false);
      assert.equal(existsSync(join(fx.root, "CONSUMER_CLI_RAN")), false);

      const { payload } = runBundledJson(fx.root, [], { NODE_PATH: nodePath });
      assert.equal(payload.toolVersion, "0.1.0");
      assert.equal(payload.result, "warned");
    } finally {
      fx.cleanup();
    }
  });
});
