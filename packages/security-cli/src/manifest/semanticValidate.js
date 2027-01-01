import { createFinding } from "../findings.js";

function idsOf(list, field = "id") {
  if (!Array.isArray(list)) return [];
  return list.map((item, index) => ({
    id: item?.[field],
    index,
    item,
  }));
}

function findDuplicates(entries, pathPrefix) {
  const findings = [];
  const seen = new Map();
  for (const { id, index } of entries) {
    if (id === undefined || id === null || id === "") continue;
    if (seen.has(id)) {
      findings.push(
        createFinding({
          id: "MANIFEST-007",
          severity: "error",
          category: "semantic",
          message: `Duplicate id "${id}" in ${pathPrefix}`,
          path: `${pathPrefix}[${index}].id`,
          remediation: `Ensure each ${pathPrefix} id is unique.`,
        })
      );
    } else {
      seen.set(id, index);
    }
  }
  return findings;
}

/**
 * Semantic validation — cross-references, architecture rules, and privacy
 * inventory field presence (PRIVACY-002…008). Distinct from JSON Schema
 * structural validation.
 */
export function validateManifestSemantics(manifest, baseline) {
  const findings = [];
  const dataStores = Array.isArray(manifest.data_stores) ? manifest.data_stores : [];
  const storeIds = new Set(dataStores.map((s) => s?.id).filter(Boolean));

  // MANIFEST-001 — declared baseline exists / matches loaded baseline
  const declared = manifest.application?.baseline_version;
  if (declared !== undefined && declared !== null && String(declared).trim() !== "") {
    if (String(declared) !== baseline.version) {
      findings.push(
        createFinding({
          id: "MANIFEST-001",
          severity: "error",
          category: "semantic",
          message: `application.baseline_version "${declared}" does not match CLI baseline ${baseline.version}`,
          path: "application.baseline_version",
          remediation: `Set baseline_version to "${baseline.version}" or run against the matching standard root.`,
        })
      );
    }
  } else if (manifest.manifest_status === "complete") {
    findings.push(
      createFinding({
        id: "MANIFEST-001",
        severity: "error",
        category: "semantic",
        message: "application.baseline_version is missing",
        path: "application.baseline_version",
      })
    );
  }

  // MANIFEST-002 — declared control IDs exist
  const controls = manifest.controls && typeof manifest.controls === "object" ? manifest.controls : {};
  for (const controlId of Object.keys(controls)) {
    if (!baseline.controlIds.has(controlId)) {
      findings.push(
        createFinding({
          id: "MANIFEST-002",
          severity: "error",
          category: "semantic",
          controlId,
          message: `Unknown control id "${controlId}" is not in baseline ${baseline.version}`,
          path: `controls.${controlId}`,
          remediation: "Remove the declaration or use a control id from the baseline.",
        })
      );
    }
  }

  // MANIFEST-003 — exception control exists
  const exceptions = Array.isArray(manifest.exceptions) ? manifest.exceptions : [];
  for (const [index, exception] of exceptions.entries()) {
    const controlId = exception?.control;
    if (!controlId) continue;
    if (!baseline.controlIds.has(controlId)) {
      findings.push(
        createFinding({
          id: "MANIFEST-003",
          severity: "error",
          category: "semantic",
          controlId,
          message: `exceptions[${index}].control "${controlId}" is not in baseline ${baseline.version}`,
          path: `exceptions[${index}].control`,
        })
      );
    }
  }

  // MANIFEST-004 — storage references exist
  const personalData = Array.isArray(manifest.personal_data) ? manifest.personal_data : [];
  for (const [pIndex, entry] of personalData.entries()) {
    const storage = Array.isArray(entry?.storage) ? entry.storage : [];
    for (const [sIndex, storeId] of storage.entries()) {
      if (!storeIds.has(storeId)) {
        findings.push(
          createFinding({
            id: "MANIFEST-004",
            severity: "error",
            category: "semantic",
            message: `personal_data[${pIndex}].storage references unknown data_store "${storeId}"`,
            path: `personal_data[${pIndex}].storage[${sIndex}]`,
            remediation: "Add the store under data_stores or fix the reference.",
          })
        );
      }
    }

    // MANIFEST-005 — derived copies (schema path: erasure.derived_copies)
    const derived = Array.isArray(entry?.erasure?.derived_copies)
      ? entry.erasure.derived_copies
      : Array.isArray(entry?.derived_copies)
        ? entry.derived_copies
        : [];
    for (const [dIndex, storeId] of derived.entries()) {
      if (!storeIds.has(storeId)) {
        findings.push(
          createFinding({
            id: "MANIFEST-005",
            severity: "error",
            category: "semantic",
            message: `personal_data[${pIndex}] derived_copies references unknown data_store "${storeId}"`,
            path: `personal_data[${pIndex}].erasure.derived_copies[${dIndex}]`,
            remediation: "Add the store under data_stores or fix the reference.",
          })
        );
      }
    }
  }

  // MANIFEST-006 — audit store exists
  const auditStore = manifest.audit?.store;
  if (auditStore) {
    if (!storeIds.has(auditStore)) {
      findings.push(
        createFinding({
          id: "MANIFEST-006",
          severity: "error",
          category: "semantic",
          message: `audit.store "${auditStore}" is not in data_stores`,
          path: "audit.store",
        })
      );
    }
  }

  // MANIFEST-007 — duplicate IDs
  findings.push(...findDuplicates(idsOf(manifest.entry_points), "entry_points"));
  findings.push(...findDuplicates(idsOf(manifest.data_stores), "data_stores"));
  findings.push(...findDuplicates(idsOf(manifest.personal_data), "personal_data"));
  findings.push(...findDuplicates(idsOf(manifest.processors), "processors"));
  findings.push(...findDuplicates(idsOf(manifest.exceptions), "exceptions"));

  // MANIFEST-008 — complete manifest control coverage (warning only)
  if (manifest.manifest_status === "complete") {
    const declared = new Set(Object.keys(controls));
    const missing = [...baseline.controlIds].filter((id) => !declared.has(id));
    if (declared.size === 0 || missing.length > 0) {
      findings.push(
        createFinding({
          id: "MANIFEST-008",
          severity: "warning",
          category: "semantic",
          message:
            "Complete manifest does not explicitly declare all baseline controls. Automated and inherited evaluation may complete coverage later.",
          path: "controls",
          remediation:
            "Optional: declare known implemented/inherited/N/A controls. PASS here does not mean the app is compliant.",
        })
      );
    }
  }

  // MANIFEST-009 — authz consistency
  const authzModel = manifest.authorization?.model;
  const entryPoints = Array.isArray(manifest.entry_points) ? manifest.entry_points : [];
  if (authzModel === "none") {
    for (const [index, ep] of entryPoints.entries()) {
      if (ep?.access === "privileged") {
        findings.push(
          createFinding({
            id: "MANIFEST-009",
            severity: "error",
            category: "semantic",
            message: `entry_points[${index}] has access=privileged while authorization.model=none`,
            path: `entry_points[${index}].access`,
            remediation: "Set an authorization model or remove privileged access.",
          })
        );
      } else if (ep?.access === "authenticated") {
        findings.push(
          createFinding({
            id: "MANIFEST-009",
            severity: "warning",
            category: "semantic",
            message: `entry_points[${index}] has access=authenticated while authorization.model=none`,
            path: `entry_points[${index}].access`,
            remediation: "Confirm whether authorization is truly unnecessary for authenticated callers.",
          })
        );
      }
    }
  }

  // MANIFEST-010 — personal data declaration consistency
  if (manifest.personal_data_status === "none") {
    for (const [index, store] of dataStores.entries()) {
      if (store?.contains_personal_data === true) {
        findings.push(
          createFinding({
            id: "MANIFEST-010",
            severity: "warning",
            category: "semantic",
            message: `data_stores[${index}] ("${store.id}") has contains_personal_data=true while personal_data_status=none`,
            path: `data_stores[${index}].contains_personal_data`,
            remediation: "Inventory the personal data or correct the store flag/status.",
          })
        );
      }
    }
  }

  if (manifest.personal_data_status === "inventoried" && personalData.length === 0) {
    findings.push(
      createFinding({
        id: "MANIFEST-010",
        severity: "warning",
        category: "semantic",
        message: "personal_data_status=inventoried but personal_data is empty",
        path: "personal_data",
        remediation: "Use personal_data_status=none if the app truly has no personal data.",
      })
    );
  }

  // PRIVACY-002…005 / 007 — inventory fields when personal_data entries exist
  for (const [pIndex, entry] of personalData.entries()) {
    const entryLabel = entry?.id ? `"${entry.id}"` : `[${pIndex}]`;

    if (!isNonEmptyString(entry?.purpose)) {
      findings.push(
        createFinding({
          id: "PRIVACY-002",
          severity: "error",
          category: "semantic",
          controlId: "PRIVACY-002",
          message: `personal_data ${entryLabel} is missing required purpose`,
          path: `personal_data[${pIndex}].purpose`,
          remediation: "Document a non-empty purpose for each personal_data entry.",
        })
      );
    }

    if (!hasObjectField(entry?.retention, "type")) {
      findings.push(
        createFinding({
          id: "PRIVACY-003",
          severity: "error",
          category: "semantic",
          controlId: "PRIVACY-003",
          message: `personal_data ${entryLabel} is missing required retention`,
          path: `personal_data[${pIndex}].retention`,
          remediation: "Define retention (with type) for each personal_data entry.",
        })
      );
    }

    if (!hasObjectField(entry?.erasure, "strategy")) {
      findings.push(
        createFinding({
          id: "PRIVACY-004",
          severity: "error",
          category: "semantic",
          controlId: "PRIVACY-004",
          message: `personal_data ${entryLabel} is missing required erasure strategy`,
          path: `personal_data[${pIndex}].erasure`,
          remediation: "Define erasure/deletion strategy for each personal_data entry.",
        })
      );
    }

    if (!hasObjectField(entry?.subject_linkage, "type")) {
      findings.push(
        createFinding({
          id: "PRIVACY-005",
          severity: "error",
          category: "semantic",
          controlId: "PRIVACY-005",
          message: `personal_data ${entryLabel} is missing required subject_linkage`,
          path: `personal_data[${pIndex}].subject_linkage`,
          remediation:
            "Document subject_linkage so personal data can be related to a data subject (DATA-007).",
        })
      );
    }

    // PRIVACY-007 — warning only while schema keeps legal_basis optional
    if (!isNonEmptyString(entry?.legal_basis)) {
      findings.push(
        createFinding({
          id: "PRIVACY-007",
          severity: "warning",
          category: "semantic",
          controlId: "PRIVACY-007",
          message: `personal_data ${entryLabel} is missing legal_basis`,
          path: `personal_data[${pIndex}].legal_basis`,
          remediation:
            "Document legal_basis using an allowed enum value (e.g. legitimate_interest, contract, requires_review).",
        })
      );
    }
  }

  // PRIVACY-006 / 008 — processor fields when processors entries exist
  const processors = Array.isArray(manifest.processors) ? manifest.processors : [];
  for (const [index, processor] of processors.entries()) {
    const label = processor?.id ? `"${processor.id}"` : `[${index}]`;

    if (!isNonEmptyString(processor?.purpose)) {
      findings.push(
        createFinding({
          id: "PRIVACY-006",
          severity: "warning",
          category: "semantic",
          controlId: "PRIVACY-006",
          message: `processors ${label} is missing required purpose`,
          path: `processors[${index}].purpose`,
          remediation: "Document purpose for each processor entry.",
        })
      );
    }

    // PRIVACY-008 — warning only while schema keeps locations optional
    if (!hasAtLeastOneNonEmptyString(processor?.locations)) {
      findings.push(
        createFinding({
          id: "PRIVACY-008",
          severity: "warning",
          category: "semantic",
          controlId: "PRIVACY-008",
          message: `processors ${label} is missing locations`,
          path: `processors[${index}].locations`,
          remediation:
            "Document known countries/regions where the processor hosts or processes personal data.",
        })
      );
    }
  }

  return findings;
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}

function hasAtLeastOneNonEmptyString(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  return value.some((item) => isNonEmptyString(item));
}

function hasObjectField(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fieldValue = value[field];
  if (typeof fieldValue === "string") return fieldValue.trim() !== "";
  return fieldValue !== undefined && fieldValue !== null;
}
