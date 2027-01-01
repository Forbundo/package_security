import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { getStandardPaths, resolveStandardRoot } from "../paths.js";

let cachedValidator;

function getValidator(schemaFile) {
  if (cachedValidator?.schemaFile === schemaFile) {
    return cachedValidator.validate;
  }

  const schema = JSON.parse(readFileSync(schemaFile, "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  cachedValidator = { schemaFile, validate };
  return validate;
}

/**
 * Structural validation against manifest/schema.json.
 * Returns compact errors — not raw AJV dumps.
 */
export function validateManifestSchema(manifestData, options = {}) {
  const root = options.root ?? resolveStandardRoot();
  const { schemaFile } = getStandardPaths(root);
  const validate = getValidator(schemaFile);
  const ok = validate(manifestData);

  if (ok) {
    return {
      valid: true,
      schemaVersion: manifestData.schema_version ?? null,
      errors: [],
    };
  }

  const errors = (validate.errors ?? []).map((err) => {
    const path =
      err.instancePath && err.instancePath.length > 0
        ? err.instancePath.replace(/^\//, "").replace(/\//g, ".")
        : "(root)";

    let message = err.message || "Invalid";
    if (err.keyword === "required" && err.params?.missingProperty) {
      message = `Required property missing: ${err.params.missingProperty}`;
    } else if (err.keyword === "additionalProperties" && err.params?.additionalProperty) {
      message = `Unexpected property: ${err.params.additionalProperty}`;
    } else if (err.keyword === "const" && err.params?.allowedValue !== undefined) {
      message = `Must be ${JSON.stringify(err.params.allowedValue)}`;
    } else if (err.keyword === "enum" && err.params?.allowedValues) {
      message = `Must be one of: ${err.params.allowedValues.join(", ")}`;
    }

    return { path, message, keyword: err.keyword };
  });

  // De-duplicate similar paths
  const seen = new Set();
  const unique = [];
  for (const e of errors) {
    const key = `${e.path}|${e.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(e);
  }

  return {
    valid: false,
    schemaVersion: manifestData.schema_version ?? null,
    errors: unique,
  };
}
