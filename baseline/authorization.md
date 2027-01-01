# Authorization

Kort overblik over autorisation — hvordan systemer afgør *hvad* en verificeret caller må.

## Principper

- Authorization håndhæves altid server-side; UI-kontrol er aldrig tilstrækkeligt alene.
- Default er deny; adgang kræver eksplicit tilladelse.
- Klientleverede authorization-relevante værdier (fx userId, organizationId, clubId, role, resourceId) er aldrig tilstrækkeligt bevis for adgang.
- Object/resource-level relationer (ejerskab, medlemskab, tenant) verificeres server-side for den konkrete resource.
- Authentication alene giver aldrig implicit resource-adgang.
- Kritiske authorization-regler dækkes af automatiske tests, inkl. negative tests.

## Relevante controls

| Control | Emne |
|---------|------|
| [AUTHZ-001](../controls/controls.yaml) | Server-side authorization |
| [AUTHZ-002](../controls/controls.yaml) | Deny-by-default |
| [AUTHZ-003](../controls/controls.yaml) | No trust in client-supplied authorization values |
| [AUTHZ-004](../controls/controls.yaml) | Object and resource-level authorization |
| [SECURE-002](../controls/controls.yaml) | Fail closed |
| [TEST-001](../controls/controls.yaml) | Automated authorization tests |
| [API-001](../controls/controls.yaml) | Explicit access model for entry points |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
