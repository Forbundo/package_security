import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { injectManagedMarker } from "../src/cursor/managedRule.js";

/**
 * Fail if packages/security-cli/standard/ drifts from repository source of truth.
 *
 * Byte-for-byte for VERSION / controls / schema / cursor README.
 * Cursor .mdc: bundled must equal injectManagedMarker(source).
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(__dirname, "..");
const repoRoot = resolve(packageRoot, "../..");
const targetRoot = join(packageRoot, "standard");

const pairs = [
  ["VERSION", join(repoRoot, "VERSION"), join(targetRoot, "VERSION")],
  [
    "controls/controls.yaml",
    join(repoRoot, "controls", "controls.yaml"),
    join(targetRoot, "controls", "controls.yaml"),
  ],
  [
    "manifest/schema.json",
    join(repoRoot, "manifest", "schema.json"),
    join(targetRoot, "manifest", "schema.json"),
  ],
  [
    "cursor/README.md",
    join(repoRoot, "cursor", "README.md"),
    join(targetRoot, "cursor", "README.md"),
  ],
];

function fail(message) {
  console.error(`check-standard FAIL: ${message}`);
  process.exit(1);
}

for (const [label, source, bundled] of pairs) {
  if (!existsSync(source)) {
    fail(`source missing: ${source}`);
  }
  if (!existsSync(bundled)) {
    fail(`bundled missing: ${bundled} (run npm run prepare-standard)`);
  }

  const a = readFileSync(source);
  const b = readFileSync(bundled);
  if (!a.equals(b)) {
    fail(`${label} differs between source of truth and bundled standard/`);
  }
}

const sourceRulesDir = join(repoRoot, "cursor", "rules");
const bundledRulesDir = join(targetRoot, "cursor", "rules");

if (!existsSync(sourceRulesDir)) {
  fail(`source missing: ${sourceRulesDir}`);
}
if (!existsSync(bundledRulesDir)) {
  fail(`bundled missing: ${bundledRulesDir} (run npm run prepare-standard)`);
}

const sourceNames = readdirSync(sourceRulesDir)
  .filter((name) => name.endsWith(".mdc"))
  .sort();
const bundledNames = readdirSync(bundledRulesDir)
  .filter((name) => name.endsWith(".mdc"))
  .sort();

if (sourceNames.length === 0) {
  fail(`no Cursor rules in source: ${sourceRulesDir}`);
}

if (sourceNames.join("\0") !== bundledNames.join("\0")) {
  fail(
    `cursor/rules file set differs (source: ${sourceNames.join(", ")}; bundled: ${bundledNames.join(", ")})`
  );
}

for (const name of sourceNames) {
  const expected = injectManagedMarker(
    readFileSync(join(sourceRulesDir, name), "utf8")
  );
  const actual = readFileSync(join(bundledRulesDir, name), "utf8");
  if (actual !== expected) {
    fail(`cursor/rules/${name} differs from injectManagedMarker(source)`);
  }
}

console.log(
  "check-standard PASS: bundled standard matches repository source of truth (incl. Cursor rules)"
);
