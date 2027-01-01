# Application Security Manifest

Maskinlæsbart format som Forbundo-applikationer senere skal kunne have for at forbinde:

- security baseline controls
- konkret applikationsarkitektur
- GDPR data inventory
- security CLI
- CI-validering
- cross-app data subject handling

## Filnavn i apps

Placér manifestet i **repository root**:

```text
security.manifest.yaml
```

Valideres strukturelt mod `manifest/schema.json` (efter YAML → objekt-parsing).

## Schema version

```yaml
schema_version: "1"
manifest_status: draft   # eller complete
```

---

## Vigtige advarsler

| Påstand | Sandhed |
|---------|---------|
| VALID schema | ≠ secure |
| VALID schema | ≠ compliant |
| `draft` | ≠ security approved |
| `complete` | ≠ security approved |

**`complete` betyder kun**, at de obligatoriske arkitekturdeklarationer er udfyldt tilstrækkeligt til baseline-audit *intake*. Det er ikke en godkendelse.

Falske `implemented`-markeringer er værre end manglende metadata.

`application.baseline_version` betyder: *den baseline-version appen er vurderet imod*. Det betyder **ikke**, at appen automatisk opfylder alle controls.

---

## manifest_status

### `draft`
Under adoption. Må være delvist udfyldt. Gradual adoption er tilladt.

### `complete`
Kræver udfyldte top-level områder:

- `application`
- `entry_points`
- `authentication`
- `authorization`
- `data_stores`
- `personal_data_status`
- `personal_data` (array; må være tomt kun når status understøtter det)
- `data_subject_capabilities`
- `logging`
- `audit`
- `controls`

`processors` og `exceptions` forbliver valgfrie.

---

## personal_data_status

Løser tvetydigheden ved tom `personal_data: []`.

| Værdi | Betydning |
|-------|-----------|
| `none` | Appen erklærer, at den **ikke** behandler persondata. `personal_data` skal være tomt. |
| `inventoried` | Inventory er bevidst udført. Tom liste giver normalt kun mening, hvis der reelt ingen entries findes (typisk sammen med `none`; brug `none` når der ingen persondata er). |
| `incomplete` | Inventory er ikke færdig. **Kun tilladt** med `manifest_status: draft`. |

Ved `manifest_status: complete` må `personal_data_status` **ikke** være `incomplete`.

### legal_basis

Hvert `personal_data[]`-formål bør have et dokumenteret behandlingsgrundlag via det eksisterende string-enum-felt `legal_basis` (fx `legitimate_interest`, `contract`, `requires_review`). Feltet er **optional i schemaet**; manglende værdi giver aktuelt CLI-warning **PRIVACY-007** (ikke error). Kontrollen forventes senere at kunne blive strengere ved en bevidst baseline/schema-migration.

---

## Secret safety

`security.manifest.yaml` må **ALDRIG** indeholde:

- passwords
- tokens
- API keys
- private keys
- client secrets
- database connection strings
- session secrets
- webhook secrets

Manifestet må beskrive *hvor/hvordan* secrets håndteres (fx `authentication_source: webhook-signature`), men **aldrig** secret-værdien.

Der er **ingen** regex-baseret secret scanner i JSON Schema.

---

## data_stores vs processors

To inventories — forskellige roller:

| | `data_stores` | `processors` |
|--|---------------|--------------|
| Formål | Tekniske stores/sinks | Juridisk/organisatorisk tredjepartsbehandling |
| Eksempel | `email-provider` (hvor data teknisk sendes) | `resend` som databehandler |
| `approved` | n/a | Intern metadata — **ikke** DPA-garanti |
| `locations` | n/a | Kendte lande/regioner hvor processoren hoster/behandler data |

Samme system kan optræde begge steder med forskellige roller. Det er ikke to konkurrerende “sandheder”, men to perspektiver.

### processors.locations

`locations` er en **optional** liste af non-empty strings (fx `EU`, `USA`). Den beskriver kendte lande/regioner, hvor processoren behandler eller hoster persondata, til privacy/compliance-inventar.

Manglende `locations` på en processors-entry giver i denne baseline CLI-warning **PRIVACY-008** (ikke error). Feltet er dokumentation — **ikke** i sig selv en vurdering af lovligheden af en tredjelandsoverførsel.

---

## Entry points

`type` er den **tekniske kanal**:

`http` · `rpc` · `job` · `cli` · `webhook` · `event` · `other`

`access` er **hvem/hvad der må kalde**:

`public` · `authenticated` · `privileged` · `trusted_machine`

Et menneske er en caller (`access`), ikke en `type`.

---

## Duration-format (retention / audit)

Understøttet subset (ingen tidsdel):

```text
P30D  P90D  P6M  P1Y  P2Y  P1Y6M
```

Mønster: `P` + valgfrie `nY` `nM` `nW` `nD`. **Ikke** `PT12H`.

---

## JSON Schema vs CLI (Semantic validation)

**JSON Schema ejer struktur og lokale betingelser.**

**CLI ejer cross-reference og security/privacy semantics.**

### Semantic validation (CLI)

- `personal_data.storage` / `erasure.derived_copies` / `logging.store` / `audit.store` refererer til eksisterende `data_stores[].id`
- processor-referencer er konsistente med stores hvor relevant
- deklarerede control IDs findes i den angivne baseline-version
- `exception.control` findes i baseline
- `inherited` `source` er meningsfuld
- ingen duplicate logical identifiers
- `authorization.model=none` vs authenticated/privileged/resource-protected entry points
- øvrige inkonsistente auth/access-kombinationer
- `application.baseline_version` findes som udgivet baseline
- privacy inventory presence (`PRIVACY-002`…`005`) som defense-in-depth oven på schema-required felter
- manglende `legal_basis` → warning (`PRIVACY-007`; feltet er schema-optional)
- manglende processor `locations` → warning (`PRIVACY-008`; feltet er schema-optional)

**Ukendte control IDs er strukturelt VALID** i schemaet (bevidst). Det er CLI semantic validation at afvise dem (test case H).

Semantic checks er **manifest-dokumentationsvalidering** — ikke runtime GDPR (sletning, retention jobs, DPIA, DPA eller transfer-vurdering).

---

## Hvad manifestet IKKE er

- Ikke compliance-certifikat
- Ikke juridisk facit / erstatning for DPA/DPIA
- Ikke hemmelighedslager
- Ikke fuld rolle-/permission-katalog
- Ikke bevis for at et control virker

---

## Top-level nøgler

| Key | Formål |
|-----|--------|
| `schema_version` | Formatversion |
| `manifest_status` | `draft` / `complete` |
| `application` | Identitet + baseline_version |
| `entry_points` | Trust boundaries |
| `authentication` | Hvem ejer auth |
| `authorization` | Overordnet authz-model |
| `data_stores` | Tekniske stores/sinks |
| `personal_data_status` | Inventory-modenhed |
| `personal_data` | GDPR inventory |
| `data_subject_capabilities` | Rights support |
| `logging` | Loggepolitik |
| `audit` | Audit metadata |
| `processors` | Tredjepartsprocessorer |
| `controls` | Valgfrie/partielle declarations |
| `exceptions` | Eksplicitte undtagelser |

Hold `personal_data` opdateret ved schema-/feature-ændringer.

## Eksempel

Se [example.yaml](./example.yaml) (`manifest_status: complete`).

## Relateret

- Controls: [`../controls/controls.yaml`](../controls/controls.yaml)
- Klassifikation: [`../gdpr/data-classification.md`](../gdpr/data-classification.md)
- Baseline: [`../README.md`](../README.md)
