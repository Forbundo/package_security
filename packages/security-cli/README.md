# @forbundo/security-cli

Forbundos sikkerhedstjek som kommando. Installeres som udviklingspakke og kommer ikke med på den færdige side.

```bash
pnpm add -D https://github.com/Forbundo/package_security/releases/download/v0.1.1/forbundo-security-cli-0.1.1.tgz
```

Pakken hentes som en fil her fra GitHub og kræver ingen nøgle. En ny version får en ny adresse, så den skal skiftes i `package.json`.

| Kommando | Hvad den gør |
|---|---|
| `forbundo-security check` | Tjekker `security.manifest.yaml` mod skemaet og reglerne |
| `forbundo-security manifest validate` | Tjekker kun, at manifestet er udfyldt rigtigt |
| `forbundo-security scan` | Leder efter risikable mønstre i koden. `--changed` tager kun det, du har ændret, og `--staged` kun det, der er klar til commit |
| `forbundo-security ci` | Tjekker det, der er lagt i git. `--base <ref>` viser, hvad der er nyt |
| `forbundo-security precommit` | Tjekker det, der er klar til commit |
| `forbundo-security hooks install` | Kører `precommit` ved hvert commit. `status` og `uninstall` findes også |
| `forbundo-security claude sync` | Lægger reglerne i `.claude/rules/` |
| `forbundo-security cursor sync` | Lægger reglerne i `.cursor/rules/` |
| `forbundo-security baseline info` | Viser, hvilken version af reglerne der er med |

Næsten alle kan give JSON med `--json`. `sync` kan prøves med `--dry-run` og rører kun de filer, den selv har lavet.

## Hvad den stopper

Fejl i manifestet giver exit 1. Fund i koden er kun advarsler, for de skal vurderes af et menneske:

| Id | Hvad |
|---|---|
| `CODE-ERR-001` | En intern fejlbesked bliver måske sendt til den besøgende |
| `CODE-LOG-001` | Adgangskoder, nøgler eller personoplysninger bliver måske skrevet i loggen |
| `CODE-XSS-001` | `dangerouslySetInnerHTML` |
| `CODE-EXEC-001` | `eval`, `new Function` eller kald af andre programmer |

Den leder ikke efter hemmeligheder eller huller i pakker. Det gør `actions/scan`.

Manifestets felter står i [`manifest/README.md`](https://github.com/Forbundo/package_security/blob/main/manifest/README.md).
