import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { loadManifest } from "../src/manifest/load.js";
import { validateManifestSchema } from "../src/manifest/schemaValidate.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRootDir = join(__dirname, "..");
const fixtures = join(__dirname, "fixtures");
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

const VALID_DRAFT = readFileSync(join(fixtures, "draft-minimal.yaml"), "utf8");
const INVALID_SCHEMA = readFileSync(
  join(fixtures, "invalid-schema.yaml"),
  "utf8"
);
const SEMANTIC_ERROR = readFileSync(
  join(fixtures, "wrong-baseline.yaml"),
  "utf8"
);
const SEMANTIC_WARN = readFileSync(
  join(fixtures, "complete-partial-controls.yaml"),
  "utf8"
);
const EVAL_SRC = readFileSync(join(fixtures, "scan/app/eval-user.js"), "utf8");
const XSS_SRC = readFileSync(
  join(fixtures, "scan/app/dangerous-html.jsx"),
  "utf8"
);

function createFixtureRepo(options = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-precommit-")));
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
  if (options.withManifest) {
    writeFileSync(join(root, "security.manifest.yaml"), VALID_DRAFT);
  }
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

describe("forbundo-security precommit", () => {
  it("A. nothing staged → PASS, exit 0", () => {
    const fx = createFixtureRepo();
    try {
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Manifest: skipped/);
      assert.match(proc.stdout, /Files scanned: 0/);
      assert.match(proc.stdout, /PASS No staged security-relevant files/);
      assert.match(proc.stdout, /Result: PASS/);
    } finally {
      fx.cleanup();
    }
  });

  it("B. non-source markdown staged → PASS", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("notes.md", "# hello\n");
      git(fx.root, ["add", "notes.md"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Manifest: skipped/);
      assert.match(proc.stdout, /Files scanned: 0/);
      assert.match(proc.stdout, /Result: PASS/);
    } finally {
      fx.cleanup();
    }
  });

  it("C. source with no findings staged → PASS", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/clean.js", "export const ok = true;\n");
      git(fx.root, ["add", "src/clean.js"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Files scanned: 1/);
      assert.match(proc.stdout, /Result: PASS/);
    } finally {
      fx.cleanup();
    }
  });

  it("D. source with CODE-ERR-001 staged → WARNED, exit 0", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/route.js", EVIL_500);
      git(fx.root, ["add", "src/route.js"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /CODE-ERR-001/);
      assert.match(proc.stdout, /Result: WARNED/);
      assert.match(
        proc.stdout,
        /Pattern findings do not block commits in this CLI version/
      );
    } finally {
      fx.cleanup();
    }
  });

  it("E. multiple scanner findings → WARNED, exit 0", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/route.js", EVIL_500);
      fx.write("src/eval.js", EVAL_SRC);
      fx.write("src/xss.jsx", XSS_SRC);
      git(fx.root, ["add", "src/route.js", "src/eval.js", "src/xss.jsx"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /CODE-ERR-001/);
      assert.match(proc.stdout, /CODE-EXEC-001/);
      assert.match(proc.stdout, /CODE-XSS-001/);
      assert.match(proc.stdout, /Result: WARNED/);
    } finally {
      fx.cleanup();
    }
  });

  it("F. valid staged manifest → validated, PASS", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      git(fx.root, ["add", "security.manifest.yaml"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Manifest: validated/);
      assert.match(proc.stdout, /Result: PASS/);
    } finally {
      fx.cleanup();
    }
  });

  it("G. invalid schema staged manifest → BLOCKED, exit 1", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("security.manifest.yaml", INVALID_SCHEMA);
      git(fx.root, ["add", "security.manifest.yaml"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Manifest: validated/);
      assert.match(proc.stdout, /Result: BLOCKED/);
      assert.match(proc.stdout, /Fix the blocking errors before committing/);
    } finally {
      fx.cleanup();
    }
  });

  it("H. semantic error staged manifest → BLOCKED, exit 1", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("security.manifest.yaml", SEMANTIC_ERROR);
      git(fx.root, ["add", "security.manifest.yaml"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /MANIFEST-001/);
      assert.match(proc.stdout, /Result: BLOCKED/);
    } finally {
      fx.cleanup();
    }
  });

  it("I. semantic warning only → WARNED, exit 0", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("security.manifest.yaml", SEMANTIC_WARN);
      git(fx.root, ["add", "security.manifest.yaml"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /MANIFEST-008/);
      assert.match(proc.stdout, /Result: WARNED/);
    } finally {
      fx.cleanup();
    }
  });

  it("J. staged-invalid / working-valid partial manifest → BLOCKED", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("security.manifest.yaml", INVALID_SCHEMA);
      git(fx.root, ["add", "security.manifest.yaml"]);
      fx.write("security.manifest.yaml", VALID_DRAFT);

      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Result: BLOCKED/);
      assert.match(proc.stdout, /Partial staging detected for security\.manifest\.yaml/);
    } finally {
      fx.cleanup();
    }
  });

  it("K. staged-valid / working-invalid partial manifest → not blocked", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      git(fx.root, ["add", "security.manifest.yaml"]);
      fx.write("security.manifest.yaml", INVALID_SCHEMA);

      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Manifest: validated/);
      assert.match(proc.stdout, /Result: PASS/);
      assert.match(proc.stdout, /Partial staging detected for security\.manifest\.yaml/);
      assert.match(proc.stdout, /Validated staged content only/);
    } finally {
      fx.cleanup();
    }
  });

  it("L. partial staged source → staged blob scanned + note", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/route.js", EVIL_500);
      git(fx.root, ["add", "src/route.js"]);
      fx.write("src/route.js", SAFE_500);

      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /CODE-ERR-001/);
      assert.match(proc.stdout, /Partial staging detected for src\/route\.js/);
      assert.match(proc.stdout, /Scanned staged content only/);
      assert.match(proc.stdout, /Result: WARNED/);
    } finally {
      fx.cleanup();
    }
  });

  it("M. not git repo → BLOCKED / exit 1", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-precommit-nongit-")));
    try {
      writeFileSync(join(root, "x.js"), "export const x = 1;\n");
      const proc = runCli(["precommit"], { cwd: root });
      assert.equal(proc.status, 1);
      assert.match(proc.stdout, /Not a git repository/);

      const json = runCli(["precommit", "--json"], { cwd: root });
      assert.equal(json.status, 1);
      const payload = JSON.parse(json.stdout);
      assert.equal(payload.result, "blocked");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("N. JSON PASS", () => {
    const fx = createFixtureRepo();
    try {
      const proc = runCli(["precommit", "--json"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      const payload = JSON.parse(proc.stdout);
      assert.equal(payload.toolVersion, "0.1.0");
      assert.equal(payload.result, "pass");
      assert.equal(payload.scope, "staged");
      assert.equal(payload.manifest.status, "skipped");
      assert.equal(payload.manifest.errors, 0);
      assert.equal(payload.scan.filesScanned, 0);
      assert.ok(!("notes" in payload));
    } finally {
      fx.cleanup();
    }
  });

  it("O. JSON WARNED", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("src/route.js", EVIL_500);
      git(fx.root, ["add", "src/route.js"]);
      const proc = runCli(["precommit", "--json"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      const payload = JSON.parse(proc.stdout);
      assert.equal(payload.result, "warned");
      assert.ok(payload.scan.findings.some((f) => f.id === "CODE-ERR-001"));
      assert.equal(payload.scan.summary.errors + payload.scan.summary.warnings + payload.scan.summary.info > 0, true);
    } finally {
      fx.cleanup();
    }
  });

  it("P. JSON BLOCKED", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("security.manifest.yaml", SEMANTIC_ERROR);
      git(fx.root, ["add", "security.manifest.yaml"]);
      const proc = runCli(["precommit", "--json"], { cwd: fx.root });
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      const payload = JSON.parse(proc.stdout);
      assert.equal(payload.result, "blocked");
      assert.equal(payload.manifest.status, "validated");
      assert.ok(payload.manifest.errors >= 1);
      assert.ok(
        payload.manifest.findings.some((f) => f.id === "MANIFEST-001")
      );
    } finally {
      fx.cleanup();
    }
  });

  it("Q. staged deletion of security.manifest.yaml → BLOCKED", () => {
    const fx = createFixtureRepo({ withManifest: true });
    try {
      git(fx.root, ["rm", "security.manifest.yaml"]);
      const proc = runCli(["precommit"], { cwd: fx.root });
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /MANIFEST-DELETE/);
      assert.match(proc.stdout, /Result: BLOCKED/);

      const json = runCli(["precommit", "--json"], { cwd: fx.root });
      assert.equal(json.status, 1);
      const payload = JSON.parse(json.stdout);
      assert.equal(payload.result, "blocked");
      assert.equal(payload.manifest.status, "validated");
      assert.ok(
        payload.manifest.findings.some((f) => f.id === "MANIFEST-DELETE")
      );
    } finally {
      fx.cleanup();
    }
  });

  it("loadManifest content option ignores working-tree file body", () => {
    const fx = createFixtureRepo();
    try {
      fx.write("security.manifest.yaml", INVALID_SCHEMA);
      const { data } = loadManifest({
        cwd: fx.root,
        content: VALID_DRAFT,
      });
      assert.equal(data.application.key, "fixture-valid-draft");
      const schema = validateManifestSchema(data);
      assert.equal(schema.valid, true);
    } finally {
      fx.cleanup();
    }
  });
});
