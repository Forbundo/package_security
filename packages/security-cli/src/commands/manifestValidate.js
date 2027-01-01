import { loadManifest } from "../manifest/load.js";
import { validateManifestSchema } from "../manifest/schemaValidate.js";
import { formatSchemaErrors, packageVersion, printHuman, printJson } from "../output.js";

export function runManifestValidate({
  cwd = process.cwd(),
  manifestPath,
  json = false,
} = {}) {
  const { path, data } = loadManifest({ cwd, manifestPath });
  const result = validateManifestSchema(data);

  if (json) {
    printJson({
      toolVersion: packageVersion(),
      manifest: path,
      schemaVersion: result.schemaVersion,
      result: result.valid ? "pass" : "fail",
      errors: result.errors,
    });
    return result.valid ? 0 : 1;
  }

  const lines = [
    "Forbundo Security Manifest",
    "",
    `Manifest: ${path}`,
    `Schema: v${result.schemaVersion ?? "?"}`,
    "",
  ];

  if (result.valid) {
    lines.push("PASS  Manifest structure is valid");
  } else {
    lines.push("FAIL  Manifest structure is invalid");
    lines.push("");
    lines.push(...formatSchemaErrors(result.errors));
  }

  printHuman(lines);
  return result.valid ? 0 : 1;
}
