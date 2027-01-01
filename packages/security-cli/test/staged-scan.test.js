import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { discoverStagedSourceUnits } from "../src/scan/gitChangedFiles.js";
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

const EVIL_500 = `export async function GET() {
  try {
    await doWork();
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
`;

const SAFE_500 = `export async function GET() {
  try {
    await doWork();
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: "safe" }, { status: 500 });
  }
}
`;

function createFixtureRepo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-staged-")));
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

describe("scan --staged", () => {
  it("A. staged JS modification → staged content scanned", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/base.js", "export const base = 2;\n");
      git(fx.root, ["add", "src/base.js"]);
      const { units } = discoverStagedSourceUnits({ cwd: fx.root });
      assert.deepEqual(
        units.map((u) => u.relativePath),
        ["src/base.js"]
      );
      assert.match(units[0].source, /base = 2/);
    } finally {
      fx.cleanup();
    }
  });

  it("B. unstaged-only JS modification → NOT scanned", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/base.js", "export const base = 9;\n");
      // do not git add
      const { units } = discoverStagedSourceUnits({ cwd: fx.root });
      assert.deepEqual(units, []);
      const result = runSourceScan({ cwd: fx.root, mode: "staged" });
      assert.equal(result.filesScanned, 0);
    } finally {
      fx.cleanup();
    }
  });

  it("C. untracked unstaged JS → NOT scanned", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/loose.js", "eval(userInput);\n");
      const { units } = discoverStagedSourceUnits({ cwd: fx.root });
      assert.deepEqual(units, []);
    } finally {
      fx.cleanup();
    }
  });

  it("D. new staged JS → scanned", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/brand-new.js", "export const n = 1;\n");
      git(fx.root, ["add", "src/brand-new.js"]);
      const { units } = discoverStagedSourceUnits({ cwd: fx.root });
      assert.deepEqual(
        units.map((u) => u.relativePath),
        ["src/brand-new.js"]
      );
    } finally {
      fx.cleanup();
    }
  });

  it("E. deleted staged file → skipped", () => {
    const fx = createFixtureRepo();
    try {
      git(fx.root, ["rm", "src/base.js"]);
      const { units } = discoverStagedSourceUnits({ cwd: fx.root });
      assert.deepEqual(units, []);
    } finally {
      fx.cleanup();
    }
  });

  it("F. renamed staged source file → destination staged blob scanned", () => {
    const fx = createFixtureRepo();
    try {
      git(fx.root, ["mv", "src/base.js", "src/renamed.js"]);
      const { units } = discoverStagedSourceUnits({ cwd: fx.root });
      assert.deepEqual(
        units.map((u) => u.relativePath),
        ["src/renamed.js"]
      );
      assert.match(units[0].source, /base = 1/);
    } finally {
      fx.cleanup();
    }
  });

  it("G. partial stage: staged has CODE-ERR-001, working tree fixed → finding remains", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/route.js", EVIL_500);
      git(fx.root, ["add", "src/route.js"]);
      fx.write("src/route.js", SAFE_500);

      const staged = runSourceScan({ cwd: fx.root, mode: "staged" });
      assert.equal(staged.filesScanned, 1);
      assert.ok(
        staged.findings.some((f) => f.id === "CODE-ERR-001"),
        JSON.stringify(staged.findings, null, 2)
      );
      assert.equal(staged.notes.length, 1);
      assert.equal(staged.notes[0].type, "partial_staging");
    } finally {
      fx.cleanup();
    }
  });

  it("H. partial stage: staged safe, working tree evil → no finding", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/route.js", SAFE_500);
      git(fx.root, ["add", "src/route.js"]);
      fx.write("src/route.js", EVIL_500);

      const staged = runSourceScan({ cwd: fx.root, mode: "staged" });
      assert.equal(staged.filesScanned, 1);
      assert.equal(
        staged.findings.filter((f) => f.id === "CODE-ERR-001").length,
        0,
        JSON.stringify(staged.findings, null, 2)
      );

      const changed = runSourceScan({ cwd: fx.root, mode: "changed" });
      assert.ok(
        changed.findings.some((f) => f.id === "CODE-ERR-001"),
        "working-tree --changed should see the evil copy"
      );
    } finally {
      fx.cleanup();
    }
  });

  it("I. partial staging diagnostic vises", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/route.js", EVIL_500);
      git(fx.root, ["add", "src/route.js"]);
      fx.write("src/route.js", SAFE_500);

      const proc = runCli(["scan", "--staged"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Notes:/);
      assert.match(
        proc.stdout,
        /Partial staging detected for src\/route\.js/
      );
      assert.match(proc.stdout, /Scanned staged content only/);
      assert.match(proc.stdout, /CODE-ERR-001/);
    } finally {
      fx.cleanup();
    }
  });

  it("J. path with spaces → works safely", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/my file.js", "export const spaced = 1;\n");
      git(fx.root, ["add", "src/my file.js"]);
      const { units } = discoverStagedSourceUnits({ cwd: fx.root });
      assert.deepEqual(
        units.map((u) => u.relativePath),
        ["src/my file.js"]
      );
      assert.match(units[0].source, /spaced = 1/);

      const proc = runCli(["scan", "--staged", "--json"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      const payload = JSON.parse(proc.stdout);
      assert.equal(payload.filesScanned, 1);
    } finally {
      fx.cleanup();
    }
  });

  it("K. non-source staged files only → 0 files", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("notes.md", "# hi\n");
      fx.write("data.json", '{"a":1}\n');
      git(fx.root, ["add", "notes.md", "data.json"]);
      const result = runSourceScan({ cwd: fx.root, mode: "staged" });
      assert.equal(result.filesScanned, 0);
      assert.equal(result.result, "pass");

      const proc = runCli(["scan", "--staged"], { cwd: fx.root });
      assert.equal(proc.status, 0);
      assert.match(proc.stdout, /Mode: staged/);
      assert.match(proc.stdout, /Files scanned: 0/);
      assert.match(proc.stdout, /PASS No staged source files to scan/);
    } finally {
      fx.cleanup();
    }
  });

  it("L. not git repo → exit 1", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-nongit-")));
    try {
      writeFileSync(join(root, "x.js"), "export const x = 1;\n");
      const proc = runCli(["scan", "--staged"], { cwd: root });
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /Not a git repository/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("M. --staged + --changed → usage error", () => {
    const fx = createFixtureRepo();
    try {
      const proc = runCli(["scan", "--staged", "--changed"], {
        cwd: fx.root,
      });
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /Cannot combine/);
    } finally {
      fx.cleanup();
    }
  });

  it("N. --staged + --scan-path → usage error", () => {
    const fx = createFixtureRepo();
    try {
      const proc = runCli(
        ["scan", "--staged", "--scan-path", fx.root],
        { cwd: fx.root }
      );
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /Cannot combine/);
    } finally {
      fx.cleanup();
    }
  });

  it("O. JSON output mode=staged", () => {
    const fx = createFixtureRepo();
    try {
      const empty = runCli(["scan", "--staged", "--json"], { cwd: fx.root });
      assert.equal(empty.status, 0, empty.stderr || empty.stdout);
      const emptyPayload = JSON.parse(empty.stdout);
      assert.equal(emptyPayload.mode, "staged");
      assert.equal(emptyPayload.filesScanned, 0);
      assert.equal(emptyPayload.result, "pass");
      assert.ok(!("notes" in emptyPayload));

      fx.write("src/route.js", EVIL_500);
      git(fx.root, ["add", "src/route.js"]);
      fx.write("src/route.js", SAFE_500);

      const dirty = runCli(["scan", "--staged", "--json"], { cwd: fx.root });
      assert.equal(dirty.status, 0, dirty.stderr || dirty.stdout);
      const dirtyPayload = JSON.parse(dirty.stdout);
      assert.equal(dirtyPayload.mode, "staged");
      assert.equal(dirtyPayload.filesScanned, 1);
      assert.equal(dirtyPayload.result, "review");
      assert.ok(Array.isArray(dirtyPayload.notes));
      assert.equal(dirtyPayload.notes[0].type, "partial_staging");
      assert.ok(
        dirtyPayload.findings.some((f) => f.id === "CODE-ERR-001")
      );
      // notes must not inflate finding summary info count
      assert.equal(dirtyPayload.summary.info, 0);
    } finally {
      fx.cleanup();
    }
  });

  it("dogfood: staged evil + working safe → staged finds, changed may not", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/route.js", EVIL_500);
      git(fx.root, ["add", "src/route.js"]);
      fx.write("src/route.js", SAFE_500);

      const stagedProc = runCli(["scan", "--staged", "--json"], {
        cwd: fx.root,
      });
      const staged = JSON.parse(stagedProc.stdout);
      assert.ok(staged.findings.some((f) => f.id === "CODE-ERR-001"));

      const changedProc = runCli(["scan", "--changed", "--json"], {
        cwd: fx.root,
      });
      const changed = JSON.parse(changedProc.stdout);
      assert.equal(
        changed.findings.filter((f) => f.id === "CODE-ERR-001").length,
        0,
        "working-tree --changed should not report CODE-ERR-001 when WT is safe"
      );
    } finally {
      fx.cleanup();
    }
  });
});
