import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  buildCanonicalPreCommitHook,
  isCanonicalHookContent,
  isManagedHookContent,
} from "../src/hooks/managedHook.js";
import { inspectPreCommitHook } from "../src/hooks/inspect.js";
import { resolveHookPaths } from "../src/hooks/paths.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRootDir = join(__dirname, "..");
const bin = join(packageRootDir, "bin", "forbundo-security.js");
const fixtures = join(__dirname, "fixtures");
const INVALID_SCHEMA = readFileSync(
  join(fixtures, "invalid-schema.yaml"),
  "utf8"
);

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    encoding: "utf8",
    cwd: options.cwd ?? packageRootDir,
    env: { ...process.env, ...(options.env ?? {}) },
  });
}

const FIXTURE_GIT_ENV = {
  GIT_AUTHOR_NAME: "Forbundo Security Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.com",
  GIT_COMMITTER_NAME: "Forbundo Security Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.com",
};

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

function createFixtureRepo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-hooks-")));
  git(root, ["init"]);
  git(root, ["config", "user.name", "Forbundo Security Fixture"]);
  git(root, ["config", "user.email", "fixture@example.com"]);
  try {
    git(root, ["checkout", "-b", "main"]);
  } catch {
    // already on main
  }

  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "base.js"), "export const base = 1;\n");
  writeFileSync(join(root, "README.md"), "# fixture\n");
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial"]);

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
  };
}

/** Install a local .bin that points at this package's CLI (no network). */
function installLocalBinary(repoRoot) {
  const binDir = join(repoRoot, "node_modules", ".bin");
  mkdirSync(binDir, { recursive: true });
  const target = join(binDir, "forbundo-security");
  writeFileSync(
    target,
    `#!/usr/bin/env node
import { spawn } from "node:child_process";
const child = spawn(
  process.execPath,
  ${JSON.stringify([bin])}.concat(process.argv.slice(2)),
  { stdio: "inherit", env: process.env }
);
child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
`,
    { mode: 0o755 }
  );
  chmodSync(target, 0o755);
  return target;
}

function hookPathFor(root) {
  return resolveHookPaths(root).hookPath;
}

describe("forbundo-security hooks", () => {
  it("A. install into clean repo → created + executable + canonical", () => {
    const fx = createFixtureRepo();
    try {
      const proc = runCli(["hooks", "install"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Action: created/);
      const hp = hookPathFor(fx.root);
      assert.ok(existsSync(hp));
      const st = lstatSync(hp);
      assert.equal(st.isSymbolicLink(), false);
      assert.ok((st.mode & 0o111) !== 0);
      assert.ok(isCanonicalHookContent(readFileSync(hp, "utf8")));
    } finally {
      fx.cleanup();
    }
  });

  it("B. install again → unchanged / idempotent", () => {
    const fx = createFixtureRepo();
    try {
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);
      const before = readFileSync(hookPathFor(fx.root), "utf8");
      const proc = runCli(["hooks", "install"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Action: unchanged/);
      assert.equal(readFileSync(hookPathFor(fx.root), "utf8"), before);
    } finally {
      fx.cleanup();
    }
  });

  it("C. managed hook drift → install repairs", () => {
    const fx = createFixtureRepo();
    try {
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);
      const hp = hookPathFor(fx.root);
      writeFileSync(
        hp,
        `#!/bin/sh\n# Managed by @forbundo/security-cli\necho drifted\n`
      );
      chmodSync(hp, 0o755);
      const proc = runCli(["hooks", "install"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Action: updated/);
      assert.ok(isCanonicalHookContent(readFileSync(hp, "utf8")));
    } finally {
      fx.cleanup();
    }
  });

  it("D. unmanaged existing hook → conflict, untouched, exit 1", () => {
    const fx = createFixtureRepo();
    try {
      const hp = hookPathFor(fx.root);
      mkdirSync(dirname(hp), { recursive: true });
      const userHook = "#!/bin/sh\necho user-hook\n";
      writeFileSync(hp, userHook, { mode: 0o755 });
      const proc = runCli(["hooks", "install"], { cwd: fx.root });
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /conflict/i);
      assert.match(proc.stdout, /git rev-parse --show-toplevel/);
      assert.equal(readFileSync(hp, "utf8"), userHook);
    } finally {
      fx.cleanup();
    }
  });

  it("E. status no hook → not_installed", () => {
    const fx = createFixtureRepo();
    try {
      const proc = runCli(["hooks", "status"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Pre-commit: not_installed/);
    } finally {
      fx.cleanup();
    }
  });

  it("F. status healthy → installed", () => {
    const fx = createFixtureRepo();
    try {
      installLocalBinary(fx.root);
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);
      const proc = runCli(["hooks", "status"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Pre-commit: installed/);
      assert.match(proc.stdout, /Binary: found/);
      assert.match(proc.stdout, /Owner: @forbundo\/security-cli/);
    } finally {
      fx.cleanup();
    }
  });

  it("G. status managed drift → modified", () => {
    const fx = createFixtureRepo();
    try {
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);
      writeFileSync(
        hookPathFor(fx.root),
        `#!/bin/sh\n# Managed by @forbundo/security-cli\necho x\n`,
        { mode: 0o755 }
      );
      const proc = runCli(["hooks", "status"], { cwd: fx.root });
      assert.equal(proc.status, 0);
      assert.match(proc.stdout, /Pre-commit: modified/);
    } finally {
      fx.cleanup();
    }
  });

  it("H. status unmanaged → conflict", () => {
    const fx = createFixtureRepo();
    try {
      const hp = hookPathFor(fx.root);
      mkdirSync(dirname(hp), { recursive: true });
      writeFileSync(hp, "#!/bin/sh\necho user\n", { mode: 0o755 });
      const proc = runCli(["hooks", "status"], { cwd: fx.root });
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /Pre-commit: conflict/);
    } finally {
      fx.cleanup();
    }
  });

  it("I. status missing binary", () => {
    const fx = createFixtureRepo();
    try {
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);
      const proc = runCli(["hooks", "status", "--json"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      const payload = JSON.parse(proc.stdout);
      assert.equal(payload.preCommit.status, "installed");
      assert.equal(payload.preCommit.binary.status, "missing");
    } finally {
      fx.cleanup();
    }
  });

  it("J. uninstall managed → removed", () => {
    const fx = createFixtureRepo();
    try {
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);
      const proc = runCli(["hooks", "uninstall"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Action: removed/);
      assert.equal(existsSync(hookPathFor(fx.root)), false);
    } finally {
      fx.cleanup();
    }
  });

  it("K. uninstall modified managed → removed", () => {
    const fx = createFixtureRepo();
    try {
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);
      writeFileSync(
        hookPathFor(fx.root),
        `#!/bin/sh\n# Managed by @forbundo/security-cli\necho drift\n`,
        { mode: 0o755 }
      );
      const proc = runCli(["hooks", "uninstall"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(existsSync(hookPathFor(fx.root)), false);
    } finally {
      fx.cleanup();
    }
  });

  it("L. uninstall unmanaged → refuse / untouched", () => {
    const fx = createFixtureRepo();
    try {
      const hp = hookPathFor(fx.root);
      mkdirSync(dirname(hp), { recursive: true });
      const body = "#!/bin/sh\necho keep-me\n";
      writeFileSync(hp, body, { mode: 0o755 });
      const proc = runCli(["hooks", "uninstall"], { cwd: fx.root });
      assert.equal(proc.status, 1);
      assert.equal(readFileSync(hp, "utf8"), body);
    } finally {
      fx.cleanup();
    }
  });

  it("M. symlink hook → refuse / no target modification", () => {
    const fx = createFixtureRepo();
    try {
      const outside = join(fx.root, "outside-hook.sh");
      writeFileSync(outside, "#!/bin/sh\necho outside\n", { mode: 0o755 });
      const hp = hookPathFor(fx.root);
      mkdirSync(dirname(hp), { recursive: true });
      symlinkSync(outside, hp);

      const install = runCli(["hooks", "install"], { cwd: fx.root });
      assert.equal(install.status, 1);
      assert.ok(lstatSync(hp).isSymbolicLink());
      assert.equal(readFileSync(outside, "utf8"), "#!/bin/sh\necho outside\n");

      const uninstall = runCli(["hooks", "uninstall"], { cwd: fx.root });
      assert.equal(uninstall.status, 1);
      assert.ok(lstatSync(hp).isSymbolicLink());
      assert.equal(readFileSync(outside, "utf8"), "#!/bin/sh\necho outside\n");

      const status = runCli(["hooks", "status", "--json"], { cwd: fx.root });
      assert.equal(status.status, 1);
      const payload = JSON.parse(status.stdout);
      assert.equal(payload.preCommit.status, "conflict");
      assert.equal(payload.preCommit.symlink, true);
    } finally {
      fx.cleanup();
    }
  });

  it("N. command from repo subdirectory → correct Git root/hook path", () => {
    const fx = createFixtureRepo();
    try {
      const sub = join(fx.root, "src");
      const proc = runCli(["hooks", "install"], { cwd: sub });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      const info = inspectPreCommitHook({ cwd: sub });
      assert.equal(info.repoRoot, fx.root);
      assert.ok(existsSync(info.hookPath));
      assert.equal(info.status, "installed");
    } finally {
      fx.cleanup();
    }
  });

  it("O. path with spaces → works", () => {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), "forbundo hooks space "))
    );
    try {
      git(root, ["init"]);
      git(root, ["config", "user.name", "Forbundo Security Fixture"]);
      git(root, ["config", "user.email", "fixture@example.com"]);
      writeFileSync(join(root, "a.js"), "export const a = 1;\n");
      git(root, ["add", "."]);
      git(root, ["commit", "-m", "initial"]);

      const proc = runCli(["hooks", "install"], { cwd: root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.ok(existsSync(hookPathFor(root)));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("P. JSON states", () => {
    const fx = createFixtureRepo();
    try {
      const empty = JSON.parse(
        runCli(["hooks", "status", "--json"], { cwd: fx.root }).stdout
      );
      assert.equal(empty.toolVersion, "0.1.2");
      assert.equal(empty.preCommit.status, "not_installed");
      assert.equal(empty.preCommit.managed, false);

      assert.equal(runCli(["hooks", "install", "--json"], { cwd: fx.root }).status, 0);
      const installed = JSON.parse(
        runCli(["hooks", "status", "--json"], { cwd: fx.root }).stdout
      );
      assert.equal(installed.preCommit.status, "installed");
      assert.equal(installed.preCommit.managed, true);
      assert.equal(installed.preCommit.executable, true);
      assert.equal(installed.preCommit.contentMatches, true);
    } finally {
      fx.cleanup();
    }
  });

  it("Q. executable bit missing → status modified + install repairs", () => {
    const fx = createFixtureRepo();
    try {
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);
      const hp = hookPathFor(fx.root);
      chmodSync(hp, 0o644);
      const status = runCli(["hooks", "status", "--json"], { cwd: fx.root });
      assert.equal(status.status, 0);
      const payload = JSON.parse(status.stdout);
      assert.equal(payload.preCommit.status, "modified");
      assert.equal(payload.preCommit.executable, false);
      assert.equal(payload.preCommit.contentMatches, true);

      const repair = runCli(["hooks", "install"], { cwd: fx.root });
      assert.equal(repair.status, 0);
      assert.match(repair.stdout, /Action: updated/);
      assert.ok((lstatSync(hp).mode & 0o111) !== 0);
      const after = JSON.parse(
        runCli(["hooks", "status", "--json"], { cwd: fx.root }).stdout
      );
      assert.equal(after.preCommit.status, "installed");
    } finally {
      fx.cleanup();
    }
  });

  it("R. Git worktree → hooks path via git plumbing", () => {
    const fx = createFixtureRepo();
    const wt = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-hooks-wt-")));
    try {
      git(fx.root, ["branch", "work"]);
      git(fx.root, ["worktree", "add", wt, "work"]);

      const fromMain = resolveHookPaths(fx.root);
      const fromWt = resolveHookPaths(wt);
      // Worktrees share the common hooks directory.
      assert.equal(fromWt.hooksDir, fromMain.hooksDir);
      assert.equal(fromWt.hookPath, fromMain.hookPath);

      const proc = runCli(["hooks", "install"], { cwd: wt });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.ok(existsSync(fromMain.hookPath));
      assert.ok(isCanonicalHookContent(readFileSync(fromMain.hookPath, "utf8")));
    } finally {
      try {
        git(fx.root, ["worktree", "remove", "--force", wt]);
      } catch {
        rmSync(wt, { recursive: true, force: true });
      }
      fx.cleanup();
    }
  });

  it("runtime: git commit invokes hook — success then BLOCKED", () => {
    const fx = createFixtureRepo();
    try {
      installLocalBinary(fx.root);
      assert.equal(runCli(["hooks", "install"], { cwd: fx.root }).status, 0);

      fx.write("src/safe.js", "export const safe = true;\n");
      git(fx.root, ["add", "src/safe.js"]);
      const ok = spawnSync("git", ["commit", "-m", "safe change"], {
        cwd: fx.root,
        encoding: "utf8",
        env: { ...process.env, ...FIXTURE_GIT_ENV },
      });
      assert.equal(ok.status, 0, ok.stderr || ok.stdout);
      assert.match(ok.stdout + ok.stderr, /Forbundo Security Pre-commit|Result: PASS/);

      fx.write("security.manifest.yaml", INVALID_SCHEMA);
      git(fx.root, ["add", "security.manifest.yaml"]);
      const blocked = spawnSync("git", ["commit", "-m", "bad manifest"], {
        cwd: fx.root,
        encoding: "utf8",
        env: { ...process.env, ...FIXTURE_GIT_ENV },
      });
      assert.notEqual(blocked.status, 0, blocked.stderr || blocked.stdout);
      assert.match(
        blocked.stdout + blocked.stderr,
        /BLOCKED|Result: BLOCKED/
      );
    } finally {
      fx.cleanup();
    }
  });

  it("canonical template has marker and no version pin", () => {
    const text = buildCanonicalPreCommitHook();
    assert.ok(isManagedHookContent(text));
    assert.ok(isCanonicalHookContent(text));
    assert.doesNotMatch(text, /0\.\d+\.\d+/);
    assert.doesNotMatch(text, /npx/);
    assert.match(text, /node_modules\/\.bin\/forbundo-security/);
  });
});
