import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";
import { createFinding } from "../src/findings.js";
import {
  fingerprintFinding,
  normalizeFindingPath,
  normalizeMatchText,
} from "../src/scan/fingerprint.js";
import { classifyFindings } from "../src/scan/compareFindings.js";
import { runSourceScan } from "../src/scan/sourceScanner.js";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const evalFixture = join(__dirname, "fixtures", "scan", "app", "eval-user.js");

describe("finding fingerprint", () => {
  it("is deterministic across repeated runs", () => {
    const a = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "src/app.js",
      matchText: "eval(userInput)",
    });
    const b = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "src/app.js",
      matchText: "eval(userInput)",
    });
    assert.equal(a, b);
    assert.match(a, /^sha256:[0-9a-f]{64}$/);
  });

  it("normalizes Windows path separators to POSIX", () => {
    const win = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "app\\api\\foo.js",
      matchText: "eval(x)",
    });
    const posix = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "app/api/foo.js",
      matchText: "eval(x)",
    });
    assert.equal(win, posix);
    assert.equal(normalizeFindingPath("app\\api\\foo.js"), "app/api/foo.js");
  });

  it("treats CRLF and extra whitespace as the same match text", () => {
    const lf = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "a.js",
      matchText: "eval(userInput)",
    });
    const crlf = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "a.js",
      matchText: "eval(\r\n  userInput  )",
    });
    const spaced = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "a.js",
      matchText: "eval( userInput )",
    });
    assert.equal(lf, crlf);
    assert.equal(lf, spaced);
    assert.equal(normalizeMatchText("eval( userInput )"), "eval(userInput)");
  });

  it("does not include line number in the identity", () => {
    const f1 = createFinding({
      id: "CODE-EXEC-001",
      severity: "warning",
      category: "application_security",
      message: "x",
      path: "a.js",
      line: 4,
      matchText: "eval(userInput)",
    });
    const f2 = createFinding({
      id: "CODE-EXEC-001",
      severity: "warning",
      category: "application_security",
      message: "x",
      path: "a.js",
      line: 40,
      matchText: "eval(userInput)",
    });
    assert.equal(f1.fingerprint, f2.fingerprint);
    assert.notEqual(f1.line, f2.line);
  });

  it("changes when matched text differs at the same path/rule", () => {
    const a = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "a.js",
      matchText: "eval(userInput)",
    });
    const b = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "a.js",
      matchText: "eval(other)",
    });
    assert.notEqual(a, b);
  });

  it("does not depend on object key insertion order (canonical payload)", () => {
    const a = fingerprintFinding({
      matchText: "eval(x)",
      path: "a.js",
      ruleId: "CODE-EXEC-001",
    });
    const b = fingerprintFinding({
      ruleId: "CODE-EXEC-001",
      path: "a.js",
      matchText: "eval(x)",
    });
    assert.equal(a, b);
  });

  it("scanner findings carry fingerprint but not matchText", () => {
    const result = runSourceScan({ scanPath: evalFixture });
    assert.ok(result.findings.length >= 1);
    for (const f of result.findings) {
      assert.match(f.fingerprint, /^sha256:[0-9a-f]{64}$/);
      assert.equal(f.matchText, undefined);
    }
  });

  it("does not leak matched source literals into JSON findings", () => {
    const root = mkdtempSync(join(tmpdir(), "forbundo-fp-leak-"));
    try {
      const secret = "sk_live_SUPERSECRET_LEAK_TEST_VALUE";
      writeFileSync(
        join(root, "leak.js"),
        `console.log("token", "${secret}");\n`
      );
      const result = runSourceScan({ scanPath: join(root, "leak.js") });
      assert.ok(result.findings.length >= 1, JSON.stringify(result.findings));
      const json = JSON.stringify(result);
      assert.equal(json.includes(secret), false);
      assert.equal(json.includes("matchText"), false);
      assert.match(result.findings[0].fingerprint, /^sha256:[0-9a-f]{64}$/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("finding comparison multiset", () => {
  function finding(fp, line) {
    return {
      id: "CODE-EXEC-001",
      path: "a.js",
      line,
      fingerprint: fp,
      severity: "warning",
    };
  }

  it("2 → 3 yields existing 2, new 1", () => {
    const fp = "sha256:aaa";
    const cmp = classifyFindings(
      [finding(fp, 1), finding(fp, 2)],
      [finding(fp, 1), finding(fp, 2), finding(fp, 3)]
    );
    assert.equal(cmp.counts.existing, 2);
    assert.equal(cmp.counts.new, 1);
    assert.equal(cmp.counts.removed, 0);
    assert.equal(cmp.new[0].line, 3);
  });

  it("2 → 1 yields existing 1, removed 1", () => {
    const fp = "sha256:aaa";
    const cmp = classifyFindings(
      [finding(fp, 1), finding(fp, 2)],
      [finding(fp, 1)]
    );
    assert.equal(cmp.counts.existing, 1);
    assert.equal(cmp.counts.new, 0);
    assert.equal(cmp.counts.removed, 1);
  });
});
