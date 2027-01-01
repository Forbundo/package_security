import { validateManifestSchema } from "./schemaValidate.js";
import { validateManifestSemantics } from "./semanticValidate.js";

/**
 * Schema + semantic evaluation against already-parsed manifest data.
 * Used by `check` (working tree) and `precommit` (staged content).
 *
 * @param {object} data
 * @param {{ root: string, version: string, controlIds: Set<string>, controls: object[] }} baseline
 */
export function evaluateManifestData(data, baseline) {
  const schema = validateManifestSchema(data, { root: baseline.root });
  const semanticFindings = schema.valid
    ? validateManifestSemantics(data, baseline)
    : [];
  return { schema, semanticFindings };
}
