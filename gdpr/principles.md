# GDPR Principles

Kort overblik over centrale GDPR-principper i forhold til applikationsdesign.

## Principper

- Lovlighed, fairness og gennemsigtighed.
- Formålsbegrænsning: data indsamles til dokumenterede formål med retsgrundlag hvor relevant.
- Dataminimering: kun nødvendige persondata.
- Opbevaringsbegrænsning: retention og sletning/anonymisering er planlagt.
- Integritet og fortrolighed understøttes af security baseline.
- En data subject request skal senere kunne håndteres på tværs af applikationer via inventar, subject linkage, kendte stores, deletion/anonymisation og retention. Central GDPR-service bygges ikke i denne baseline.

## Relevante controls

| Control | Emne |
|---------|------|
| [DATA-002](../controls/controls.yaml) | Data minimisation |
| [DATA-003](../controls/controls.yaml) | Retention and deletion strategy |
| [DATA-004](../controls/controls.yaml) | Personal data inventory |
| [DATA-007](../controls/controls.yaml) | Stable data-subject linkage |
| [PRIVACY-001](../controls/controls.yaml) | Privacy documentation for new features |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene. Det erstatter ikke juridisk rådgivning eller en formel DPIA.
