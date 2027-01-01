import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, before, after } from "node:test";
import { loadBaseline } from "../src/baseline/load.js";
import { validateManifestSchema } from "../src/manifest/schemaValidate.js";
import {
  isMonorepoDevelopmentCheckout,
  packageRoot,
  resolveStandardLocation,
  looksLikeStandardRoot,
} from "../src/paths.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

describe("standard path resolution", () => {
  it("uses bundled standard in this package after prepare-standard", () => {
    const loc = resolveStandardLocation();
    assert.equal(loc.source, "bundled");
    assert.ok(loc.root.includes(`${"standard"}`));
    assert.equal(loc.root, join(packageRoot, "standard"));
    assert.ok(looksLikeStandardRoot(loc.root));
  });

  it("detects monorepo development checkout for this package", () => {
    assert.equal(isMonorepoDevelopmentCheckout(packageRoot), true);
  });

  it("does not treat an installed-like package path as monorepo checkout", () => {
    const fake = makeTempDir("forbundo-cli-installed-");
    try {
      const pkg = join(fake, "node_modules", "@forbundo", "security-cli");
      mkdirSync(pkg, { recursive: true });
      assert.equal(isMonorepoDevelopmentCheckout(pkg), false);
    } finally {
      rmSync(fake, { recursive: true, force: true });
    }
  });

  it("fails closed for installed package without bundled standard (no parent walk)", () => {
    const fakeHome = makeTempDir("forbundo-cli-nofallback-");
    try {
      // Place a tempting SoT in a parent directory — must NOT be used.
      writeFileSync(join(fakeHome, "VERSION"), "0.2.0\n");
      mkdirSync(join(fakeHome, "controls"), { recursive: true });
      writeFileSync(join(fakeHome, "controls", "controls.yaml"), "standard_version: \"0.2.0\"\ncontrols: []\n");
      mkdirSync(join(fakeHome, "manifest"), { recursive: true });
      writeFileSync(join(fakeHome, "manifest", "schema.json"), "{}");

      const pkg = join(fakeHome, "consumer", "node_modules", "@forbundo", "security-cli");
      mkdirSync(pkg, { recursive: true });

      assert.throws(
        () => resolveStandardLocation({ packageRoot: pkg, env: {} }),
        /Bundled security-standard assets are missing/
      );
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("honors FORBUNDO_SECURITY_STANDARD_ROOT override", () => {
    const fakePkg = makeTempDir("forbundo-cli-env-");
    try {
      const loc = resolveStandardLocation({
        packageRoot: join(fakePkg, "pkg"),
        env: { FORBUNDO_SECURITY_STANDARD_ROOT: join(packageRoot, "standard") },
      });
      assert.equal(loc.source, "env");
      assert.equal(loc.root, join(packageRoot, "standard"));
    } finally {
      rmSync(fakePkg, { recursive: true, force: true });
    }
  });
});

describe("fail-closed baseline/schema loading", () => {
  let temp;

  before(() => {
    temp = makeTempDir("forbundo-cli-corrupt-");
  });

  after(() => {
    rmSync(temp, { recursive: true, force: true });
  });

  it("A. missing VERSION → error", () => {
    const root = join(temp, "missing-version");
    mkdirSync(join(root, "controls"), { recursive: true });
    mkdirSync(join(root, "manifest"), { recursive: true });
    writeFileSync(join(root, "controls", "controls.yaml"), "standard_version: \"0.2.0\"\ncontrols: []\n");
    writeFileSync(join(root, "manifest", "schema.json"), "{}");
    assert.throws(() => loadBaseline({ root }), /VERSION file missing/);
  });

  it("B. unparsable controls.yaml → error", () => {
    const root = join(temp, "bad-yaml");
    mkdirSync(join(root, "controls"), { recursive: true });
    mkdirSync(join(root, "manifest"), { recursive: true });
    writeFileSync(join(root, "VERSION"), "0.2.0\n");
    writeFileSync(join(root, "controls", "controls.yaml"), ":\n  - broken: [");
    writeFileSync(join(root, "manifest", "schema.json"), "{}");
    assert.throws(() => loadBaseline({ root }), /Unable to parse controls.yaml/);
  });

  it("C. standard_version mismatch → error", () => {
    const root = join(temp, "mismatch");
    const good = join(packageRoot, "standard");
    mkdirSync(join(root, "controls"), { recursive: true });
    mkdirSync(join(root, "manifest"), { recursive: true });
    writeFileSync(join(root, "VERSION"), "0.2.0\n");
    writeFileSync(
      join(root, "controls", "controls.yaml"),
      "schema_version: \"1\"\nstandard_version: \"9.9.9\"\ncontrols: []\n"
    );
    writeFileSync(join(root, "manifest", "schema.json"), readFileSync(join(good, "manifest", "schema.json")));
    assert.throws(() => loadBaseline({ root }), /does not match VERSION/);
  });

  it("D. missing/invalid schema.json → schema validation error", () => {
    const root = join(temp, "bad-schema");
    cpSync(join(packageRoot, "standard"), root, { recursive: true });
    writeFileSync(join(root, "manifest", "schema.json"), "{ not-json");
    assert.throws(
      () => validateManifestSchema({ schema_version: "1" }, { root }),
      /JSON|Unexpected|invalid/i
    );
  });
});
