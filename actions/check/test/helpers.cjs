"use strict";

const { spawnSync } = require("node:child_process");
const {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { dirname, join } = require("node:path");

const actionRoot = join(__dirname, "..");
const repoRoot = join(actionRoot, "../..");
const cliBin = join(repoRoot, "packages", "security-cli", "bin", "forbundo-security.js");
const actionMain = join(actionRoot, "dist", "index.js");
const bundledCli = join(actionRoot, "dist", "cli", "forbundo-security.cjs");
const standardRoot = join(actionRoot, "standard");
const fixtures = join(repoRoot, "packages", "security-cli", "test", "fixtures");

const FIXTURE_GIT_ENV = {
  GIT_AUTHOR_NAME: "Forbundo Security Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.com",
  GIT_COMMITTER_NAME: "Forbundo Security Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.com",
};

const VALID_DRAFT = readFileSync(join(fixtures, "draft-minimal.yaml"), "utf8");

const SAFE_JS = `export function ok() {
  return 1;
}
`;

const EVAL_ONCE = `export function runUserCode(userInput) {
  return eval(userInput);
}
`;

function git(cwd, args) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    shell: false,
    env: { ...process.env, ...FIXTURE_GIT_ENV },
  });
  if (result.status !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`
    );
  }
  return result.stdout;
}

function createRepo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-action-")));
  git(root, ["init"]);
  git(root, ["config", "user.name", "Forbundo Security Fixture"]);
  git(root, ["config", "user.email", "fixture@example.com"]);
  try {
    git(root, ["checkout", "-b", "main"]);
  } catch {
    // already on main
  }

  return {
    root,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
    write(rel, body) {
      const abs = join(root, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, body);
      return abs;
    },
    commit(message) {
      git(root, ["add", "-A"]);
      git(root, ["commit", "-m", message, "--allow-empty"]);
      return git(root, ["rev-parse", "HEAD"]).trim();
    },
  };
}

function spawnNode(file, args, options) {
  return spawnSync(process.execPath, [file, ...args], {
    encoding: "utf8",
    cwd: options.cwd,
    env: options.env,
    shell: false,
  });
}

function runCliJson(cwd, args = [], extraEnv = {}) {
  const proc = spawnNode(cliBin, ["ci", "--json", ...args], {
    cwd,
    env: { ...process.env, ...extraEnv },
  });
  let payload = null;
  try {
    payload = JSON.parse(proc.stdout);
  } catch {
    payload = null;
  }
  return { proc, payload };
}

function runBundledJson(cwd, args = [], extraEnv = {}) {
  const proc = spawnNode(bundledCli, ["ci", "--json", ...args], {
    cwd,
    env: {
      ...process.env,
      FORBUNDO_SECURITY_STANDARD_ROOT: standardRoot,
      ...extraEnv,
    },
  });
  let payload = null;
  try {
    payload = JSON.parse(proc.stdout);
  } catch {
    payload = null;
  }
  return { proc, payload };
}

function runAction(cwd, options = {}) {
  const summaryFile = join(cwd, options.summaryName ?? ".step-summary.md");
  const env = {
    ...process.env,
    GITHUB_WORKSPACE: cwd,
    GITHUB_STEP_SUMMARY: summaryFile,
    "INPUT_BASE-SHA": options.baseSha ?? "",
    ...options.env,
  };
  const proc = spawnNode(actionMain, [], { cwd, env });
  let summary = "";
  try {
    summary = readFileSync(summaryFile, "utf8");
  } catch {
    summary = "";
  }
  return { proc, summary, summaryFile };
}

module.exports = {
  VALID_DRAFT,
  SAFE_JS,
  EVAL_ONCE,
  actionMain,
  actionRoot,
  bundledCli,
  cliBin,
  createRepo,
  runAction,
  runBundledJson,
  runCliJson,
  standardRoot,
};
