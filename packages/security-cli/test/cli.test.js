import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { loadBaseline } from "../src/baseline/load.js";
import { loadManifest } from "../src/manifest/load.js";
import { validateManifestSchema } from "../src/manifest/schemaValidate.js";
import { validateManifestSemantics } from "../src/manifest/semanticValidate.js";
import { buildCheckPayload } from "../src/output.js";
import { resolveStandardLocation } from "../src/paths.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRootDir = join(__dirname, "..");
const fixtures = join(__dirname, "fixtures");
const bin = join(packageRootDir, "bin", "forbundo-security.js");
const exampleManifest = join(packageRootDir, "../../manifest/example.yaml");

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    encoding: "utf8",
    cwd: options.cwd ?? packageRootDir,
    env: { ...process.env, ...(options.env ?? {}) },
  });
}

describe("baseline loader", () => {
  it("loads current baseline from bundled standard", () => {
    const loc = resolveStandardLocation();
    assert.equal(loc.source, "bundled");
    const baseline = loadBaseline();
    assert.equal(baseline.version, "0.3.0");
    assert.equal(baseline.controls.length, 37);
    assert.equal(baseline.controlIds.size, 37);
  });
});

describe("manifest schema validation", () => {
  it("1. accepts the official example manifest", () => {
    const { data } = loadManifest({ manifestPath: exampleManifest });
    const result = validateManifestSchema(data);
    assert.equal(result.valid, true);
  });

  it("2. rejects invalid schema manifest", () => {
    const { data } = loadManifest({
      manifestPath: join(fixtures, "invalid-schema.yaml"),
    });
    const result = validateManifestSchema(data);
    assert.equal(result.valid, false);
    assert.ok(result.errors.length > 0);
  });
});

describe("semantic validation", () => {
  const baseline = loadBaseline();

  it("3. errors on wrong baseline version", () => {
    const { data } = loadManifest({
      manifestPath: join(fixtures, "wrong-baseline.yaml"),
    });
    const findings = validateManifestSemantics(data, baseline);
    assert.ok(findings.some((f) => f.id === "MANIFEST-001" && f.severity === "error"));
  });

  it("4. errors on unknown control ID", () => {
    const { data } = loadManifest({
      manifestPath: join(fixtures, "unknown-control.yaml"),
    });
    const findings = validateManifestSemantics(data, baseline);
    assert.ok(findings.some((f) => f.id === "MANIFEST-002" && f.controlId === "ZZZ-999"));
  });

  it("5. errors on unknown storage reference", () => {
    const { data } = loadManifest({
      manifestPath: join(fixtures, "unknown-storage.yaml"),
    });
    const findings = validateManifestSemantics(data, baseline);
    assert.ok(findings.some((f) => f.id === "MANIFEST-004" && f.severity === "error"));
  });

  it("6. errors on duplicate data_store ID", () => {
    const { data } = loadManifest({
      manifestPath: join(fixtures, "duplicate-store.yaml"),
    });
    const findings = validateManifestSemantics(data, baseline);
    assert.ok(findings.some((f) => f.id === "MANIFEST-007" && f.severity === "error"));
  });

  it("7. errors on privileged entry point with authorization.model=none", () => {
    const { data } = loadManifest({
      manifestPath: join(fixtures, "authz-none-privileged.yaml"),
    });
    const findings = validateManifestSemantics(data, baseline);
    assert.ok(
      findings.some(
        (f) => f.id === "MANIFEST-009" && f.severity === "error" && /privileged/.test(f.message)
      )
    );
  });

  it("8. warns (not errors) for complete manifest with partial controls", () => {
    const { data } = loadManifest({
      manifestPath: join(fixtures, "complete-partial-controls.yaml"),
    });
    const schema = validateManifestSchema(data);
    assert.equal(schema.valid, true);
    const findings = validateManifestSemantics(data, baseline);
    const coverage = findings.filter((f) => f.id === "MANIFEST-008");
    assert.equal(coverage.length, 1);
    assert.equal(coverage[0].severity, "warning");
    assert.equal(findings.filter((f) => f.severity === "error").length, 0);
  });
});

describe("CLI output and exit codes", () => {
  it("9. JSON output shape for check", () => {
    const result = runCli(["check", "--manifest", exampleManifest, "--json"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const payload = JSON.parse(result.stdout);
      assert.equal(payload.toolVersion, "0.1.1");
    assert.equal(payload.baselineVersion, "0.3.0");
    assert.ok(payload.manifest);
    assert.ok(["pass", "fail"].includes(payload.result));
    assert.equal(typeof payload.summary.errors, "number");
    assert.equal(typeof payload.summary.warnings, "number");
    assert.equal(typeof payload.summary.info, "number");
    assert.ok(Array.isArray(payload.findings));
  });

  it("10. exit code semantics", () => {
    const pass = runCli(["check", "--manifest", exampleManifest]);
    assert.equal(pass.status, 0);

    const fail = runCli([
      "check",
      "--manifest",
      join(fixtures, "unknown-control.yaml"),
    ]);
    assert.equal(fail.status, 1);

    const warnOnly = runCli([
      "check",
      "--manifest",
      join(fixtures, "complete-partial-controls.yaml"),
    ]);
    assert.equal(warnOnly.status, 0);
  });

  it("buildCheckPayload marks fail when schema invalid", () => {
    const baseline = loadBaseline();
    const payload = buildCheckPayload({
      baseline,
      manifestPath: "x.yaml",
      schemaValid: false,
      schemaErrors: [{ path: "application", message: "Required property missing" }],
      findings: [],
    });
    assert.equal(payload.result, "fail");
    assert.equal(payload.summary.errors, 1);
  });
});
