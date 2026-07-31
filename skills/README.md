# Skills di PROMETHEUS

Una **skill** è una guida operativa che l'agente legge quando il compito
corrisponde: una cartella con dentro un file `SKILL.md`. All'avvio di ogni
richiesta l'agente riceve l'elenco delle skills disponibili (nome +
descrizione) e, quando serve, legge il file completo con `read_file`.

## Formato

```
skills/
└── nome-skill/
    └── SKILL.md    (+ eventuali script e file di supporto)
```

`SKILL.md` inizia con un frontmatter YAML:

```markdown
---
name: nome-skill
description: Quando usarla e cosa fa, in una riga (è ciò che l'agente vede sempre).
---

Istruzioni passo-passo, esempi, script di supporto…
```

Il formato è quello delle **skills di Anthropic**
(<https://github.com/anthropics/skills>): qualsiasi skill di quel repository
funziona così com'è.

## Skills incluse

**Di PROMETHEUS** (MIT, in italiano):

- `report-excel` — file Excel professionali con openpyxl
- `landing-page` — landing page moderne in un singolo HTML

**Ufficiali Anthropic** (licenza **Apache-2.0** — il testo completo resta nel
`LICENSE.txt` di ogni cartella; attribuzioni dei font in
`THIRD_PARTY_NOTICES.md`):

- `algorithmic-art` — arte generativa con p5.js
- `canvas-design` — poster e grafica in PNG/PDF (font inclusi)
- `claude-api` — riferimento per programmare contro l'API Claude/Anthropic
- `frontend-design` — qualità visiva per interfacce web
- `internal-comms` — comunicazioni interne (status, newsletter, FAQ)
- `mcp-builder` — costruire server MCP ben fatti
- `skill-creator` — creare e migliorare skills
- `slack-gif-creator` — GIF animate ottimizzate per Slack
- `theme-factory` — temi grafici pronti per pagine e slide
- `webapp-testing` — testare webapp locali con Playwright

## Le "document skills" (docx, pdf, pptx, xlsx)

Le skills documentali ufficiali hanno una **licenza proprietaria Anthropic**
che ne vieta la ridistribuzione: non possono stare in questo repository né
nell'installer. Scaricale in locale dal canale ufficiale con:

```
npm run skills:anthropic
```

Lo script clona `anthropics/skills` e copia in `skills/` tutte quelle mancanti
(comprese `docx`, `pdf`, `pptx`, `xlsx`, `doc-coauthoring`,
`brand-guidelines`, `web-artifacts-builder`), senza mai sovrascrivere le tue.
Quelle proprietarie restano git-ignorate: uso personale sulla tua macchina,
come previsto dai loro termini (v. `LICENSE.txt` nelle cartelle).

## Dove metterle

- **Qui** (`skills/` nella cartella del progetto o accanto all'exe): le tue
  skills personali. In caso di build pacchettizzata, la cartella va accanto
  a `PROMETHEUS.exe`.
- Le skills **di serie** viaggiano dentro l'app; a parità di nome vince la tua.
