# Retention and Deletion

Kort overblik over opbevaring, sletning og anonymisering af persondata.

## Principper

- Persondata har en dokumenteret retention-/deletion-strategi.
- Aktive/primære lagre understøtter sletning, når retention og jura tillader det.
- Afledte kopier (caches, indexes, exports m.m.) er kendte; anonymisering eller anden lovlig håndtering er dokumenteret når hard delete ikke er passende.
- Backups er en særskilt lifecycle — baseline kræver ikke øjeblikkelig fysisk fjernelse fra immutable backups.
- På tværs af applikationer forudsætter senere request-håndtering inventar, subject linkage, kendte stores, deletion/anonymisation og retention.

## Relevante controls

| Control | Emne |
|---------|------|
| [DATA-003](../controls/controls.yaml) | Retention and deletion strategy |
| [DATA-005](../controls/controls.yaml) | Deletion from active primary stores |
| [DATA-006](../controls/controls.yaml) | Derived data and anonymisation |
| [DATA-007](../controls/controls.yaml) | Stable data-subject linkage |
| [PRIVACY-001](../controls/controls.yaml) | Privacy documentation for new features |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
