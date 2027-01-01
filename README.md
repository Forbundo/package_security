# Forbundos sikkerhedspakker

Fælles sikkerhedsregler til forbundenes projekter: en kommando, man kan køre på sin egen computer, og to actions, GitHub kører ved hver ændring.

| Del | Hvad den gør | Hvornår den stopper |
|---|---|---|
| [`packages/security-cli`](packages/security-cli/README.md) | Kommandoen `forbundo-security`. Tjekker `security.manifest.yaml`, leder efter risikable mønstre i koden og lægger regler ind til Claude og Cursor | Fejl i manifestet |
| [`actions/check`](actions/check/README.md) | Kører det samme tjek på GitHub med sin egen indbyggede udgave | Fejl i manifestet, eller hvis det mangler |
| `actions/scan` | Leder efter hemmeligheder i koden (Gitleaks) og pakker med kendte huller (OSV) | En hemmelighed. Kendte huller giver en advarsel |

Et grønt tjek betyder kun, at tjekkene ikke fandt noget. Det er ikke et bevis for, at siden er sikker eller følger GDPR.

## I et projekt

```yaml
steps:
  - uses: actions/checkout@v5
    with:
      fetch-depth: 0
      persist-credentials: false
  # Før pakkerne hentes, så ingen fremmed kode kører først.
  - uses: Forbundo/package_security/actions/check@v0.1.2
    with:
      base-sha: ${{ github.event.pull_request.base.sha }}
  - uses: Forbundo/package_security/actions/scan@v0.1.2
```

Skal kendte huller også stoppe, så tilføj `known-vulnerabilities: fail` under `with` til `scan`.

`scan` gennemsøger kun det nye: de commits, der lige er sendt op, eller på en ny gren dem, der ikke er på hovedgrenen. En gammel hemmelighed stopper derfor ikke nye ændringer, men den bliver heller ikke fundet. Startes tjekket i hånden med `workflow_dispatch`, gennemsøger det hele historikken.

Brug altid en bestemt version, aldrig `@main`.

## Udvikling

```bash
npm run setup
npm run build
npm test
```

- `controls/controls.yaml` er de regler, der gælder. `baseline/` og `gdpr/` forklarer dem.
- `cursor/rules/` er kilden til reglerne for både Cursor og Claude.
- `actions/check/dist` og `actions/check/standard` bliver lavet af `npm run build` og skal med i git. Testen fejler, hvis de er forældede.
- Pakken og de to actions har samme version. `VERSION` er versionen på selve reglerne og følger ikke med.
- `actions/scan/test/secrets.sh` og `dependencies.sh` kræver Gitleaks og OSV-Scanner og køres på GitHub.

## Licens

MIT, se [`LICENSE`](LICENSE). Bygger på Volleyball Danmarks sikkerhedsstandard.
