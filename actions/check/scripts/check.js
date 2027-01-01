"use strict";

const {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join, relative, sep } = require("node:path");
const p = require("./paths.js");
const { build, collectRuntimeMetadata } = require("./build.js");

// Whole directories (dist, standard) so file-set drift is detected, not only byte drift
// of known paths. Extra/missing generated files fail the check.
const GENERATED_REL_PATHS = [
  "dist",
  "runtime.json",
  "standard",
];

function fail(message) {
  process.stderr.write(`action:check FAIL: ${message}\n`);
  process.exit(1);
}

function listFiles(root) {
  const out = [];
  function walk(dir) {
    for (const name of readdirSync(dir).sort()) {
      const abs = join(dir, name);
      const st = statSync(abs);
      if (st.isDirectory()) {
        walk(abs);
      } else if (st.isFile()) {
        out.push(relative(root, abs).split(sep).join("/"));
      }
    }
  }
  walk(root);
  return out;
}

function comparePath(rel, snapshotRoot) {
  const expected = join(snapshotRoot, rel);
  const actual = join(p.actionRoot, rel);
  if (!existsSync(expected)) {
    fail(`${rel}: missing committed artifact (run npm run build)`);
  }
  if (!existsSync(actual)) {
    fail(`${rel}: missing after rebuild`);
  }
  const expectedStat = statSync(expected);
  const actualStat = statSync(actual);
  if (expectedStat.isFile() && actualStat.isFile()) {
    if (!readFileSync(expected).equals(readFileSync(actual))) {
      fail(`${rel} differs from a clean rebuild — run npm run build`);
    }
    return;
  }
  if (!expectedStat.isDirectory() || !actualStat.isDirectory()) {
    fail(`${rel}: type mismatch between committed artifact and rebuild`);
  }
  const expectedFiles = listFiles(expected);
  const actualFiles = listFiles(actual);
  if (expectedFiles.join("\0") !== actualFiles.join("\0")) {
    fail(
      `${rel}: file set drifted\n  committed: ${expectedFiles.join(", ")}\n  rebuilt: ${actualFiles.join(", ")}`
    );
  }
  for (const fileRel of expectedFiles) {
    const a = readFileSync(join(expected, fileRel));
    const b = readFileSync(join(actual, fileRel));
    if (!a.equals(b)) {
      fail(`${rel}/${fileRel} differs from a clean rebuild — run npm run build`);
    }
  }
}

function snapshotGenerated() {
  const temp = mkdtempSync(join(tmpdir(), "forbundo-action-snapshot-"));
  for (const rel of GENERATED_REL_PATHS) {
    const src = join(p.actionRoot, rel);
    if (!existsSync(src)) {
      rmSync(temp, { recursive: true, force: true });
      fail(`${rel} missing (run npm run build)`);
    }
    cpSync(src, join(temp, rel), { recursive: true });
  }
  return temp;
}

function verifyRuntimeAgainstSources() {
  const expected = collectRuntimeMetadata();
  const actual = JSON.parse(readFileSync(p.runtimeJson, "utf8"));
  for (const key of [
    "actionVersion",
    "cliVersion",
    "baselineVersion",
    "manifestSchemaVersion",
  ]) {
    if (actual[key] !== expected[key]) {
      fail(
        `runtime.json ${key}=${JSON.stringify(actual[key])} does not match sources ${JSON.stringify(expected[key])}`
      );
    }
  }
  const distPkg = JSON.parse(readFileSync(p.distPackageJson, "utf8"));
  if (distPkg.version !== expected.cliVersion) {
    fail(
      `dist/package.json version ${distPkg.version} != CLI ${expected.cliVersion}`
    );
  }
  const bundledVersion = readFileSync(join(p.standardDir, "VERSION"), "utf8").trim();
  if (bundledVersion !== expected.baselineVersion) {
    fail(
      `action standard/VERSION ${bundledVersion} != repo VERSION ${expected.baselineVersion}`
    );
  }
  return expected;
}

function main() {
  const meta = verifyRuntimeAgainstSources();
  const snapshot = snapshotGenerated();
  try {
    build();
    for (const rel of GENERATED_REL_PATHS) {
      comparePath(rel, snapshot);
    }
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }

  process.stdout.write(
    `action:check PASS: Action ${meta.actionVersion} matches CLI ${meta.cliVersion} / baseline ${meta.baselineVersion}\n`
  );
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}
