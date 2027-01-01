# Logging and Audit

Kort overblik over logging og audit-sporbarhed.

## Principper

- Logs må ikke indeholde passwords, sessions, authentication tokens eller unødvendige persondata.
- Secrets/credentials må ikke ende i logs, telemetry, error tracking eller responses.
- Privilegerede og sikkerhedskritiske handlinger audit-logges med actor, action, target, timestamp og outcome.
- Audit metadata må ikke selv ukontrolleret indeholde følsomme data.
- Fejlhåndtering må ikke lække stack traces, secrets eller unødvendige persondata til klienten.

## Relevante controls

| Control | Emne |
|---------|------|
| [LOG-001](../controls/controls.yaml) | No sensitive auth material or unnecessary personal data in logs |
| [SECRET-002](../controls/controls.yaml) | No secret exposure in logs, telemetry or responses |
| [AUDIT-001](../controls/controls.yaml) | Audit logging of privileged and security-critical actions |
| [ERR-001](../controls/controls.yaml) | Secure error handling |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
