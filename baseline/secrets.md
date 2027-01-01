# Secrets

Kort overblik over håndtering af secrets, tokens og credentials.

## Principper

- Secrets gemmes aldrig i repositoryet.
- Secrets eksponeres ikke i logs, telemetry, error tracking eller responses.
- Secrets leveres via egnet secret management / runtime-konfiguration.

Skeln mellem SECRET-002 (secrets/credentials i sinks) og LOG-001 (authentication-materiale og unødvendige persondata i logs).

## Relevante controls

| Control | Emne |
|---------|------|
| [SECRET-001](../controls/controls.yaml) | No secrets in repository |
| [SECRET-002](../controls/controls.yaml) | No secret exposure in logs, telemetry or responses |
| [LOG-001](../controls/controls.yaml) | No sensitive auth material or unnecessary personal data in logs |
| [ERR-001](../controls/controls.yaml) | Secure error handling |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
