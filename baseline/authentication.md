# Authentication

Kort overblik over autentifikation — hvordan systemer verificerer *hvem* en caller er.

## Principper

- Ikke-offentlige server entry points kræver verificeret caller identity (bruger, service eller job).
- Offentlig adgang skal være eksplicit designet som public.
- Privilegerede menneskelige konti skal bruge MFA, hvor identity-platformen understøtter det.
- Sessions skal beskyttes (cookies, rotation, CSRF for cookie-authenticated state changes).
- Machine/service callers (jobs, webhooks, interne services) skal have verificeret authenticity — ikke security-through-obscurity.
- Autentifikationsmateriale behandles som hemmeligheder.

## Credential attacks / AUTH-003

Credential stuffing, brute force og lignende controls oprettes **ikke** som generelt app-control i baseline 0.2.0.

Begrundelse: autentifikation er typisk en central platform capability. Sådanne controls placeres senere enten i identity-platformens egen baseline/profile, eller som conditional control for apps der faktisk ejer authentication endpoints.

## Relevante controls

| Control | Emne |
|---------|------|
| [AUTH-001](../controls/controls.yaml) | Verified identity for non-public entry points |
| [AUTH-002](../controls/controls.yaml) | MFA for privileged human accounts |
| [SESS-001](../controls/controls.yaml) | Secure session handling |
| [CSRF-001](../controls/controls.yaml) | CSRF protection |
| [SVC-001](../controls/controls.yaml) | Trusted machine and service callers |
| [API-001](../controls/controls.yaml) | Explicit access model for entry points |
| [LOG-001](../controls/controls.yaml) | No sensitive auth material in logs |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
