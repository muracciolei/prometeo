# Handoff — PROMETHEUS

> Documento di passaggio consegne. Aggiornato al **31/07/2026**, al termine della sessione di rebranding PROMETHEUS + integrazione OmniRoute. Sostituisce l'handoff del 30/07 (era "NVIDIA CODE Community"; copia nel backup pre-rebrand).

## Obiettivo

**PROMETHEUS** (ex NVIDIA CODE Community, ex WunderCode): app desktop Windows (Electron) equivalente a Claude Code, alimentata da una catena di modelli AI OpenAI-compatibile con fallback automatico su 11 modelli e più chiavi API. Default: **NVIDIA NIM** (`integrate.api.nvidia.com`); dal 31/07 la sezione **Endpoint AI** nel pannello ⚙ permette di puntare a qualsiasi endpoint OpenAI-compatibile, con preset "🔥 OmniRoute locale" (gateway MIT di terzi, porta 20128, modello `auto` = smart routing su 290+ provider).

## Cosa è stato fatto (sessione 31/07)

1. **Decisione Tauri: rinviata.** Analisi completa: solo ~60 righe sono Electron-specifiche (main.js 51 righe + preload.js 6 + 2 in app.js con fallback browser già presente), il 96% del peso distribuito (269 MB su 281) è il runtime Chromium. La migrazione Tauri+sidecar (1–2 settimane) resta possibile in qualsiasi momento allo stesso prezzo — non c'è debito che si accumula. Riscrittura Rust sconsigliata (4–8 settimane, rischio sugli invarianti sanitizeHistory/fallback/taskkill).
2. **Integrazione OmniRoute** (progetto MIT di diegosouzapw, clone in `C:\Users\softw\Documents\GitHub\OmniRoute` — NON assorbire codice): `baseUrl` esposto nel pannello ⚙ (era già supportato da `nvidia.js`), endpoint server-side `GET /api/omniroute` (ping a 127.0.0.1:20128/v1/models, timeout 2s — la CSP della UI consente solo fetch same-origin), preset che imposta endpoint + `models:['auto']` + chiave segnaposto `omniroute-local` se la lista chiavi è vuota; preset "NVIDIA NIM (default)" ripristina i default di fabbrica (inviati dal server in `get_settings` → `defaults`). Nulla persiste senza Salva. La catena di fallback client resta come rete di sicurezza (timeout/risposte vuote) anche dietro OmniRoute.
3. **Rename profondo → PROMETHEUS** (stesso schema del rename 30/07, retrocompatibilità totale): config `prometheus.config.json` (legacy `nvidiacode` → `wundercode` letti in quest'ordine e migrati al primo avvio — VERIFICATO: migrazione avvenuta con le 2 chiavi), env `PROMETHEUS_HOME` (legacy `NVIDIACODE_HOME`/`WUNDERCODE_HOME` onorati), `/init` genera `PROMETHEUS.md`, sessioni nuove `prm-` (vecchie `nvc-`/`wc-` caricano — VERIFICATO nel browser), globali UI `window.pmI18n`/`window.pmNative`, package.json v2.0.0 (`prometheus`, productName PROMETHEUS, appId com.wunder.prometheus, artifact `PROMETHEUS-Setup-…`), launcher `Avvia PROMETHEUS.bat`.
4. **Tema fiamma**: accent `#ff5f1f` (rosso-arancio) al posto del verde NVIDIA `#76b900`, in `ui/style.css` (`--accent`/`--ok`) e nella landing (le variabili si chiamano ancora `--green*` ma i valori sono fiamma). I colori del diff ora seguono la convenzione git (verde/rosso), scollegati dal brand. Logo nuovo: **fiamma a 13 triangoli** (12 corpo + scintilla in alto a destra, gradiente rosso→arancio→ambra, cuore chiaro alla base) nei 4 punti: `LOGO_SVG` (app.js), favicon+sidebar (index.html), `build/icon.ico` (rigenerato — script rasterizzatore puro-Node che disegna gli stessi 13 triangoli in ICO con PNG 16–256), landing page.
5. **i18n**: brand e nuove chiavi (`sEndpoint*`, `sPresetOmni/Nim`, `omniChecking/Found/NotFound`) in tutte e 6 le lingue; "Chiavi API NVIDIA" → "Chiavi API"; tagline "AI multi-modello · fallback automatico".
6. **Build 2.0.0 completate e verificate**: `dist\PROMETHEUS-win32-x64\PROMETHEUS.exe` (chiavi ricopiate accanto), installer `dist\installer\PROMETHEUS-Setup-2.0.0.exe` (78,6 MB, key-free), landing `dist\installer\Site\` aggiornata (brand, palette, logo, exe ricopiato, SHA-256 `9702BDDF…540B69` e dimensione aggiornati — verificata su porta 4870).
7. **Test**: suite ampliata (priorità config a 3 nomi, env legacy in 2 file separati) — 39 test verdi. UI verificata su 4859: titolo/logo/accent/pannello ⚙/preset OmniRoute (caso "non rilevato")/sessione legacy caricata.
8. **Backup pre-rebrand**: `C:\Wundev\PROMETHEUS_BACKUP_PRE_REBRAND\` (sorgenti senza node_modules/dist). Il progetto NON è sotto git.

## File toccati

`main.js`, `preload.js`, `package.json`, `Avvia PROMETHEUS.bat` (nuovo, vecchio .bat rimosso), `src/config.js`, `src/server.js`, `src/sessions.js`, `src/agent.js`, `src/factory.js`, `src/tools.js`, `ui/index.html`, `ui/app.js`, `ui/style.css`, `ui/i18n.js`, `build/icon.ico`, `test/config.test.js`, `test/config-legacy-home.test.js`, `test/config-legacy-home-nvidiacode.test.js` (nuovo), `README.md`, `CLAUDE.md`, `PROMETHEUS.md` (nuovo, ex NVIDIACODE.md), `dist/installer/Site/index.html`, `.claude/launch.json`.

## Stato attuale

- ✅ Tutto verde: 39 test, sintassi ok, server 4859 verificato, landing 4870 verificata, installer e exe 2.0.0 ricompilati.
- ⚠ L'exe packaged NON è stato smoke-testato con doppio clic (solo il server dev): al primo avvio verificare `/api/health` → `{"ok":true,"app":"PROMETHEUS"}` e che DATA_ROOT trovi `prometheus.config.json` accanto all'exe.
- ⚠ OmniRoute non è installato sulla macchina (rilevamento testato solo nel caso negativo). Per il caso positivo: `npm i -g omniroute` (Node 24.11 ok), `omniroute`, poi ⚙ → 🔥 OmniRoute locale → Salva.

## Prossimi passi suggeriti

1. Smoke test del packaged exe e dell'installer su una macchina pulita (SmartScreen, banner chiavi, migrazione config).
2. Test end-to-end con OmniRoute avviato (modello `auto`, tool calling attraverso il gateway).
3. Valutare markitdown (Microsoft, MIT, ha un server MCP) per leggere PDF/DOCX/XLSX nel tool `read_file` — richiede runtime Python.
4. Tauri: rivalutare solo se dimensione/RAM diventano una lamentela reale degli utenti.

## Note e vincoli

- OmniRoute è un progetto di TERZI (MIT): usarlo come servizio, non assorbirne il codice (TypeScript/Next.js, ~1,5 GB RAM sotto carico, filosofia opposta al plain-JS di PROMETHEUS).
- Restano validi tutti i gotcha di CLAUDE.md (timeout NIM, modelli morti in catena per design, split/join in edit_file, taskkill, reset buffer su fallback/key_retry).
