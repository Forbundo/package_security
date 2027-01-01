# Data Subject Rights

Kort overblik over understøttelse af registreredes rettigheder i systemdesign.

## Principper

- Hver app har persondata-inventar og stabil subject linkage.
- Systemer understøtter sletning fra aktive/primære lagre samt anonymisering/afledte kopier hvor relevant.
- En data subject request skal senere kunne håndteres på tværs af applikationer. Det kræver:
  - data inventory
  - stabil subject linkage
  - kendte data stores
  - deletion/anonymisation behavior
  - retention
- Central GDPR-orkestreringsservice bygges **ikke** endnu; baseline stiller arkitekturforudsætningerne.

## Relevante controls

| Control | Emne |
|---------|------|
| [DATA-004](../controls/controls.yaml) | Personal data inventory |
| [DATA-005](../controls/controls.yaml) | Deletion from active primary stores |
| [DATA-006](../controls/controls.yaml) | Derived data and anonymisation |
| [DATA-007](../controls/controls.yaml) | Stable data-subject linkage |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene. Det er ikke en komplet juridisk vejledning i GDPR-rettigheder.
