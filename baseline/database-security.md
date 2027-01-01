# Database Security

Kort overblik over databaseadgang og databeskyttelse i persistenslaget.

## Principper

- Applikationer bruger least-privilege database access.
- Databaseprivilegier er minimale for det konkrete formål.
- Persondata i databasen følger klassifikation, inventar, retention og sletning/anonymisering.

## Relevante controls

| Control | Emne |
|---------|------|
| [DB-001](../controls/controls.yaml) | Least-privilege database access |
| [DATA-001](../controls/controls.yaml) | Personal data classification |
| [DATA-004](../controls/controls.yaml) | Personal data inventory |
| [DATA-005](../controls/controls.yaml) | Deletion from active primary stores |
| [DATA-006](../controls/controls.yaml) | Derived data and anonymisation |

## Source of truth

**`controls/controls.yaml` er den normative source of truth.** Dette dokument er vejledende og udvider ikke kravene.
