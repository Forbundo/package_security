# Data Classification

Fælles sikkerheds-/privacy-klassifikation for Forbundos applikationer.

Klassifikation styrer beskyttelse, adgang, logging og retention. Den afgør **ikke** i sig selv det juridiske behandlingsgrundlag (retsgrundlag dokumenteres separat, fx via PRIVACY-001 / DATA-004).

## Niveauer

| Niveau | Betydning | Eksempler |
|--------|-----------|-----------|
| **PUBLIC** | Offentligt tilgængelige eller tilsigtet offentlige data | Offentligt klubnavn, offentlig turneringskalender |
| **INTERNAL** | Interne drifts-/konfigurationsdata uden persondata | Feature flags, intern konfiguration uden PII |
| **PERSONAL** | Almindelige persondata | Navn, privat e-mail, telefonnummer, medlems-ID koblet til person |
| **SENSITIVE_PERSONAL** | Særlige kategorier og andre data hvor kompromittering har væsentlig konsekvens | Helbredsoplysninger, allergier; credentials/session-materiale; andre højkonsekvens-data |

## Security-sensitive vs. særlige kategorier

Credentials og session-materiale kan klassificeres som **SENSITIVE_PERSONAL** (eller håndteres som security-sensitive) fordi kompromittering har høj konsekvens — også når de juridisk **ikke** er "særlige kategorier af personoplysninger" efter GDPR art. 9.

Brug klassifikationen til beskyttelsesniveau; brug separat dokumentation til retsgrundlag og eventuel art. 9-vurdering.

## Relevante controls

| Control | Emne |
|---------|------|
| [DATA-001](../controls/controls.yaml) | Personal data classification |
| [DATA-004](../controls/controls.yaml) | Personal data inventory |
| [PRIVACY-001](../controls/controls.yaml) | Privacy documentation for new features |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument definerer klassifikationsniveauerne som baseline refererer til.
