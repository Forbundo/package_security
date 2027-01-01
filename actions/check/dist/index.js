"use strict";

const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { join } = require("node:path");

const CLI_REL = join("cli", "forbundo-security.cjs");

function readBaseSha(env) {
  const raw = env["INPUT_BASE-SHA"] ?? env.INPUT_BASE_SHA ?? "";
  if (typeof raw !== "string") {
    return "";
  }
  return raw.trim();
}

function cliEnv(env, standardRoot) {
  const next = { ...env, FORBUNDO_SECURITY_STANDARD_ROOT: standardRoot };
  delete next.NODE_OPTIONS;
  delete next.NODE_PATH;
  return next;
}

function fail(message) {
  process.stderr.write(`Forbundo Security Action: ${message}\n`);
  process.exit(1);
}

function main() {
  const workspace = process.env.GITHUB_WORKSPACE;
  if (typeof workspace !== "string" || workspace.trim() === "") {
    fail("GITHUB_WORKSPACE is not set");
  }

  const cliPath = join(__dirname, CLI_REL);
  const standardRoot = join(__dirname, "..", "standard");

  if (!existsSync(cliPath)) {
    fail(`bundled CLI missing: ${cliPath}`);
  }
  if (!existsSync(join(standardRoot, "VERSION"))) {
    fail(`bundled standard missing: ${standardRoot}`);
  }

  const args = [cliPath, "ci"];
  const baseSha = readBaseSha(process.env);
  if (baseSha) {
    args.push("--base", baseSha);
  }

  const result = spawnSync(process.execPath, args, {
    cwd: workspace,
    env: cliEnv(process.env, standardRoot),
    stdio: "inherit",
    shell: false,
  });

  if (result.error) {
    fail(`failed to start CLI: ${result.error.message}`);
  }
  if (result.signal) {
    fail(`CLI terminated by signal ${result.signal}`);
  }
  process.exit(result.status ?? 1);
}

main();
