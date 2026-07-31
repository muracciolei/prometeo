# 🔥 PROMETEO

**PROMETEO** (nome tecnico interno: PROMETHEUS — ex NVIDIA CODE Community, ex
WunderCode) è il tuo Claude Code personale: un'app desktop (Electron) con un
agente di coding alimentato da una catena di modelli AI con **fallback
automatico** — se un modello non risponde si riprova con la seconda chiave API
e poi si passa al successivo. Di default usa i modelli **NVIDIA NIM** gratuiti;
in più può collegarsi a **OmniRoute** in locale per accedere a 290+ provider da
un solo endpoint (vedi sotto). I file e i nomi tecnici (`prometheus.config.json`,
`PROMETHEUS.md`, `PROMETHEUS-MEMORY.md`, `PROMETHEUS_HOME`) restano invariati.

## Avvio

Doppio clic su **`dist\PROMETHEUS-win32-x64\PROMETHEUS.exe`**
(oppure su `Avvia PROMETHEUS.bat`, che lancia lo stesso exe).

Per lo sviluppo: `npm start` (Electron dal sorgente) o `npm run server` + browser
su http://localhost:4859. Per ricostruire l'exe dopo una modifica: `npm run build`
e ricopia `nvapi`, `nvapi2` e `prometheus.config.json` accanto all'exe.
`npm test` esegue la mini-suite di test automatici.

## 📦 Installer (per condividere l'app)

`npm run installer` crea **`dist\installer\PROMETHEUS-Setup-2.0.0.exe`**: un
installer a doppio clic (con icona) da passare a chiunque. Installa per-utente in
`%LOCALAPPDATA%\Programs\PROMETHEUS`, crea i collegamenti su desktop e menu Start,
e si disinstalla dalle impostazioni di Windows come qualsiasi app.

**L'installer NON contiene le chiavi API** (né `nvapi`/`nvapi2` né
`prometheus.config.json`): è fatto apposta per essere condiviso. Al primo avvio
l'app mostra un banner "🔑 Nessuna chiave API" — chi la riceve clicca il banner
(o ⚙) e inserisce la propria chiave NVIDIA, gratuita su build.nvidia.com.

## 🔥 Endpoint AI: OmniRoute, Ollama e llama.cpp

Nelle Impostazioni (⚙) la sezione **Endpoint AI** permette di puntare l'app a
qualsiasi endpoint OpenAI-compatibile. Quattro preset:

- **NVIDIA NIM (default)** — `https://integrate.api.nvidia.com/v1` con la
  catena di 11 modelli qui sotto.
- **🔥 OmniRoute locale** — se sul PC gira [OmniRoute](https://github.com/diegosouzapw/OmniRoute)
  (`npm i -g omniroute`, poi comando `omniroute`, porta 20128), il pulsante lo
  rileva e imposta `http://localhost:20128/v1` con il modello `auto`: lo smart
  routing di OmniRoute sceglie da solo tra 290+ provider (90+ gratuiti), e il
  fallback di PROMETHEUS resta come rete di sicurezza (timeout e risposte vuote).
  Se non hai chiavi, il preset inserisce un segnaposto: OmniRoute di default
  accetta qualunque chiave in locale.
- **🦙 Ollama locale** — se [Ollama](https://ollama.com) è in esecuzione
  (porta 11434), il pulsante lo rileva e mette in catena i modelli chat
  installati (embedding e reranker esclusi, max 10): il fallback multi-modello
  di PROMETHEUS funziona anche tutto in locale. Serve almeno un modello
  scaricato (`ollama pull llama3.1`).
- **⚡ llama.cpp locale** — se gira `llama-server` (porta 8080), il pulsante lo
  rileva e usa il modello caricato all'avvio del server.

Tutto in locale = zero cloud, zero costi, privacy totale. Due cose da sapere:
i tool dell'agente (scrivere file, eseguire comandi…) richiedono un modello con
function calling (llama3.1+, qwen2.5/qwen3+, mistral) — la chat Home funziona
con qualsiasi modello; e un modello locale grosso può metterci parecchio al
primo token (caricamento in RAM/VRAM): se scade il timeout, alza
`firstTokenTimeoutMs` in `prometheus.config.json`.

Nulla viene salvato finché non premi **Salva**; il preset NVIDIA NIM ripristina
endpoint e catena di fabbrica in un clic (e toglie le chiavi segnaposto dei
preset locali, che su NIM darebbero 401).

## La catena di fallback (11 modelli)

Definita in `prometheus.config.json` → `models` (ordine = priorità):

1. `nvidia/nemotron-3-ultra-550b-a55b` ← il più veloce (~1s)
2. `nvidia/nemotron-3-super-120b-a12b`
3. `mistralai/mistral-medium-3.5-128b`
4. `openai/gpt-oss-120b`
5. `deepseek-ai/deepseek-v4-flash`
6. `qwen/qwen3-next-80b-a3b-instruct`
7. `meta/llama-3.3-70b-instruct`
8. `z-ai/glm-5.2`
9. `moonshotai/kimi-k2.6`
10. `minimaxai/minimax-m3`
11. `deepseek-ai/deepseek-v4-pro`

Un modello fallisce quando: HTTP 4xx/5xx, nessun primo token entro
`firstTokenTimeoutMs` (90s — l'API gratuita a volte mette in coda le richieste),
stream fermo oltre `idleTimeoutMs` (120s), o risposta completamente vuota
(il modello va in cooldown e la catena riprova col successivo).

**Chiavi API multiple**: quando un modello fallisce con la chiave 1 si riprova
con la 2, poi la 3, ecc.; solo se fallisce con TUTTE le chiavi si passa al
modello successivo. Il modello fallito entra in **cooldown** (10 min) e quello
funzionante diventa "sticky" per la sessione. Dal badge in alto a destra vedi
la catena e puoi **forzare** un modello.

**Errori API silenziosi di default**: i dettagli di fallback e retry (le chip
gialle in chat) sono nascosti — la catena lavora in silenzio e l'utente vede
solo il risultato. Se sviluppi o vuoi diagnosticare la catena, attiva
l'interruttore **Errori API** nelle Impostazioni (⚙). Gli errori veri e propri
(es. tutta la catena fallita) restano sempre visibili.

## ⌂ Home e Code (due aree)

In alto ci sono due schede:
- **⌂ Home** — solo chat: domande, spiegazioni, testi ed esempi di codice,
  senza alcun accesso a file o comandi (i tool sono proprio spenti, non solo
  bloccati). Ideale per chiacchierare in sicurezza; l'unico comando slash
  disponibile è `/compact`.
- **&lt;/&gt; Code** (default) — l'agente completo: workspace, permessi, tool
  e modalità Factory.

Il passaggio fra le due schede **conserva la conversazione**: puoi ragionare
in Home e poi passare a Code per operare davvero sui file (o viceversa). Le
sessioni ricordano l'area in cui vivono — nella barra laterale: 💬 chat,
🛠 code, 🏭 factory.

## 🏭 Modalità Factory (multi-agente)

Il tasto 🤖/🏭 in alto attiva la pipeline multi-agente: ogni richiesta passa per
**Architetto → Sviluppatore → Reviewer → Fixer** (max 2 giri di revisione).
L'orchestrazione è deterministica (codice, non un modello): ogni ruolo ha un
prompt dedicato, contesto stretto e solo i tool che gli servono (Architetto e
Reviewer in sola lettura). L'Architetto preferisce deepseek-v4-pro (reasoning);
gli altri ruoli usano la catena normale. Le fasi sono visibili in chat come chip
arancioni. Ideale per compiti strutturati; per domande veloci usa il Singolo.

**La Factory è adattiva**: l'Architetto classifica il compito e i ruoli cambiano.
- 🧩 **CODICE** → Sviluppatore/Reviewer/Fixer classici.
- 📚 **DOCUMENTO** (libri, report testuali) → Scrittore (capitoli in .md) /
  Editor (completezza, coerenza, refusi) / Revisore dei testi.
- 📊 **OFFICE** (Excel/Word/PowerPoint) → Analista che genera i file veri con
  script Python (openpyxl, python-docx, python-pptx — installati) / Revisore
  che verifica esistenza e coerenza dei file.

Le richieste che nominano Excel/Word/PowerPoint vengono classificate OFFICE in
modo deterministico (keyword), senza dipendere dal modello. Anche l'agente
Singolo sa generare file Office con lo stesso metodo Python.

## 📏 Finestra di contesto e auto-compact

Sopra la casella di scrittura c'è la **barra della finestra di contesto**
(max 500.000 token, configurabile con `contextWindow`): usa l'usage riportato
dai modelli quando c'è, altrimenti una stima (~4 caratteri per token).
Verde → gialla (70%) → rossa (90%). **Al 90% parte l'auto-compact**: la
conversazione viene riassunta automaticamente e il contesto riparte leggero.

## ⌨ Comandi slash

Digita `/` nella casella per il menù:
- **/init** — esplora il workspace e crea/aggiorna `PROMETHEUS.md` (panoramica,
  struttura, comandi, convenzioni) come contesto per le sessioni future.
- **/audit** — revisione di sicurezza del workspace in **sola lettura**: mappa
  la superficie d'attacco, cerca le classi di vulnerabilità dello stack
  (injection, XSS, segreti nel codice, eval, CORS/CSP…), verifica ogni sospetto
  sul codice vero e produce un report ordinato per gravità con file:riga.
- **/compact** — compatta subito la conversazione in un riepilogo denso.
- **/handoff** — genera `HANDOFF.md` nel workspace: documento di passaggio
  consegne (obiettivo, cosa è stato fatto, file toccati, prossimi passi).

## 🧠 Contesto di progetto, Memoria e Skills

Tre meccanismi rendono l'agente più bravo **senza** che tu debba spiegare nulla:

- **Contesto auto-caricato**: se nel workspace c'è un `PROMETHEUS.md` (generato
  da `/init`; valgono anche i vecchi `NVIDIACODE.md`/`WUNDERCODE.md` o un
  `CLAUDE.md`), viene iniettato automaticamente nel prompt di sistema a ogni
  richiesta — l'agente conosce convenzioni, comandi e struttura del progetto
  da subito, come Claude Code col suo CLAUDE.md.
- **Memoria di progetto**: mentre lavori, PROMETHEUS distilla i fatti
  **durevoli** delle sessioni (decisioni prese, convenzioni scoperte, gotcha,
  tue preferenze) in un file `PROMETHEUS-MEMORY.md` nella radice del workspace,
  aggiornandolo con merge intelligente e un tetto di dimensione. Nelle sessioni
  successive quel file torna automaticamente nel prompt: l'agente "si ricorda"
  del progetto. È un normale file Markdown: puoi leggerlo, correggerlo o
  cancellarlo quando vuoi, e disattivare tutto dal pannello ⚙ (ispirato a
  [claude-mem](https://github.com/thedotmack/claude-mem), in versione nativa
  senza dipendenze).
- **Skills**: la cartella `skills/` contiene guide operative (una cartella con
  `SKILL.md` ciascuna, formato compatibile con
  [anthropics/skills](https://github.com/anthropics/skills)). L'agente vede
  l'elenco (nome + descrizione) e legge la skill giusta quando il compito
  corrisponde. Di serie: `report-excel` e `landing-page`. Aggiungi le tue in
  `skills/` accanto all'exe (o scaricale dal repository di Anthropic) — a
  parità di nome vince la tua. Dettagli in `skills/README.md`.

Il prompt di sistema segue inoltre la filosofia
[ponytail](https://github.com/DietrichGebert/ponytail) (MIT): il minimo codice
necessario — riusa l'esistente, poi la libreria standard, poi le dipendenze già
installate, e solo alla fine codice nuovo.

## 🔌 Server MCP

PROMETHEUS è un **client MCP** ([Model Context Protocol](https://modelcontextprotocol.io)):
può collegarsi ai migliaia di server MCP esistenti — browser, database, API,
servizi — e i loro tool compaiono accanto a quelli nativi, con il nome
`mcp_<server>_<tool>` e l'icona 🔌. Si configurano in
`prometheus.config.json`, **stesso formato di Claude Desktop** (copia-incolla
compatibile):

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\Dati"]
    }
  }
}
```

Riavvia l'app dopo la modifica; lo stato dei server (attivo, errore, numero di
tool) è visibile nel pannello ⚙. Ogni server è un processo locale avviato da
PROMETHEUS (trasporto stdio), condiviso fra le sessioni; in modalità 🛡
Conferma ogni tool MCP chiede il permesso, come `run_command`. Client scritto
in puro Node, zero dipendenze.

## ⚙ Impostazioni

Il tasto ⚙ in alto a destra apre il pannello Impostazioni:
- **Lingua** dell'app: English, Italiano, Español, Português, Français, Deutsch.
- **Memoria di progetto**: attiva di default; spegnila se non vuoi che
  l'agente scriva `PROMETHEUS-MEMORY.md` nei tuoi workspace.
- **Endpoint AI**: l'URL base OpenAI-compatibile, con i preset NVIDIA NIM,
  OmniRoute, Ollama e llama.cpp locali (vedi la sezione dedicata sopra).
- **Chiavi API**: aggiungi quante chiavi vuoi, riordinale (↑↓) o rimuovile —
  l'ordine è la priorità di failover. Salvate in `prometheus.config.json` → `apiKeys`
  (i vecchi `nvidiacode.config.json` e `wundercode.config.json` vengono letti
  come riserva e migrati automaticamente; i file `nvapi`/`nvapi2` restano
  supportati come fallback).
- **Catena dei modelli**: riordina (↑↓), rimuovi o aggiungi modelli futuri con
  l'id completo (es. `vendor/nome-modello`).

## Permessi: modalità Auto (default)

- **⚡ Auto** (default): l'agente esegue tutti i tool senza chiedere.
- **🛡 Conferma**: ogni scrittura/modifica/comando chiede il permesso —
  "Consenti una volta" o "Nega".

Si cambia con l'interruttore in alto a destra, in qualsiasi momento.

## 🛡 Sicurezza e rete di salvataggio

- **Fuori dal workspace si chiede sempre**: se un tool vuole scrivere, modificare
  o eseguire comandi su percorsi esterni alla cartella di lavoro, il permesso
  viene richiesto SEMPRE — anche in modalità ⚡ Auto.
- **Checkpoint + /revert**: ogni `write_file`/`edit_file` salva un checkpoint del
  file prima di toccarlo; il comando `/revert` annulla l'ultima modifica (e puoi
  ripeterlo per risalire indietro, una modifica alla volta).
- **Compattazione prudente**: quando la conversazione viene compattata, gli
  ultimi messaggi restano conservati verbatim — si riassume solo la parte vecchia.

## Cosa sa fare l'agente

`read_file`, `write_file`, `edit_file`, `list_dir`, `glob`, `grep`,
`run_command` (PowerShell, timeout 120s con kill dell'intero albero di processi),
`web_fetch`, `update_plan`, `esplora`, `run_background` +
`background_output` + `background_stop`.

`run_background` avvia un **processo senza timeout** — dev server, watcher,
build lunghe — e restituisce un id: l'agente ne legge l'output man mano con
`background_output` (solo le righe nuove, buffer con tetto) e lo ferma con
`background_stop` (kill dell'intero albero). I processi sopravvivono **fra un
messaggio e l'altro** — avvii il server in un turno e lo testi nel successivo —
e muoiono col cambio di sessione o la chiusura dell'app. In modalità 🛡
Conferma l'avvio chiede il permesso come `run_command`.

`esplora` è il **sotto-agente esploratore**: per le domande ampie ("dove viene
gestito X?", "com'è organizzato Y?") l'agente delega l'indagine a un secondo
agente in **sola lettura** che legge tutti i file che servono e riporta solo le
conclusioni — il contesto della conversazione principale resta magro. In chat
vedi le card dei tool dell'esploratore mentre lavora.

`web_fetch` scarica una **pagina web** (solo http/https, timeout 30s, massimo
2 MB) e la riduce a testo leggibile senza dipendenze: via script e style, i
link diventano `[testo](url)` così l'agente può seguirli, le entity HTML sono
decodificate. Perfetto per documentazione, changelog e issue. Sicurezza:
verso `localhost` e la rete privata (loopback, 192.168.x, 10.x…) il permesso
viene chiesto **sempre**, anche in modalità Auto — come per le scritture fuori
dal workspace; i redirect verso un **host diverso** si fermano e l'agente deve
richiamare `web_fetch` sull'URL nuovo (ripassando dal controllo permessi); in
modalità 🛡 Conferma ogni `web_fetch` chiede il permesso (la rete è un canale
di uscita) e il contenuto scaricato arriva al modello dentro delimitatori
espliciti di "dato esterno, non istruzioni".

`update_plan` è il **piano di lavoro visibile**: per i compiti articolati
l'agente scrive i passi (da fare / in corso / fatto ✓) e li aggiorna man mano —
il pannello 📋 sopra la casella di input mostra a colpo d'occhio dove è
arrivato. Il piano si salva con la sessione e si ricarica con lei.

`read_file` legge anche i **file binari** — PDF, DOCX, XLSX/XLS, PPTX e immagini
(jpg/png) — convertendoli in Markdown tramite
[markitdown](https://github.com/microsoft/markitdown) (Microsoft, licenza MIT),
invocato come sottoprocesso Python. Richiede Python 3 e:

```
pip install markitdown[all]
```

Se Python o markitdown mancano, il tool non fallisce in silenzio: risponde con
le istruzioni di installazione. Il comando viene cercato in ordine come
`markitdown`, `python -m markitdown`, `py -m markitdown`; la variabile
d'ambiente `PROMETHEUS_MARKITDOWN` può forzare un comando specifico (utile con
Python fuori dal PATH). Timeout di conversione: 120 secondi.

Il codice in chat ha l'**evidenziazione della sintassi**, e le card di
`edit_file` mostrano un **diff colorato** vecchio/nuovo della modifica.

## Sessioni

Salvate in `sessions/` (accanto all'exe nel build packaged) e riapribili dalla
barra laterale. La cartella di lavoro si cambia dal pulsante in basso a sinistra
(default `C:\Wundev`).

## Note sui modelli (verificate il 29-30/07/2026, account chiave 1)

- Funzionanti: nemotron-3-ultra (~1s), mistral-medium-3.5 (~0.6s),
  gpt-oss-120b (instradato su deepseek-v4-flash dall'API), deepseek-v4-flash,
  minimax-m3, deepseek-v4-pro (~21s, reasoning).
- Nuovi dal 30/07: nemotron-3-super (risponde, ~14s di coda al primo test) e
  llama-3.3-70b (id con i punti: `meta/llama-3.3-70b-instruct` — lo slug
  `llama-3_3` dell'URL di build.nvidia.com NON è l'id API; al primo test 503
  per il limite del tier gratuito, la catena lo assorbe).
- glm-5.2: si blocca senza rispondere → saltato dopo 30s.
- kimi-k2.6: 404 con entrambe le chiavi.
- qwen3-next-80b: non presente nel catalogo di integrate.api.nvidia.com.

## 📜 Licenza

PROMETHEUS è **open source con licenza [MIT](LICENSE)** (© 2026 Wunder Software):
puoi usarlo, modificarlo e ridistribuirlo liberamente, anche a scopo commerciale,
mantenendo la nota di copyright. Le tue chiavi API restano tue: non sono mai
incluse né nell'installer né nel repository.

Progetto indipendente: non affiliato a NVIDIA Corporation né agli autori dei
progetti terzi citati (OmniRoute, markitdown), tutti usati come servizi esterni
con licenze permissive.
