import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { discoverSourceFiles, displayPath } from "../src/scan/discoverFiles.js";
import { runSourceScan } from "../src/scan/sourceScanner.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRootDir = join(__dirname, "..");
const scanFixtures = join(__dirname, "fixtures", "scan");
const bin = join(packageRootDir, "bin", "forbundo-security.js");

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    encoding: "utf8",
    cwd: options.cwd ?? packageRootDir,
    env: { ...process.env, ...(options.env ?? {}) },
  });
}

function writeEvil(filePath) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(
    filePath,
    `export function bad() {
  return Response.json({ error: error.message });
  eval(userInput);
  console.log("token", token);
}
`
  );
}

describe("source file discovery", () => {
  it("H. ignores node_modules", () => {
    const root = mkdtempSync(join(tmpdir(), "forbundo-scan-nm-"));
    try {
      writeEvil(join(root, "app", "ok.js"));
      writeEvil(join(root, "node_modules", "fake", "evil.js"));
      const files = discoverSourceFiles(root);
      const rel = files.map((f) => displayPath(root, f));
      assert.deepEqual(rel, ["app/ok.js"]);
      assert.ok(!rel.some((p) => p.includes("node_modules")));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("I. ignores .next", () => {
    const root = mkdtempSync(join(tmpdir(), "forbundo-scan-next-"));
    try {
      writeEvil(join(root, "app", "ok.js"));
      writeEvil(join(root, ".next", "static", "evil.js"));
      const files = discoverSourceFiles(root);
      const rel = files.map((f) => displayPath(root, f));
      assert.deepEqual(rel, ["app/ok.js"]);
      assert.ok(!rel.some((p) => p.split("/").includes(".next")));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("source scanner rules", () => {
  const result = runSourceScan({ scanPath: scanFixtures });

  it("A. Response.json({ error: error.message }) → CODE-ERR-001", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-ERR-001" &&
        f.path.includes("error-response.js")
    );
    assert.ok(hits.length >= 1, JSON.stringify(result.findings, null, 2));
    assert.equal(hits[0].severity, "warning");
    assert.equal(hits[0].controlId, "ERR-001");
    assert.equal(typeof hits[0].line, "number");
  });

  it("A-variants. NextResponse / res.status().json → CODE-ERR-001", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-ERR-001" &&
        f.path.includes("error-response-variants.js")
    );
    assert.ok(hits.length >= 2, JSON.stringify(hits, null, 2));
  });

  it("ERR-A. generic catch + 500 + error.message → warning", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-ERR-001" && f.path.includes("err-catchall-500.js")
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].severity, "warning");
  });

  it("ERR-B. instanceof ValidationError + 400 → no finding", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-ERR-001" && f.path.includes("err-validation-400.js")
    );
    assert.equal(hits.length, 0, JSON.stringify(hits, null, 2));
  });

  it("ERR-C. instanceof DomainError + 422 → no finding", () => {
    // Explicit domain classification → suppress (not even info)
    const hits = result.findings.filter(
      (f) => f.id === "CODE-ERR-001" && f.path.includes("err-domain-422.js")
    );
    assert.equal(hits.length, 0, JSON.stringify(hits, null, 2));
  });

  it("ERR-D. generic catch + 400 + raw error.message → info", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-ERR-001" && f.path.includes("err-generic-400.js")
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].severity, "info");
  });

  it("ERR-E. static safe 500 message → no CODE-ERR-001", () => {
    const hits = result.findings.filter(
      (f) => f.id === "CODE-ERR-001" && f.path.includes("err-safe-500.js")
    );
    assert.equal(hits.length, 0);
  });

  it("ERR-F. internal logging of error.message only → no CODE-ERR-001", () => {
    const hits = result.findings.filter(
      (f) => f.id === "CODE-ERR-001" && f.path.includes("err-log-only.js")
    );
    assert.equal(hits.length, 0);
  });

  it("ERR-G. res.status(500).json({ error: err.message }) → warning", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-ERR-001" && f.path.includes("err-res-status-500.js")
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].severity, "warning");
  });

  it("ERR-H. multiline instanceof guard → no finding", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-ERR-001" &&
        f.path.includes("err-multiline-instanceof.js")
    );
    assert.equal(hits.length, 0, JSON.stringify(hits, null, 2));
  });

  it("B. console.log(\"token\", token) → CODE-LOG-001", () => {
    const hits = result.findings.filter(
      (f) => f.id === "CODE-LOG-001" && f.path.includes("log-token.js")
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].severity, "warning");
    assert.equal(hits[0].controlId, "LOG-001");
  });

  it("B2. authFlowLog with email → CODE-LOG-001 info", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-LOG-001" && f.path.includes("auth-flow-log-email.js")
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].severity, "info");
    assert.match(hits[0].message, /email/i);
  });

  it("C. console.log(\"hello\") → no finding", () => {
    const hits = result.findings.filter((f) => f.path.includes("log-hello.js"));
    assert.equal(hits.length, 0);
  });

  it("D. internal error.message usage → no CODE-ERR-001", () => {
    const hits = result.findings.filter(
      (f) =>
        f.id === "CODE-ERR-001" && f.path.includes("error-internal.js")
    );
    assert.equal(hits.length, 0);
  });

  it("E. dangerouslySetInnerHTML → CODE-XSS-001", () => {
    const hits = result.findings.filter(
      (f) => f.id === "CODE-XSS-001" && f.path.includes("dangerous-html.jsx")
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].severity, "warning");
    assert.equal(hits[0].controlId, null);
    assert.equal(hits[0].category, "application_security");
  });

  it("F. eval(userInput) → CODE-EXEC-001", () => {
    const hits = result.findings.filter(
      (f) => f.id === "CODE-EXEC-001" && f.path.includes("eval-user.js")
    );
    assert.equal(hits.length, 1);
  });

  it("G. child_process.exec(command) → CODE-EXEC-001", () => {
    const hits = result.findings.filter(
      (f) => f.id === "CODE-EXEC-001" && f.path.includes("child-exec.js")
    );
    assert.equal(hits.length, 1);
  });

  it("ignored trees do not contribute findings from evil fixtures", () => {
    const root = mkdtempSync(join(tmpdir(), "forbundo-scan-ignore-"));
    try {
      writeEvil(join(root, "node_modules", "fake", "evil.js"));
      writeEvil(join(root, ".next", "static", "evil.js"));
      writeFileSync(join(root, "clean.js"), "export const ok = true;\n");
      const ignored = runSourceScan({ scanPath: root });
      assert.equal(ignored.filesScanned, 1);
      assert.equal(ignored.findings.length, 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("scan CLI output", () => {
  it("J. JSON output shape", () => {
    const proc = runCli(["scan", "--scan-path", scanFixtures, "--json"]);
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    const payload = JSON.parse(proc.stdout);
    assert.equal(payload.toolVersion, "0.1.1");
    assert.ok(["pass", "review"].includes(payload.result));
    assert.equal(payload.mode, "full");
    assert.equal(typeof payload.filesScanned, "number");
    assert.equal(typeof payload.summary.errors, "number");
    assert.equal(typeof payload.summary.warnings, "number");
    assert.equal(typeof payload.summary.info, "number");
    assert.ok(Array.isArray(payload.findings));
  });

  it("K. no-findings result = pass", () => {
    const cleanDir = join(scanFixtures, "app");
    // Scan only clean.js via a tiny temp approach: use clean.js as scan-path file
    const proc = runCli([
      "scan",
      "--scan-path",
      join(scanFixtures, "app", "clean.js"),
      "--json",
    ]);
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    const payload = JSON.parse(proc.stdout);
    assert.equal(payload.result, "pass");
    assert.equal(payload.findings.length, 0);
    assert.equal(payload.filesScanned, 1);
  });

  it("L. findings result = review", () => {
    const proc = runCli([
      "scan",
      "--scan-path",
      join(scanFixtures, "app", "eval-user.js"),
      "--json",
    ]);
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    const payload = JSON.parse(proc.stdout);
    assert.equal(payload.result, "review");
    assert.ok(payload.findings.length >= 1);
  });

  it("exit 0 even when findings exist", () => {
    const proc = runCli(["scan", "--scan-path", scanFixtures]);
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    assert.match(proc.stdout, /Forbundo Security Source Scan/);
    assert.match(proc.stdout, /Mode: full/);
    assert.match(proc.stdout, /Files scanned:/);
  });

  it("check command is unchanged (not integrated with scan)", () => {
    const proc = runCli([
      "check",
      "--manifest",
      join(packageRootDir, "../../manifest/example.yaml"),
      "--json",
    ]);
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    const payload = JSON.parse(proc.stdout);
    assert.ok(!("filesScanned" in payload));
  });
});
