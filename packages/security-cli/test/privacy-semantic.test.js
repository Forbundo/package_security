import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { loadBaseline } from "../src/baseline/load.js";
import { loadManifest } from "../src/manifest/load.js";
import { validateManifestSchema } from "../src/manifest/schemaValidate.js";
import { validateManifestSemantics } from "../src/manifest/semanticValidate.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, "fixtures");

function findingsFor(fixtureName) {
  const baseline = loadBaseline();
  const { data } = loadManifest({
    manifestPath: join(fixtures, fixtureName),
  });
  return validateManifestSemantics(data, baseline);
}

describe("privacy semantic validation", () => {
  it("1. valid personal data entry → no PRIVACY findings", () => {
    const findings = findingsFor("privacy-valid-personal-data.yaml");
    assert.equal(
      findings.filter((f) => String(f.id).startsWith("PRIVACY-")).length,
      0
    );
    assert.equal(findings.filter((f) => f.severity === "error").length, 0);
  });

  it("2. missing purpose → PRIVACY-002", () => {
    const findings = findingsFor("privacy-missing-purpose.yaml");
    assert.ok(
      findings.some((f) => f.id === "PRIVACY-002" && f.severity === "error")
    );
  });

  it("3. missing retention → PRIVACY-003", () => {
    const findings = findingsFor("privacy-missing-retention.yaml");
    assert.ok(
      findings.some((f) => f.id === "PRIVACY-003" && f.severity === "error")
    );
  });

  it("4. missing erasure → PRIVACY-004", () => {
    const findings = findingsFor("privacy-missing-erasure.yaml");
    assert.ok(
      findings.some((f) => f.id === "PRIVACY-004" && f.severity === "error")
    );
  });

  it("5. missing subject linkage → PRIVACY-005", () => {
    const findings = findingsFor("privacy-missing-subject-linkage.yaml");
    assert.ok(
      findings.some((f) => f.id === "PRIVACY-005" && f.severity === "error")
    );
  });

  it("6. processor without purpose → PRIVACY-006 warning", () => {
    const findings = findingsFor("privacy-processor-missing-purpose.yaml");
    assert.ok(
      findings.some((f) => f.id === "PRIVACY-006" && f.severity === "warning")
    );
    assert.equal(findings.filter((f) => f.severity === "error").length, 0);
  });

  it("7. manifest without personal data → still PASS", () => {
    const findings = findingsFor("draft-minimal.yaml");
    assert.equal(
      findings.filter((f) => String(f.id).startsWith("PRIVACY-")).length,
      0
    );
    assert.equal(findings.filter((f) => f.severity === "error").length, 0);
  });

  it("8. personal data with legal_basis → no PRIVACY-007", () => {
    const findings = findingsFor("privacy-valid-personal-data.yaml");
    assert.equal(findings.filter((f) => f.id === "PRIVACY-007").length, 0);
  });

  it("9. personal data without legal_basis → PRIVACY-007 warning", () => {
    const findings = findingsFor("privacy-missing-legal-basis.yaml");
    assert.ok(
      findings.some((f) => f.id === "PRIVACY-007" && f.severity === "warning")
    );
    assert.equal(findings.filter((f) => f.severity === "error").length, 0);
  });

  it("10. no personal data → no PRIVACY-007", () => {
    const findings = findingsFor("draft-minimal.yaml");
    assert.equal(findings.filter((f) => f.id === "PRIVACY-007").length, 0);
  });

  it("11. processor with locations → no PRIVACY-008", () => {
    const findings = findingsFor("privacy-processor-with-locations.yaml");
    assert.equal(findings.filter((f) => f.id === "PRIVACY-008").length, 0);
  });

  it("12. processor without locations → PRIVACY-008 warning", () => {
    const findings = findingsFor("privacy-processor-missing-locations.yaml");
    assert.ok(
      findings.some((f) => f.id === "PRIVACY-008" && f.severity === "warning")
    );
    assert.equal(findings.filter((f) => f.severity === "error").length, 0);
  });

  it("13. no processors → no PRIVACY-008", () => {
    const findings = findingsFor("draft-minimal.yaml");
    assert.equal(findings.filter((f) => f.id === "PRIVACY-008").length, 0);
  });

  it("14. invalid locations type → schema validation fails", () => {
    const { data } = loadManifest({
      manifestPath: join(fixtures, "privacy-processor-invalid-locations.yaml"),
    });
    const result = validateManifestSchema(data);
    assert.equal(result.valid, false);
    assert.ok(result.errors.length > 0);
  });
});
