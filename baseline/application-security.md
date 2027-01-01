# Application Security

Kort overblik over generelle applikationssikkerhedsprincipper for Forbundos systemer.

## Principper

- Sikkerhed håndhæves i server/backend — aldrig alene i UI eller klient.
- Alle ikke-offentlige server entry points kræver verificeret caller identity.
- Eksterne inputs behandles som uonlidlige indtil de er valideret.
- Object/resource-level authorization verificeres server-side.
- Sessions, CSRF, fejlhåndtering og transport-kryptering er del af baseline-sikkerheden.
- Ved usikker tilstand i security-sensitive flows: fail closed.
- Kritiske adgangskontroller skal kunne regressionstestes, inkl. negative tests.

## Relevante controls

| Control | Emne |
|---------|------|
| [AUTH-001](../controls/controls.yaml) | Verified identity for non-public entry points |
| [AUTHZ-001](../controls/controls.yaml) | Server-side authorization |
| [AUTHZ-003](../controls/controls.yaml) | No trust in client-supplied authorization values |
| [AUTHZ-004](../controls/controls.yaml) | Object and resource-level authorization |
| [INPUT-001](../controls/controls.yaml) | Server-side input validation |
| [SECURE-002](../controls/controls.yaml) | Fail closed |
| [SESS-001](../controls/controls.yaml) | Secure session handling |
| [CSRF-001](../controls/controls.yaml) | CSRF protection |
| [NET-001](../controls/controls.yaml) | Encryption in transit |
| [ERR-001](../controls/controls.yaml) | Secure error handling |
| [TEST-001](../controls/controls.yaml) | Automated authorization tests |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
