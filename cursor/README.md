# Cursor security rules

Fælles regler til Cursor og Claude for forbundenes projekter. Reglerne er **development guidance** afledt af security baseline — ikke compliance-evidens.

## Precedence

| Lag | Rolle |
|-----|--------|
| `controls/controls.yaml` | **Normativ** security source of truth |
| `cursor/rules/*.mdc` | Vejledning til Cursor under udvikling |
| security CLI (`scan` / `check`) | Uafhængig verificering (review-signaler) |
| Tests / CI | Enforcement og regression |

Hvis en Cursor-rule og `controls.yaml` er uenige: **`controls.yaml` vinder.**

Cursor-rules må aldrig bruges alene som compliance evidence.

## Rule inventory

| Fil | Apply | Scope |
|-----|--------|--------|
| `security-general.mdc` | Always Apply | Alle server-side ændringer |
| `authentication.mdc` | Scoped | Auth/session/identity-filer |
| `authorization.mdc` | Scoped | Authz/policy/permission/guards |
| `api-entry-points.mdc` | Scoped | Routes, server actions, API handlers |
| `data-and-gdpr.mdc` | Scoped | Schema, migrations, manifest, data models |
| `logging-and-errors.mdc` | Scoped | Logging, error handling, telemetry |
| `database.mdc` | Scoped | ORM, queries, migrations |
| `testing.mdc` | Scoped | Testfiler ved security-relevant kode |

## Consumer installation

```
cursor/rules/
        │
        ▼  npm run prepare-standard  →  packages/security-cli/standard/cursor/rules/
        │
        ▼  forbundo-security cursor sync
        │
consumer-repo/.cursor/rules/forbundo-*.mdc
```

Kør i consumer:

```bash
npx forbundo-security cursor sync
npx forbundo-security claude sync
npx forbundo-security cursor sync --dry-run
```

Manuel copy/paste er **ikke** den permanente strategi. Sync ejes af security-cli og overskriver kun Forbundo-managed filer (managed marker + `forbundo-` prefix).

Indtil consumer har installeret en CLI-version med `cursor sync`: rules i dette repo er source of truth. Consumer repos skal ikke divergere lokalt uden opdatering her.

## Designprincipper

- Korte, operationelle, handlingsorienterede
- Refererer control IDs, men er forståelige uden `controls.yaml`
- Framework-agnostiske medmindre et eksempel hjælper
- Påstår ikke at Cursor kan bevise security
- Ting der kræver scanning/CI hører hjemme i CLI/CI — ikke som falsk tryghed i rules

## Hvad Cursor-rules ikke håndhæver

- Fuldstændig authn/authz-korrekthed
- MFA-/platform-konfiguration
- TLS, dependency CVEs, secret scanning
- GDPR-juridisk vurdering af retsgrundlag
- At alle entry points er fundet og klassificeret
- Compliance-attestation

Det er agent-guidance under skrivning. Verificering sker via tests, review, CLI og CI.
