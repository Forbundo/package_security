# Data Protection

Kort overblik over beskyttelse af persondata i applikationer.

## Principper

- Persondata klassificeres i det fælles format (PUBLIC, INTERNAL, PERSONAL, SENSITIVE_PERSONAL).
- Kun nødvendige persondata for dokumenterede formål indsamles.
- Hver app har et persondata-inventar med formål, retsgrundlag, storage, subject linkage, retention og deletion/anonymisation.
- Aktive/primære lagre understøtter sletning hvor retention og jura tillader det.
- Afledte kopier og anonymisering håndteres bevidst; backups er separat lifecycle.
- Stabil subject linkage muliggør senere håndtering på tværs af applikationer.
- Sensitive data transporteres krypteret over ikke-betroede netværk.

Se også `gdpr/` for privacy-relaterede emneoversigter.

## Relevante controls

| Control | Emne |
|---------|------|
| [DATA-001](../controls/controls.yaml) | Personal data classification |
| [DATA-002](../controls/controls.yaml) | Data minimisation |
| [DATA-003](../controls/controls.yaml) | Retention and deletion strategy |
| [DATA-004](../controls/controls.yaml) | Personal data inventory per application |
| [DATA-005](../controls/controls.yaml) | Deletion from active primary stores |
| [DATA-006](../controls/controls.yaml) | Derived data and anonymisation |
| [DATA-007](../controls/controls.yaml) | Stable data-subject linkage |
| [PRIVACY-001](../controls/controls.yaml) | Privacy documentation for new features |
| [NET-001](../controls/controls.yaml) | Encryption in transit |
| [LOG-001](../controls/controls.yaml) | No unnecessary personal data in logs |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
