# PROMETHEUS — Panoramica del progetto

**PROMETHEUS** (ex NVIDIA CODE Community) è un'app desktop Electron che replica l'esperienza di Claude Code, alimentata da una catena di modelli AI tramite API OpenAI-compatibile — di default i modelli **NVIDIA NIM**, opzionalmente il gateway **OmniRoute** in locale (290+ provider da un solo endpoint). Offre un agente di coding autonomo con una catena di 11 modelli in fallback automatico, una **modalità Factory multi-agente** (Architetto → Sviluppatore → Reviewer → Fixer) e supporto alla generazione di file Office via script Python.

## Struttura delle cartelle

```
PROMETHEUS/
├── main.js                  # Processo principale Electron (avvia server, crea finestra)
├── preload.js               # Ponte IPC sicuro fra UI e Electron (contextBridge → window.pmNative)
├── package.json             # Dipendenze, script npm (start, server, build, installer, test)
├── prometheus.config.json   # Configurazione: endpoint, modelli, API keys, timeout, lingua
├── README.md                # Documentazione completa dell'app
├── PROMETHEUS.md            # Questo file (contesto per sessioni future, generato da /init)
├── nvapi / nvapi2           # File legacy con chiavi API NVIDIA (retrocompatibilità)
├── ui/
│   ├── index.html           # Interfaccia web (Electron + browser)
│   ├── app.js               # Logica frontend (WebSocket, UI, sessioni, diff, highlight)
│   ├── style.css            # Stili (tema fiamma: rosso-arancio #ff5f1f su quasi-nero)
│   └── i18n.js              # Localizzazione (en/it/es/pt/fr/de) → window.pmI18n
├── src/
│   ├── server.js            # Server HTTP/WS Express: serve UI, gestisce connessioni e agenti
│   ├── agent.js             # Loop agentico: prompt di sistema, chiamate modello, loop tool
│   ├── factory.js           # Pipeline Factory multi-agente: Architetto/Sviluppatore/Reviewer/Fixer
│   ├── nvidia.js            # Client OpenAI-compatibile: streaming SSE, catena di fallback, cooldown
│   ├── tools.js             # Tool (read/write/edit, cmd, ecc.) + guardia workspace + checkpoint
│   ├── config.js            # Config: chiavi, modelli, default, DATA_ROOT, migrazione legacy
│   └── sessions.js          # Persistenza sessioni di chat: JSON in ./sessions/ (id prm-)
├── test/                    # Mini-suite node:test (npm test)
├── build/                   # icon.ico (logo fiamma di 13 triangoli)
├── sessions/                # Sessioni di chat salvate (una per sessione)
├── dist/                    # Build packaged (exe) + installer + Site (landing page)
└── node_modules/            # Dipendenze npm
```

## Tecnologie e dipendenze

| Riga | Tecnologia | Ruolo |
|------|-----------|-------|
| **Runtime** | **Electron 33** | Container desktop app (Chromium + Node.js) |
| **Backend** | **Node.js** (built-in `http`, `fs`, `path`, `child_process`) | Server HTTP/WS, file system, spawn processi |
| **Server** | **Express 4** | Serve UI statica + vendor routes + API /api/health + /api/omniroute |
| **Trasporto** | **ws** | WebSocket per comunicazione bidirezionale UI ↔ agente |
| **Modelli** | API OpenAI-compatibile (`baseUrl` configurabile) | Default NVIDIA NIM integrate.api.nvidia.com/v1; preset OmniRoute localhost:20128/v1 |
| **Markdown UI** | **Marked 15** + **dompurify 3** + **highlight.js** | Rendering sicuro del Markdown con sintassi evidenziata |
| **Office** | **openpyxl**, **python-docx**, **python-pptx** (Python) | Generazione file office via script Python con `run_command` |
| **Build** | **@electron/packager 20** + **electron-builder 26** | .exe standalone e installer NSIS per Windows x64 |

## Comandi

```bash
# Sviluppo: lanciare l'app da sorgente
npm start

# Avviare solo il server (UI in browser su http://localhost:4859)
npm run server

# Test automatici (node:test)
npm test

# Build del .exe standalone (output in dist/)
npm run build

# Installer NSIS condivisibile (output in dist/installer/)
npm run installer

# Partenza rapida (doppio clic sull'installazione)
dist\PROMETHEUS-win32-x64\PROMETHEUS.exe
# oppure
Avvia PROMETHEUS.bat
```

## Convenzioni e Note

- **Cartella di lavoro** predefinita: `C:\Wundev` (configurabile dal pulsante in basso a sinistra della UI).
- **Lingua**: italiano predefinito; supporta en/es/pt/fr/de. Cambia da Impostazioni (⚙).
- **Aree Home/Code**: la scheda ⌂ Home (in alto) è solo chat senza tool né workspace; &lt;/&gt; Code (default) è l'agente completo. Il passaggio conserva la conversazione.
- **Permessi**: la modalità Auto (default) esegue tutti i tool senza chiedere; i percorsi FUORI dal workspace chiedono sempre. `/revert` annulla l'ultima modifica (checkpoint automatici).
- **Factory** (🤖/🏭): pipeline Architetto → Sviluppatore/Scrittore/Analista → Reviewer → Fixer. L'Office (Excel/Word/PowerPoint) viene rilevato deterministicamente dalle parole chiave.
- **Comandi Slash**: `/init` crea/aggiorna PROMETHEUS.md, `/compact` compatta la conversazione, `/handoff` genera HANDOFF.md, `/revert` annulla l'ultima modifica.
- **API Key**: array `apiKeys` in `prometheus.config.json` (ordine = priorità di failover). Retrocompatibilità: `nvidiacode.config.json` e `wundercode.config.json` letti come riserva e migrati al nome nuovo; file `nvapi`/`nvapi2` ancora supportati.
- **Endpoint AI**: campo `baseUrl` in config, esposto nel pannello ⚙ con preset "🔥 OmniRoute locale" (rilevamento via `/api/omniroute`, modello `auto`) e "NVIDIA NIM (default)".
- **Catena di fallback (11 modelli)**: nemotron-3-ultra → nemotron-3-super → mistral-medium-3.5 → gpt-oss-120b → deepseek-v4-flash → qwen3-next → llama-3.3-70b → glm-5.2 → kimi-k2.6 → minimax-m3 → deepseek-v4-pro. Un modello in errore (HTTP 4xx/5xx, primo token >90s, stream fermo >120s o risposta vuota) entra in cooldown 10 minuti; si provano prima tutte le chiavi, poi il modello successivo.
- **Auto-compact**: al 90% della finestra di contesto (500K token stimati) la conversazione viene riassunta tenendo gli ultimi messaggi verbatim.
- **I file OFFICE vengono creati da script Python** eseguiti via `run_command` (es. `python crea_excel.py`). Le librerie sono pre-installate nell'ambiente Windows.
