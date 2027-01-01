# Operations

Kort overblik over drifts- og operationsrelaterede sikkerhedsprincipper.

## Principper

- Runtime-privilegier (inkl. database) følger least privilege.
- Security-sensitive fejl fail closed.
- Machine/service/job/webhook callers verificeres.
- Misbrugsudsatte flader har dokumenteret abuse-strategi hvor relevant.
- Sensitive data transporteres via TLS/sikre mekanismer over ikke-betroede netværk.
- Drift understøtter auditérbarhed uden at eksponere secrets.

## Relevante controls

| Control | Emne |
|---------|------|
| [DB-001](../controls/controls.yaml) | Least-privilege database access |
| [API-002](../controls/controls.yaml) | Abuse controls |
| [SVC-001](../controls/controls.yaml) | Trusted machine and service callers |
| [SECURE-002](../controls/controls.yaml) | Fail closed |
| [NET-001](../controls/controls.yaml) | Encryption in transit |
| [AUDIT-001](../controls/controls.yaml) | Audit logging |
| [SECRET-002](../controls/controls.yaml) | No secret exposure in logs/telemetry/responses |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
