"use strict";

const { dirname, join, resolve } = require("node:path");

const actionRoot = resolve(__dirname, "..");
const repoRoot = resolve(actionRoot, "../..");

module.exports = {
  actionRoot,
  repoRoot,
  cliPackageRoot: join(repoRoot, "packages", "security-cli"),
  cliPackageJson: join(repoRoot, "packages", "security-cli", "package.json"),
  cliStandardDir: join(repoRoot, "packages", "security-cli", "standard"),
  actionPackageJson: join(actionRoot, "package.json"),
  actionYml: join(actionRoot, "action.yml"),
  runtimeJson: join(actionRoot, "runtime.json"),
  standardDir: join(actionRoot, "standard"),
  distDir: join(actionRoot, "dist"),
  distIndex: join(actionRoot, "dist", "index.js"),
  distCli: join(actionRoot, "dist", "cli", "forbundo-security.cjs"),
  distPackageJson: join(actionRoot, "dist", "package.json"),
  launchSrc: join(actionRoot, "src", "launch.js"),
  cliEntry: join(actionRoot, "src", "cli-entry.mjs"),
  noticesFile: join(actionRoot, "THIRD_PARTY_NOTICES.md"),
  versionFile: join(repoRoot, "VERSION"),
  schemaFile: join(repoRoot, "manifest", "schema.json"),
  prepareStandard: join(
    repoRoot,
    "packages",
    "security-cli",
    "scripts",
    "prepare-standard.js"
  ),
  checkStandard: join(
    repoRoot,
    "packages",
    "security-cli",
    "scripts",
    "check-standard.js"
  ),
};
