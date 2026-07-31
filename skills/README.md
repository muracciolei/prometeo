# Skills di PROMETHEUS

Una **skill** è una guida operativa che l'agente legge quando il compito
corrisponde: una cartella con dentro un file `SKILL.md`. All'avvio di ogni
richiesta l'agente riceve l'elenco delle skills disponibili (nome +
descrizione) e, quando serve, legge il file completo con `read_file`.

## Formato

```
skills/
└── nome-skill/
    └── SKILL.md
```

`SKILL.md` inizia con un frontmatter YAML:

```markdown
---
name: nome-skill
description: Quando usarla e cosa fa, in una riga (è ciò che l'agente vede sempre).
---

Istruzioni passo-passo, esempi, script di supporto…
```

Il formato è **compatibile con le skills di Anthropic**
(<https://github.com/anthropics/skills>): puoi scaricare una cartella da quel
repository e copiarla qui — funziona così com'è, l'agente ne leggerà le
istruzioni. Valgono anche le skills scritte da te in qualsiasi lingua.

## Dove metterle

- **Qui** (`skills/` nella cartella del progetto o accanto all'exe): le tue
  skills personali. In caso di build pacchettizzata, la cartella va accanto
  a `PROMETHEUS.exe`.
- Le skills **di serie** viaggiano dentro l'app; a parità di nome vince la tua.
