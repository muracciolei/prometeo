# Handoff — PROMETHEUS

> Documento di passaggio consegne. Aggiornato al **31/07/2026 (notte)**, dopo: rebranding PROMETHEUS, integrazione OmniRoute, markitdown, licenza MIT, contesto+skills+/audit e import delle skills ufficiali Anthropic. Sostituisce l'handoff del 30/07 (era "NVIDIA CODE Community"; copia nel backup pre-rebrand).

## Obiettivo

**PROMETHEUS** (ex NVIDIA CODE Community, ex WunderCode): app desktop Windows (Electron) equivalente a Claude Code, alimentata da una catena di modelli AI OpenAI-compatibile con fallback automatico su 11 modelli e più chiavi API. Default: **NVIDIA NIM** (`integrate.api.nvidia.com`); la sezione **Endpoint AI** nel pannello ⚙ permette di puntare a qualsiasi endpoint OpenAI-compatibile, con preset "🔥 OmniRoute locale" (gateway MIT di terzi, porta 20128, modello `auto` = smart routing su 290+ provider).

## Stato git (31/07 sera)

- Repository **inizializzato su `main`**, 7 commit da `ab0a148` (iniziale: rebrand + OmniRoute + markitdown) a `d991a66` (CLAUDE.md aggiornato); in mezzo: licenza MIT (`689a612`), contesto+skills+/audit (`8cc5070`), import skills Anthropic (`ef6f6fc`). **Nessun remote configurato: il push NON è stato fatto**, per scelta esplicita dell'utente.
- `.gitignore` blinda i segreti: `nvapi*`, tutte e tre le config (`prometheus`/`nvidiacode`/`wundercode.config.json`), `sessions/`, `node_modules/`, `dist/` — unica eccezione re-inclusa: `dist/installer/Site/index.html` (sorgente della landing, vive solo lì). Contenuti staged scansionati con pattern da chiave reale: puliti.
- `.gitattributes`: LF nel repo (`* text=auto`), `.bat` in CRLF, ico/png/exe binari.
- **Licenza MIT** (commit `689a612`, © 2026 Wunder Software): file `LICENSE`, campo `license` in package.json, sezione nel README. Il progetto è dichiaratamente open source: quando l'utente deciderà di pubblicare, `gh repo create PROMETHEUS --public --source . --push` (o `--private` se preferisce partire riservato).

## Cosa è stato fatto (sessione 31/07)

1. **Decisione Tauri: rinviata.** Solo ~60 righe sono Electron-specifiche (main.js 51 + preload.js 6 + 2 in app.js con fallback browser già presente); il 96% del peso distribuito (269 MB su 281) è il runtime Chromium. La migrazione Tauri+sidecar (1–2 settimane) resta possibile in qualsiasi momento allo stesso prezzo. Riscrittura Rust sconsigliata (4–8 settimane, rischio sugli invarianti sanitizeHistory/fallback/taskkill).
2. **Integrazione OmniRoute** (progetto MIT di diegosouzapw, clone in `C:\Users\softw\Documents\GitHub\OmniRoute` — NON assorbire codice): `baseUrl` esposto nel pannello ⚙, endpoint server-side `GET /api/omniroute` (ping a 127.0.0.1:20128/v1/models, timeout 2s — la CSP della UI consente solo fetch same-origin), preset che imposta endpoint + `models:['auto']` + chiave segnaposto `omniroute-local` se la lista chiavi è vuota; preset "NVIDIA NIM (default)" ripristina i default di fabbrica (inviati dal server in `get_settings` → `defaults`). Nulla persiste senza Salva. La catena di fallback client resta come rete di sicurezza (timeout/risposte vuote) anche dietro OmniRoute.
3. **Rename profondo → PROMETHEUS** (retrocompatibilità totale): config `prometheus.config.json` (legacy `nvidiacode` → `wundercode` letti in quest'ordine e migrati al primo avvio — VERIFICATO con le 2 chiavi), env `PROMETHEUS_HOME` (legacy onorate), `/init` genera `PROMETHEUS.md`, sessioni nuove `prm-` (vecchie `nvc-`/`wc-` caricano — VERIFICATO nel browser), globali UI `window.pmI18n`/`window.pmNative`, package.json v2.0.0, launcher `Avvia PROMETHEUS.bat`.
4. **Tema fiamma**: accent `#ff5f1f` al posto del verde NVIDIA `#76b900` (in `ui/style.css` e nella landing — lì le variabili si chiamano ancora `--green*` ma i valori sono fiamma). Diff in convenzione git (verde/rosso), scollegati dal brand. Logo: **fiamma a 13 triangoli** (12 corpo + scintilla, gradiente rosso→arancio→ambra, cuore chiaro alla base) nei 4 punti: `LOGO_SVG` (app.js), favicon+sidebar (index.html), `build/icon.ico`, landing. L'icona si rigenera con **`node build/gen-icon.js`** (rasterizzatore puro-Node, ora versionato nel repo).
5. **Lettura PDF/Office via markitdown** (fatta da una sessione parallela, inclusa nel commit): `read_file` in `src/tools.js` instrada `.pdf/.docx/.xlsx/.xls/.pptx/.jpg/.jpeg/.png` sulla CLI Python **markitdown** (Microsoft, MIT) come sottoprocesso — candidati in ordine `markitdown` → `python -m markitdown` → `py -m markitdown`, override per i test via env `PROMETHEUS_MARKITDOWN`, timeout 120s con `taskkill /T`, `PYTHONIOENCODING=utf-8` per gli accenti. Se Python/markitdown mancano: errore chiaro con `pip install markitdown[all]`. Zero dipendenze npm nuove; 3 test dedicati (deterministici, non richiedono Python).
6. **i18n**: brand e nuove chiavi (`sEndpoint*`, `sPresetOmni/Nim`, `omniChecking/Found/NotFound`) in tutte e 6 le lingue; "Chiavi API NVIDIA" → "Chiavi API"; tagline "AI multi-modello · fallback automatico".
7. **Build 2.0.0 completate e verificate**: `dist\PROMETHEUS-win32-x64\PROMETHEUS.exe` (chiavi ricopiate accanto), installer `dist\installer\PROMETHEUS-Setup-2.0.0.exe` (78,6 MB, key-free), landing `dist\installer\Site\` aggiornata (brand, palette, logo, exe ricopiato, SHA-256 `9702BDDF…540B69` — verificata su porta 4870). ⚠ Le build sono state fatte PRIMA dell'integrazione markitdown: per distribuirla serviranno `npm run build` / `npm run installer` di nuovo (e aggiornare SHA+dimensione nella landing).
8. **Test**: 42 verdi (`npm test`). UI verificata su 4859: titolo/logo/accent/pannello ⚙/preset OmniRoute (caso "non rilevato")/sessione legacy caricata.
9. **Backup pre-rebrand**: `C:\Wundev\PROMETHEUS_BACKUP_PRE_REBRAND\` (sorgenti senza node_modules/dist). La vecchia release 1.0.0 in `dist/` è stata lasciata come rete di sicurezza.

10. **Contesto, Skills, /audit e regola ponytail** (sviluppo post-rebrand, stessa giornata): nuovo `src/context.js` — il system prompt dell'agente carica automaticamente il file di contesto del workspace (`PROMETHEUS.md` → legacy → `CLAUDE.md`, tetto 8k) e il catalogo delle skills (cartelle con `SKILL.md`, formato compatibile anthropics/skills, cercate in `DATA_ROOT/skills` poi `APP_ROOT/skills`, l'utente vince sui nomi). Skills di serie: `report-excel`, `landing-page` (+ `skills/README.md`). Nuovo comando `/audit` (revisione sicurezza in sola lettura, report per gravità — ispirato a claude-code-security-review) nel menu slash con i18n ×6. Regola "minimo codice necessario" (da ponytail, MIT) nel system prompt. 11 test nuovi in `test/context.test.js` (suite a 53). Ruoli Factory e Home NON ricevono gli extras (hanno il loro promptText) — estensione futura possibile.
11. **Skills ufficiali Anthropic** (`ef6f6fc`): committate le 10 riusabili sotto **Apache-2.0** (algorithmic-art, canvas-design con 5,6 MB di font, claude-api col frontmatter appiattito, frontend-design, internal-comms, mcp-builder, skill-creator, slack-gif-creator, theme-factory, webapp-testing), ognuna con la sua `LICENSE.txt` + `skills/THIRD_PARTY_NOTICES.md`. Le **document skills** (`docx`/`pdf`/`pptx`/`xlsx`/`doc-coauthoring`) hanno licenza proprietaria Anthropic che VIETA la ridistribuzione: git-ignorate, si scaricano con `npm run skills:anthropic` (`build/scarica-skills-anthropic.js`) — già eseguito su questa macchina, quindi in locale ci sono tutte e 19. `brand-guidelines` e `web-artifacts-builder` (Apache ma specifiche di claude.ai) tenute fuori dal repo, scaricabili con lo stesso script. Il blocco contesto+skills nel prompt pesa ora ~3,6k token a richiesta: se serve snellire, troncare le description nel catalogo di `context.js`.

## File toccati

Tutto il repo (v. commit `ab0a148`): `main.js`, `preload.js`, `package.json`, `Avvia PROMETHEUS.bat`, `src/*` (config, server, sessions, agent, factory, tools, nvidia), `ui/*` (index, app, style, i18n), `build/icon.ico` + `build/gen-icon.js` (nuovo), `test/*` (config aggiornati, `config-legacy-home-nvidiacode.test.js` nuovo, test markitdown in tools.test.js), `README.md`, `CLAUDE.md`, `PROMETHEUS.md` (nuovo, ex NVIDIACODE.md), `HANDOFF.md`, `dist/installer/Site/index.html`, `.gitignore`, `.gitattributes`, `.claude/launch.json`.

## Stato attuale

- ✅ Tutto verde: 53 test, working tree pulito su `d991a66`, server 4859 verificato (menu `/audit` compreso), landing 4870 verificata.
- ⏳ Una sessione parallela sta aggiungendo la **memoria persistente per workspace** (stile claude-mem, versione nativa: distillazione in PROMETHEUS-MEMORY.md al persist/compact + caricamento via context.js + opzione in ⚙): quando finisce, verificare che non confligga con questi commit e committare il suo lavoro.
- ⚠ L'exe packaged NON è stato smoke-testato con doppio clic (solo il server dev): al primo avvio verificare `/api/health` → `{"ok":true,"app":"PROMETHEUS"}` e la migrazione config accanto all'exe.
- ⚠ OmniRoute non è installato sulla macchina (rilevamento testato solo nel caso negativo). Caso positivo: `npm i -g omniroute`, `omniroute`, poi ⚙ → 🔥 OmniRoute locale → Salva.
- ⚠ markitdown non è installato (i test coprono il fallback "assente"): per usarlo davvero, `pip install markitdown[all]`, poi provare un PDF vero con `read_file`.

## Prossimi passi suggeriti

1. Chiudere e committare la sessione **memoria persistente** (v. Stato attuale).
2. Push su GitHub quando l'utente lo chiede (`gh repo create PROMETHEUS --public --source . --push`) — licenza MIT già a posto.
3. Ricompilare exe + installer (ora indietro di: markitdown, contesto+skills+/audit, 10 skills Apache) e riallineare la landing (SHA-256 + dimensione + copia exe in `Site/`).
4. Smoke test del packaged exe e dell'installer su macchina pulita (SmartScreen, banner chiavi, migrazione config).
5. Test end-to-end con OmniRoute acceso, markitdown installato e una skill vera (es. chiedere un .docx → deve leggere skills/docx/SKILL.md).
6. Tauri: rivalutare solo se dimensione/RAM diventano una lamentela reale degli utenti.

## Note e vincoli

- OmniRoute è un progetto di TERZI (MIT): usarlo come servizio, non assorbirne il codice (TypeScript/Next.js, ~1,5 GB RAM sotto carico, filosofia opposta al plain-JS di PROMETHEUS). Lo stesso vale per markitdown: si invoca la CLI, non si importa nulla.
- Mai committare chiavi/config/sessioni: il `.gitignore` le copre, ma se nascono NUOVI nomi di file con segreti vanno aggiunti lì PRIMA del commit.
- Restano validi tutti i gotcha di CLAUDE.md (timeout NIM, modelli morti in catena per design, split/join in edit_file, taskkill, reset buffer su fallback/key_retry, `node --test` senza path).
