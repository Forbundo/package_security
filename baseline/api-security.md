# API Security

Kort overblik over sikkerhed for server entry points (HTTP/RPC-lignende flader).

## Principper

- Hvert entry point har en eksplicit access model: public, authenticated user, privileged user eller trusted machine/service.
- Authorization håndhæves separat server-side, inkl. object/resource-level checks.
- Machine/service/job/webhook callers verificeres — ikke via obscurity.
- Misbrugsudsatte endpoints har en dokumenteret abuse-strategi hvor trusselsmodellen kræver det.
- Input valideres server-side; klientclaims stoles ikke på alene.
- Cookie-authenticated state-changing requests er CSRF-beskyttede.

## Relevante controls

| Control | Emne |
|---------|------|
| [API-001](../controls/controls.yaml) | Explicit access model for entry points |
| [API-002](../controls/controls.yaml) | Abuse controls |
| [AUTH-001](../controls/controls.yaml) | Verified identity for non-public entry points |
| [AUTHZ-001](../controls/controls.yaml) | Server-side authorization |
| [AUTHZ-003](../controls/controls.yaml) | No trust in client-supplied authorization values |
| [AUTHZ-004](../controls/controls.yaml) | Object and resource-level authorization |
| [SVC-001](../controls/controls.yaml) | Trusted machine and service callers |
| [CSRF-001](../controls/controls.yaml) | CSRF protection |
| [INPUT-001](../controls/controls.yaml) | Server-side input validation |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
