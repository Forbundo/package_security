import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { displayPath } from "../src/scan/discoverFiles.js";
import {
  parseNameStatusPaths,
  discoverChangedSourceFiles,
} from "../src/scan/gitChangedFiles.js";
import { runSourceScan } from "../src/scan/sourceScanner.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRootDir = join(__dirname, "..");
const bin = join(packageRootDir, "bin", "forbundo-security.js");

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    encoding: "utf8",
    cwd: options.cwd ?? packageRootDir,
    env: { ...process.env, ...(options.env ?? {}) },
  });
}

/** Local fixture git identity — avoid depending on developer global config. */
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

/**
 * Temp git repo with one committed baseline file.
 * @returns {{ root: string, cleanup: () => void, write: (rel: string, body: string) => string }}
 */
function createFixtureRepo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-changed-")));
  git(root, ["init"]);
  git(root, ["config", "user.name", "Forbundo Security Fixture"]);
  git(root, ["config", "user.email", "fixture@example.com"]);
  // Avoid noisy default branch warnings across git versions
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

function relFiles(repoRoot, absoluteFiles) {
  return absoluteFiles.map((f) => displayPath(repoRoot, f)).sort();
}

describe("parseNameStatusPaths", () => {
  it("keeps rename destination and drops deletes", () => {
    const parsed = parseNameStatusPaths(
      [
        "M\tsrc/a.js",
        "A\tsrc/b.ts",
        "D\tsrc/gone.js",
        "R100\tsrc/old.js\tsrc/new.js",
        "C050\tsrc/copy-src.js\tsrc/copy-dst.js",
      ].join("\n")
    );
    assert.deepEqual(parsed, [
      "src/a.js",
      "src/b.ts",
      "src/new.js",
      "src/copy-dst.js",
    ]);
  });
});

describe("scan --changed", () => {
  it("A. unstaged modified JS file → scanned", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/base.js", "export const base = 2;\n");
      const { repoRoot, files } = discoverChangedSourceFiles({ cwd: fx.root });
      assert.equal(repoRoot, fx.root);
      assert.deepEqual(relFiles(repoRoot, files), ["src/base.js"]);
    } finally {
      fx.cleanup();
    }
  });

  it("B. staged modified JS file → scanned", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/base.js", "export const base = 3;\n");
      git(fx.root, ["add", "src/base.js"]);
      const { files } = discoverChangedSourceFiles({ cwd: fx.root });
      assert.deepEqual(relFiles(fx.root, files), ["src/base.js"]);
    } finally {
      fx.cleanup();
    }
  });

  it("C. same file staged + unstaged → scanned once", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/base.js", "export const base = 4;\n");
      git(fx.root, ["add", "src/base.js"]);
      fx.write("src/base.js", "export const base = 5;\n");
      const { files } = discoverChangedSourceFiles({ cwd: fx.root });
      assert.deepEqual(relFiles(fx.root, files), ["src/base.js"]);
    } finally {
      fx.cleanup();
    }
  });

  it("D. untracked TS/JS file → scanned", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/new.ts", "export const n = 1;\n");
      fx.write("src/new2.js", "export const n = 2;\n");
      const { files } = discoverChangedSourceFiles({ cwd: fx.root });
      assert.deepEqual(relFiles(fx.root, files), ["src/new.ts", "src/new2.js"]);
    } finally {
      fx.cleanup();
    }
  });

  it("E. deleted source file → skipped", () => {
    const fx = createFixtureRepo();
    try {
      unlinkSync(join(fx.root, "src", "base.js"));
      const { files } = discoverChangedSourceFiles({ cwd: fx.root });
      assert.deepEqual(files, []);
    } finally {
      fx.cleanup();
    }
  });

  it("F. renamed source file → new path scanned", () => {
    const fx = createFixtureRepo();
    try {
      git(fx.root, ["mv", "src/base.js", "src/renamed.js"]);
      const { files } = discoverChangedSourceFiles({ cwd: fx.root });
      assert.deepEqual(relFiles(fx.root, files), ["src/renamed.js"]);
    } finally {
      fx.cleanup();
    }
  });

  it("F2. unstaged rename (fs rename) → new path scanned", () => {
    const fx = createFixtureRepo();
    try {
      renameSync(join(fx.root, "src", "base.js"), join(fx.root, "src", "moved.js"));
      const { files } = discoverChangedSourceFiles({ cwd: fx.root });
      // Working tree: delete old + untracked/new file — only existing new path
      assert.deepEqual(relFiles(fx.root, files), ["src/moved.js"]);
    } finally {
      fx.cleanup();
    }
  });

  it("G. changed markdown/json only → 0 source files", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("README.md", "# changed\n");
      fx.write("data.json", '{"a":1}\n');
      const { files } = discoverChangedSourceFiles({ cwd: fx.root });
      assert.deepEqual(files, []);

      const proc = runCli(["scan", "--changed"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Mode: changed/);
      assert.match(proc.stdout, /Files scanned: 0/);
      assert.match(proc.stdout, /PASS No changed source files to scan/);
    } finally {
      fx.cleanup();
    }
  });

  it("H. ignored file → ikke scanned", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("node_modules/pkg/evil.js", "eval(userInput);\n");
      fx.write(".next/static/evil.js", "eval(userInput);\n");
      fx.write("dist/bundle.js", "eval(userInput);\n");
      const { files } = discoverChangedSourceFiles({ cwd: fx.root });
      assert.deepEqual(files, []);
    } finally {
      fx.cleanup();
    }
  });

  it("I. command from subdirectory → correct repo root / paths", () => {
    const fx = createFixtureRepo();
    try {
      mkdirSync(join(fx.root, "src", "nested"), { recursive: true });
      fx.write("src/extra.js", "export const x = 1;\n");
      const sub = join(fx.root, "src", "nested");
      const { repoRoot, files } = discoverChangedSourceFiles({ cwd: sub });
      assert.equal(repoRoot, fx.root);
      assert.deepEqual(relFiles(repoRoot, files), ["src/extra.js"]);

      const proc = runCli(["scan", "--changed", "--json"], { cwd: sub });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      const payload = JSON.parse(proc.stdout);
      assert.equal(payload.mode, "changed");
      assert.equal(payload.filesScanned, 1);
    } finally {
      fx.cleanup();
    }
  });

  it("J. non-git directory → exit 1 with clear error", () => {
    const root = mkdtempSync(join(tmpdir(), "forbundo-nongit-"));
    try {
      writeFileSync(join(root, "x.js"), "export const x = 1;\n");
      const proc = runCli(["scan", "--changed"], { cwd: root });
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /Not a git repository/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("K. --changed + --scan-path → usage error", () => {
    const fx = createFixtureRepo();
    try {
      const proc = runCli(
        ["scan", "--changed", "--scan-path", fx.root],
        { cwd: fx.root }
      );
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /Cannot combine --changed and --scan-path/);
    } finally {
      fx.cleanup();
    }
  });

  it("L. JSON mode/output includes mode + empty change set", () => {
    const fx = createFixtureRepo();
    try {
      const empty = runCli(["scan", "--changed", "--json"], { cwd: fx.root });
      assert.equal(empty.status, 0, empty.stderr || empty.stdout);
      const emptyPayload = JSON.parse(empty.stdout);
      assert.equal(emptyPayload.result, "pass");
      assert.equal(emptyPayload.mode, "changed");
      assert.equal(emptyPayload.filesScanned, 0);
      assert.deepEqual(emptyPayload.findings, []);
      assert.equal(emptyPayload.summary.errors, 0);

      fx.write("src/bad.js", "eval(userInput);\n");
      const dirty = runCli(["scan", "--changed", "--json"], { cwd: fx.root });
      assert.equal(dirty.status, 0, dirty.stderr || dirty.stdout);
      const dirtyPayload = JSON.parse(dirty.stdout);
      assert.equal(dirtyPayload.mode, "changed");
      assert.equal(dirtyPayload.filesScanned, 1);
      assert.equal(dirtyPayload.result, "review");
      assert.ok(dirtyPayload.findings.some((f) => f.id === "CODE-EXEC-001"));
      assert.ok(
        dirtyPayload.findings.every((f) => f.path === "src/bad.js"),
        "findings only from changed files"
      );
    } finally {
      fx.cleanup();
    }
  });

  it("full scan JSON includes mode: full", () => {
    const fx = createFixtureRepo();
    try {
      const proc = runCli(["scan", "--json"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      const payload = JSON.parse(proc.stdout);
      assert.equal(payload.mode, "full");
      assert.ok(payload.filesScanned >= 1);
    } finally {
      fx.cleanup();
    }
  });

  it("changed findings only from changed files (not clean HEAD files)", () => {
    const fx = createFixtureRepo();
    try {
      // Commit a dirty pattern so HEAD has a finding that should NOT appear in --changed
      fx.write("src/committed-evil.js", "eval(userInput);\n");
      git(fx.root, ["add", "src/committed-evil.js"]);
      git(fx.root, ["commit", "-m", "evil committed"]);

      fx.write("src/only-changed.js", "console.log(\"token\", token);\n");
      const result = runSourceScan({ cwd: fx.root, mode: "changed" });
      assert.equal(result.mode, "changed");
      assert.equal(result.filesScanned, 1);
      assert.ok(result.findings.every((f) => f.path === "src/only-changed.js"));
      assert.ok(result.findings.some((f) => f.id === "CODE-LOG-001"));
      assert.ok(!result.findings.some((f) => f.path.includes("committed-evil")));
    } finally {
      fx.cleanup();
    }
  });
});
