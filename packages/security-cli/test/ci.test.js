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

const SAFE_JS = `export function ok() {
  return 1;
}
`;

const EVAL_ONCE = `export function runUserCode(userInput) {
  return eval(userInput);
}
`;

const EVAL_TWICE = `export function runUserCode(userInput) {
  eval(userInput);
  eval(userInput);
}
`;

const EVAL_THRICE = `export function runUserCode(userInput) {
  eval(userInput);
  eval(userInput);
  eval(userInput);
}
`;

const EVAL_SPACED = `export function runUserCode(userInput) {
  return eval( userInput );
}
`;

const EVAL_SHIFTED = `\n\n\nexport function runUserCode(userInput) {
  return eval(userInput);
}
`;

const ERR_500 = `export async function GET() {
  try {
    await doWork();
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
`;

function createRepo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "forbundo-ci-")));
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
    sha() {
      return git(root, ["rev-parse", "HEAD"]).trim();
    },
  };
}

function ciJson(fx, args = [], env = {}) {
  const proc = runCli(["ci", "--json", ...args], { cwd: fx.root, env });
  let payload = null;
  try {
    payload = JSON.parse(proc.stdout);
  } catch {
    payload = null;
  }
  return { proc, payload };
}

describe("forbundo-security ci — git tree scanning", () => {
  it("A. HEAD safe source is scanned from the commit", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("safe");
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.result, "pass");
      assert.equal(payload.mode, "inventory");
      assert.equal(payload.scan.head.filesScanned, 1);
      assert.equal(payload.scan.head.findings.length, 0);
      assert.equal(payload.scan.comparison, null);
    } finally {
      fx.cleanup();
    }
  });

  it("B. dirty working tree finding is ignored when HEAD is safe", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("safe");
      fx.write("src/ok.js", EVAL_ONCE);
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.result, "pass");
      assert.equal(payload.scan.head.findings.length, 0);
    } finally {
      fx.cleanup();
    }
  });

  it("C. HEAD finding is reported even if dirty working tree is fixed", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      fx.commit("evil");
      fx.write("src/app.js", SAFE_JS);
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.result, "warned");
      assert.equal(payload.scan.head.findings.length, 1);
      assert.equal(payload.scan.head.findings[0].id, "CODE-EXEC-001");
    } finally {
      fx.cleanup();
    }
  });

  it("D. explicit --head scans that commit, not current HEAD", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", SAFE_JS);
      const older = fx.commit("safe");
      fx.write("src/app.js", EVAL_ONCE);
      fx.commit("evil");
      const { proc, payload } = ciJson(fx, ["--head", older]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.git.head, older);
      assert.equal(payload.scan.head.findings.length, 0);
      assert.equal(payload.result, "pass");
    } finally {
      fx.cleanup();
    }
  });

  it("E. invalid head ref → BLOCKED / exit 1", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("init");
      const { proc, payload } = ciJson(fx, ["--head", "not-a-real-ref"]);
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.equal(payload.result, "blocked");
      assert.match(payload.error, /Unable to resolve Git commit ref/);
    } finally {
      fx.cleanup();
    }
  });

  it("F. invalid base ref → BLOCKED / exit 1", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("init");
      const { proc, payload } = ciJson(fx, ["--base", "not-a-real-ref"]);
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.equal(payload.result, "blocked");
      assert.match(payload.error, /Unable to resolve Git commit ref/);
    } finally {
      fx.cleanup();
    }
  });

  it("G. command from a repo subdirectory works", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/nested/ok.js", SAFE_JS);
      fx.commit("nested");
      const proc = runCli(["ci", "--json"], {
        cwd: join(fx.root, "src", "nested"),
      });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      const payload = JSON.parse(proc.stdout);
      assert.equal(payload.result, "pass");
      assert.equal(payload.scan.head.filesScanned, 1);
    } finally {
      fx.cleanup();
    }
  });

  it("H. path with spaces is scanned", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/my file.js", EVAL_ONCE);
      fx.commit("spaces");
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.scan.head.findings.length, 1);
      assert.equal(payload.scan.head.findings[0].path, "src/my file.js");
    } finally {
      fx.cleanup();
    }
  });
});

describe("forbundo-security ci — comparison", () => {
  it("I. base clean, head adds CODE-ERR-001 → new = 1", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/route.js", SAFE_JS);
      const base = fx.commit("base");
      fx.write("src/route.js", ERR_500);
      fx.commit("head");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.mode, "comparison");
      assert.equal(payload.scan.comparison.counts.new, 1);
      assert.equal(payload.scan.comparison.counts.existing, 0);
      assert.equal(payload.scan.comparison.new[0].id, "CODE-ERR-001");
      assert.equal(payload.result, "warned");
    } finally {
      fx.cleanup();
    }
  });

  it("J. unchanged finding → existing = 1, new = 0", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      const base = fx.commit("base");
      fx.write("README.md", "# still evil\n");
      fx.commit("head");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.scan.comparison.counts.new, 0);
      assert.equal(payload.scan.comparison.counts.existing, 1);
      assert.equal(payload.scan.comparison.counts.removed, 0);
      assert.equal(payload.result, "warned");
    } finally {
      fx.cleanup();
    }
  });

  it("K. finding removed → removed = 1", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      const base = fx.commit("base");
      fx.write("src/app.js", SAFE_JS);
      fx.commit("fixed");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.scan.comparison.counts.new, 0);
      assert.equal(payload.scan.comparison.counts.existing, 0);
      assert.equal(payload.scan.comparison.counts.removed, 1);
      assert.equal(payload.result, "pass");
    } finally {
      fx.cleanup();
    }
  });

  it("L. duplicate multiset 2 → 3 → existing 2, new 1", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_TWICE);
      const base = fx.commit("two");
      fx.write("src/app.js", EVAL_THRICE);
      fx.commit("three");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.scan.base.findings.length, 2);
      assert.equal(payload.scan.head.findings.length, 3);
      assert.equal(payload.scan.comparison.counts.existing, 2);
      assert.equal(payload.scan.comparison.counts.new, 1);
      assert.equal(payload.scan.comparison.counts.removed, 0);
    } finally {
      fx.cleanup();
    }
  });

  it("M. duplicate multiset 2 → 1 → existing 1, removed 1", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_TWICE);
      const base = fx.commit("two");
      fx.write("src/app.js", EVAL_ONCE);
      fx.commit("one");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.scan.comparison.counts.existing, 1);
      assert.equal(payload.scan.comparison.counts.new, 0);
      assert.equal(payload.scan.comparison.counts.removed, 1);
    } finally {
      fx.cleanup();
    }
  });

  it("N. line number change with same path + match → existing, not new", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      const base = fx.commit("base");
      fx.write("src/app.js", EVAL_SHIFTED);
      fx.commit("shifted");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.notEqual(
        payload.scan.head.findings[0].line,
        payload.scan.base.findings[0].line
      );
      assert.equal(
        payload.scan.head.findings[0].fingerprint,
        payload.scan.base.findings[0].fingerprint
      );
      assert.equal(payload.scan.comparison.counts.existing, 1);
      assert.equal(payload.scan.comparison.counts.new, 0);
    } finally {
      fx.cleanup();
    }
  });

  it("O. whitespace-only match normalization → same fingerprint", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      const base = fx.commit("base");
      fx.write("src/app.js", EVAL_SPACED);
      fx.commit("spaces");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(
        payload.scan.head.findings[0].fingerprint,
        payload.scan.base.findings[0].fingerprint
      );
      assert.equal(payload.scan.comparison.counts.existing, 1);
      assert.equal(payload.scan.comparison.counts.new, 0);
    } finally {
      fx.cleanup();
    }
  });

  it("P. rename → removed old path + new destination (v1 limitation)", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/old.js", EVAL_ONCE);
      const base = fx.commit("old");
      git(fx.root, ["mv", "src/old.js", "src/new.js"]);
      fx.commit("renamed");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.scan.comparison.counts.new, 1);
      assert.equal(payload.scan.comparison.counts.removed, 1);
      assert.equal(payload.scan.comparison.new[0].path, "src/new.js");
      assert.equal(payload.scan.comparison.removed[0].path, "src/old.js");
    } finally {
      fx.cleanup();
    }
  });
});

describe("forbundo-security ci — manifest", () => {
  it("Q. valid HEAD manifest + no findings → pass", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("ok");
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.manifest.status, "validated");
      assert.equal(payload.manifest.errors, 0);
      assert.equal(payload.result, "pass");
    } finally {
      fx.cleanup();
    }
  });

  it("R. missing HEAD manifest → BLOCKED", () => {
    const fx = createRepo();
    try {
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("no-manifest");
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.equal(payload.result, "blocked");
      assert.equal(payload.manifest.status, "blocked");
      assert.ok(
        payload.manifest.findings.some((f) => f.id === "MANIFEST-MISSING")
      );
    } finally {
      fx.cleanup();
    }
  });

  it("S. invalid schema → BLOCKED", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", INVALID_SCHEMA);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("schema");
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.equal(payload.result, "blocked");
      assert.ok(payload.manifest.findings.some((f) => f.id === "SCHEMA"));
    } finally {
      fx.cleanup();
    }
  });

  it("T. semantic error → BLOCKED", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", SEMANTIC_ERROR);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("semantic");
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 1, proc.stderr || proc.stdout);
      assert.equal(payload.result, "blocked");
      assert.ok(
        payload.manifest.findings.some(
          (f) => f.id === "MANIFEST-001" && f.severity === "error"
        )
      );
    } finally {
      fx.cleanup();
    }
  });

  it("U. semantic warning only → WARNED / exit 0", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", SEMANTIC_WARN);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("warn");
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.result, "warned");
      assert.equal(payload.manifest.status, "validated");
      assert.ok(payload.manifest.warnings > 0);
      assert.equal(payload.manifest.errors, 0);
    } finally {
      fx.cleanup();
    }
  });

  it("V. dirty working-tree manifest is ignored; HEAD blob is used", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("valid");
      fx.write("security.manifest.yaml", INVALID_SCHEMA);
      const { proc, payload } = ciJson(fx);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.result, "pass");
      assert.equal(payload.manifest.status, "validated");
    } finally {
      fx.cleanup();
    }
  });

  it("W. invalid BASE manifest does not block a valid HEAD", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", INVALID_SCHEMA);
      fx.write("src/ok.js", SAFE_JS);
      const base = fx.commit("invalid-base");
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.commit("valid-head");
      const { proc, payload } = ciJson(fx, ["--base", base]);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.result, "pass");
      assert.equal(payload.manifest.status, "validated");
      assert.equal(payload.mode, "comparison");
    } finally {
      fx.cleanup();
    }
  });
});

describe("forbundo-security ci — presentation", () => {
  it("writes GitHub Step Summary when GITHUB_STEP_SUMMARY is set", () => {
    const fx = createRepo();
    const summaryDir = mkdtempSync(join(tmpdir(), "forbundo-ci-summary-"));
    const summaryFile = join(summaryDir, "summary.md");
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("ok");
      const { proc, payload } = ciJson(fx, [], {
        GITHUB_STEP_SUMMARY: summaryFile,
      });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.result, "pass");
      const body = readFileSync(summaryFile, "utf8");
      assert.match(body, /# Forbundo Security/);
      assert.match(body, /\*\*Result:\*\* PASS/);
    } finally {
      fx.cleanup();
      rmSync(summaryDir, { recursive: true, force: true });
    }
  });

  it("does not block when Step Summary cannot be written", () => {
    const fx = createRepo();
    const summaryDir = mkdtempSync(join(tmpdir(), "forbundo-ci-summary-dir-"));
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/ok.js", SAFE_JS);
      fx.commit("ok");
      const { proc, payload } = ciJson(fx, [], {
        GITHUB_STEP_SUMMARY: summaryDir,
      });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.equal(payload.result, "pass");
      assert.match(proc.stderr, /Could not write GitHub Step Summary/);
    } finally {
      fx.cleanup();
      rmSync(summaryDir, { recursive: true, force: true });
    }
  });

  it("human output uses PASS/WARNED/BLOCKED and does not claim compliance", () => {
    const fx = createRepo();
    try {
      fx.write("security.manifest.yaml", VALID_DRAFT);
      fx.write("src/app.js", EVAL_ONCE);
      fx.commit("warn");
      const proc = runCli(["ci"], { cwd: fx.root });
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /Forbundo Security CI/);
      assert.match(proc.stdout, /Mode: inventory/);
      assert.match(proc.stdout, /Result: WARNED/);
      assert.match(proc.stdout, /not that the application is secure or compliant/);
      assert.doesNotMatch(proc.stdout, /Security score/);
    } finally {
      fx.cleanup();
    }
  });
});
