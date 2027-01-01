# Privacy by Design

Kort overblik over privacy by design / by default i feature-udvikling.

## Principper

- Privacy indtænkes ved design — ikke efter release.
- Nye features med persondata dokumenterer purpose, legal basis/retsgrundlag hvor relevant, classification, access, retention og deletion/anonymisation.
- Dataminimering og nødvendighed vurderes før indsamling.
- Inventar og subject linkage opdateres, så data subject requests senere kan håndteres på tværs af applikationer (uden central GDPR-service endnu).

## Relevante controls

| Control | Emne |
|---------|------|
| [PRIVACY-001](../controls/controls.yaml) | Privacy documentation for new features |
| [DATA-001](../controls/controls.yaml) | Personal data classification |
| [DATA-002](../controls/controls.yaml) | Data minimisation |
| [DATA-003](../controls/controls.yaml) | Retention and deletion strategy |
| [DATA-004](../controls/controls.yaml) | Personal data inventory |
| [DATA-005](../controls/controls.yaml) | Deletion from active primary stores |
| [DATA-006](../controls/controls.yaml) | Derived data and anonymisation |
| [DATA-007](../controls/controls.yaml) | Stable data-subject linkage |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
