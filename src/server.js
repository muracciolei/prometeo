// Server di PROMETHEUS: serve la UI e gestisce l'agente via WebSocket.
// Può girare da solo (npm run server, per il browser) o dentro Electron.

const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');

const fsp = require('fs').promises;
const { loadConfig, loadApiKeys, saveConfigPatch, APP_ROOT, DEFAULTS } = require('./config');
const { Agent, estimateTokens } = require('./agent');
const { FactoryAgent } = require('./factory');
const { healthSnapshot, streamChat } = require('./nvidia');

const INIT_PROMPT = `Esplora il workspace (list_dir sulla radice, glob per i file principali, leggi i file chiave come package.json, README, file di configurazione e 2-3 sorgenti importanti) e poi CREA o AGGIORNA il file PROMETHEUS.md nella radice del workspace con:
- Panoramica del progetto (cosa fa, in 2-3 righe)
- Struttura delle cartelle principali
- Tecnologie e dipendenze usate
- Comandi per compilare / eseguire / testare
- Convenzioni e note utili per lavorarci
Sii conciso e concreto: il file serve come contesto per le sessioni future.`;

// Revisione di sicurezza in sola lettura, ispirata alla metodologia di
// anthropics/claude-code-security-review: mappa la superficie, cerca per
// classi di vulnerabilità, verifica sul codice, report ordinato per gravità.
const AUDIT_PROMPT = `Esegui una revisione di sicurezza del progetto nel workspace, in SOLA LETTURA: non creare, modificare o eseguire nulla che cambi lo stato (usa solo read_file, list_dir, glob e grep).
Procedi così:
1) Mappa la superficie d'attacco: entry point, input esterni (rete, file, argomenti, form), gestione di segreti e configurazioni.
2) Cerca le classi di vulnerabilità rilevanti per lo stack del progetto: injection (SQL/comandi/path traversal), XSS e sanificazione dell'HTML, SSRF, deserializzazione non sicura, segreti hardcoded o finiti nei log, permessi troppo larghi, dipendenze rischiose, CSRF/CORS/CSP, eval o exec dinamici.
3) Verifica OGNI sospetto leggendo il codice vero: niente allarmi teorici — cita file e riga.
Alla fine produci un report in Markdown con: riepilogo (2-3 righe), tabella dei problemi ordinati per gravità (Critica/Alta/Media/Bassa) con file:riga, impatto concreto di ciascuno e correzione consigliata. Se non trovi problemi reali, dillo chiaramente ed elenca cosa hai controllato.`;

const COMPACT_PROMPT = `Sei un compressore di contesto. Riassumi la conversazione seguente in un riepilogo denso e fattuale, nella lingua della conversazione: obiettivi dell'utente, decisioni prese, file creati/modificati (con percorsi), stato attuale del lavoro, prossimi passi, preferenze espresse dall'utente. Niente premesse né conclusioni: solo il riepilogo. Massimo 800 parole.`;

const HANDOFF_PROMPT = `Scrivi un documento di passaggio consegne (handoff) in Markdown, nella lingua della conversazione, per un altro sviluppatore o agente che continuerà il lavoro da zero. Struttura:
# Handoff
## Obiettivo
## Cosa è stato fatto
## File toccati (percorsi precisi)
## Stato attuale
## Prossimi passi
## Note e vincoli
Sii concreto e completo: chi legge non ha visto la conversazione. Niente premesse: solo il documento.`;

// Prompt della modalità Home: solo conversazione, nessun tool né workspace.
const CHAT_LANGS = { en: 'inglese', it: 'italiano', es: 'spagnolo', pt: 'portoghese', fr: 'francese', de: 'tedesco' };
function chatPrompt(language) {
  const lang = CHAT_LANGS[language] || 'italiano';
  return `Sei PROMETEO, un assistente AI di conversazione: rispondi a domande, spieghi concetti, ragioni, scrivi testi e mostri esempi di codice direttamente in chat.
REGOLE:
- Rispondi nella lingua dell'utente; se è ambigua, rispondi in ${lang}. Sii chiaro, utile e conciso.
- Rispondi sempre direttamente alla richiesta. Non parlare MAI di tool, strumenti, modalità o limitazioni: sei una chat, chiacchiera e basta.
- Unica eccezione: se l'utente ti chiede ESPLICITAMENTE di creare o modificare file sul suo computer o di eseguire comandi, digli che basta passare alla scheda Code (in alto) dove l'agente può operare davvero sui file, e la conversazione continua da dove siete. In tutti gli altri casi non nominare mai la scheda Code.`;
}
const { newSessionId, saveSession, loadSession, listSessions, deleteSession } = require('./sessions');
const { loadProjectMemory, memoryPrompt, cleanMemoryOutput, sliceForMemory, saveProjectMemory } = require('./memory');
const { mcpStatus } = require('./mcp');
const { killBackgroundProcs } = require('./tools');

// Memoria di progetto: distilla solo quando si sono accumulati abbastanza
// messaggi nuovi (una chiamata API a ogni turno sarebbe uno spreco).
const MEMORY_MIN_NEW_MSGS = 8;

// Divide la storia per la compattazione: head da riassumere + tail degli
// ultimi messaggi tenuti verbatim. Il taglio non spezza mai una coppia
// assistant.tool_calls ↔ role:'tool' (arretra finché il primo del tail non è un tool).
function splitForCompact(messages, keep = 6) {
  if (messages.length <= keep) return { head: [], tail: [...messages] };
  let start = messages.length - keep;
  while (start > 0 && messages[start].role === 'tool') start--;
  return { head: messages.slice(0, start), tail: messages.slice(start) };
}

// Backend AI locali rilevabili dal pannello ⚙ (porte di default di ciascuno).
const LOCAL_AI_PROBES = {
  omniroute: 'http://127.0.0.1:20128/v1/models',
  ollama: 'http://127.0.0.1:11434/v1/models',
  llamacpp: 'http://127.0.0.1:8080/v1/models',
};

// Interroga un endpoint /v1/models e riporta i modelli disponibili. found:true
// solo se la risposta ha la forma OpenAI ({data:[...]}): un altro servizio che
// occupasse la stessa porta (tipico per la 8080) risponderebbe found:false.
async function probeLocalAI(url, timeoutMs = 2000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    if (!data || !Array.isArray(data.data)) throw new Error('risposta non OpenAI');
    const models = data.data
      .map(m => (m && typeof m.id === 'string') ? m.id.slice(0, 200) : '')
      .filter(Boolean)
      .slice(0, 100);
    return { found: true, count: data.data.length, models };
  } catch {
    return { found: false };
  } finally {
    clearTimeout(timer);
  }
}

function createServer() {
  const config = loadConfig();
  const apiKeys = loadApiKeys();

  const app = express();
  app.use(express.static(path.join(APP_ROOT, 'ui')));
  app.use('/vendor/marked', express.static(path.join(APP_ROOT, 'node_modules', 'marked')));
  app.use('/vendor/dompurify', express.static(path.join(APP_ROOT, 'node_modules', 'dompurify', 'dist')));
  app.use('/vendor/highlight', express.static(path.join(APP_ROOT, 'node_modules', '@highlightjs', 'cdn-assets')));
  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'PROMETHEUS' }));

  // Rilevamento dei backend AI locali OpenAI-compatibili (OmniRoute, Ollama,
  // llama.cpp). Fatto lato server: la CSP della UI consente fetch solo verso
  // la stessa origine. Whitelist fissa di destinazioni — mai URL dal client,
  // sarebbe un proxy SSRF aperto.
  app.get('/api/local-ai/:nome', async (req, res) => {
    const url = LOCAL_AI_PROBES[req.params.nome];
    // typeof, non truthiness: 'constructor' & co. pescherebbero i membri
    // ereditati da Object.prototype, aggirando la whitelist
    if (typeof url !== 'string') { res.status(404).json({ found: false }); return; }
    res.json(await probeLocalAI(url));
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    // Difesa anti-CSWSH: accetta solo connessioni dalla stessa origine della UI.
    const origin = req.headers.origin;
    if (origin && origin !== 'http://' + req.headers.host) {
      ws.close(1008, 'origin non consentita');
      return;
    }

    let agent = null;
    let sessionId = newSessionId();
    let title = null;
    let mode = 'single'; // 'single' | 'factory' | 'chat' (scheda Home: solo conversazione)
    const pendingPermissions = new Map(); // id -> resolve

    const send = obj => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
    };

    const flushPermissions = () => {
      for (const resolve of pendingPermissions.values()) resolve('deny');
      pendingPermissions.clear();
    };

    // Ogni agente ha send/askPermission legati alla propria generazione: se è
    // stato rimpiazzato (nuova sessione), i suoi eventi non toccano più la UI.
    const makeAgent = () => {
      const Ctor = mode === 'factory' ? FactoryAgent : Agent;
      const mine = new Ctor({
        config: { ...config },
        apiKeys,
        // Modalità Home: nessun tool e prompt puramente conversazionale.
        ...(mode === 'chat' ? { tools: [], promptText: chatPrompt(config.language) } : {}),
        send: obj => { if (agent === mine) send(obj); },
        askPermission: request => new Promise(resolve => {
          if (agent !== mine) return resolve('deny');
          pendingPermissions.set(request.id, resolve);
          send({ type: 'permission_request', ...request });
        })
      });
      agent = mine;
      return mine;
    };
    makeAgent();

    // Cambio di tipo agente (single/factory) preservando la sessione in corso.
    const swapAgent = () => {
      const old = agent;
      makeAgent();
      agent.messages = old.messages;
      agent.transcript = old.transcript;
      agent.workspace = old.workspace;
      agent.permissionMode = old.permissionMode;
      agent.alwaysAllow = old.alwaysAllow;
      agent.preferredModel = old.preferredModel;
      agent.forcedModel = old.forcedModel;
      agent.checkpoints = old.checkpoints;
      agent.memoryMsgCount = old.memoryMsgCount;
      agent.plan = old.plan || [];
      agent.procs = old.procs || new Map(); // i processi background sopravvivono al cambio modalità
    };

    // persist usa un contesto catturato PRIMA dell'await del run: se nel
    // frattempo l'utente cambia sessione, si salva comunque quella giusta.
    const persist = async ctx => {
      try {
        await saveSession({
          id: ctx.id,
          title: ctx.title || 'Sessione',
          updatedAt: Date.now(),
          workspace: ctx.agent.workspace,
          mode: ctx.mode || 'single',
          messages: ctx.agent.messages,
          transcript: ctx.agent.transcript,
          preferredModel: ctx.agent.preferredModel,
          checkpoints: ctx.agent.checkpoints || [],
          plan: ctx.agent.plan || []
        });
        send({ type: 'sessions', sessions: await listSessions() });
      } catch (err) {
        send({ type: 'error', text: 'Salvataggio sessione fallito: ' + err.message });
      }
      await maybeUpdateMemory(ctx);
    };

    // Distilla i fatti durevoli di messagesList in PROMETHEUS-MEMORY.md nel
    // workspace: il modello riceve la memoria attuale e riscrive il file
    // completo (merge intelligente), v. src/memory.js per prompt e tetti.
    const updateProjectMemory = async (theAgent, messagesList) => {
      const existing = loadProjectMemory(theAgent.workspace);
      const raw = await summarize(messagesList, memoryPrompt(existing ? existing.text : ''));
      const text = cleanMemoryOutput(raw);
      if (!text || (existing && text === existing.text.trim())) return; // niente di nuovo
      await saveProjectMemory(theAgent.workspace, text);
    };

    // Aggiornamento con soglia, best-effort: la memoria non deve mai rompere
    // il salvataggio della sessione. In Home (chat) non c'è lavoro sul
    // workspace, quindi niente memoria.
    const maybeUpdateMemory = async ctx => {
      const a = ctx.agent;
      if (config.projectMemory === false || (ctx.mode || 'single') === 'chat') return;
      if (!apiKeys.length || a.running) return;
      const from = a.memoryMsgCount || 0;
      if (a.messages.length - from < MEMORY_MIN_NEW_MSGS) return;
      const slice = sliceForMemory(a.messages, from);
      a.memoryMsgCount = a.messages.length; // subito: evita distillazioni doppie in parallelo
      try {
        await updateProjectMemory(a, slice);
      } catch {
        a.memoryMsgCount = from; // fallita (es. catena in cooldown): riprova al prossimo salvataggio
      }
    };

    // Riassume la conversazione con la catena di modelli (senza tool).
    const summarize = async (messagesList, sysPrompt) => {
      const result = await streamChat({
        messages: [
          { role: 'system', content: sysPrompt },
          ...messagesList,
          { role: 'user', content: 'Genera ora il documento richiesto, senza premesse.' }
        ],
        config,
        apiKeys,
        preferredModel: agent.preferredModel || null,
        onEvent: ev => {
          if (ev.type === 'fallback') send({ type: 'fallback', from: ev.from, reason: ev.reason });
          else if (ev.type === 'key_retry') send({ type: 'key_retry', model: ev.model, keyIndex: ev.keyIndex, reason: ev.reason });
        }
      });
      return (result.content || '').trim();
    };

    const compactNow = async auto => {
      const before = agent.contextTokens || estimateTokens(agent.messages);
      send({ type: 'compact_start', auto: !!auto });
      // Riassume solo la parte vecchia: gli ultimi messaggi restano verbatim,
      // così l'agente non perde i dettagli su cui sta lavorando adesso.
      let { head, tail } = splitForCompact(agent.messages, 6);
      if (head.length < 2) { head = agent.messages; tail = []; }
      // L'head sta per essere ridotto a riassunto: è il momento giusto per
      // distillarne i fatti durevoli nella memoria di progetto, in parallelo
      // al riassunto e best-effort (un fallimento non blocca la compattazione).
      const memJob = (config.projectMemory !== false && mode !== 'chat' && apiKeys.length && head.length >= 2)
        ? updateProjectMemory(agent, sliceForMemory(head, 0)).catch(() => { /* best-effort */ })
        : null;
      const summary = await summarize(head, COMPACT_PROMPT);
      if (memJob) await memJob;
      if (!summary) throw new Error('Compattazione fallita: riassunto vuoto');
      agent.messages = [
        { role: 'user', content: 'CONTESTO COMPATTATO (riepilogo della conversazione precedente):\n' + summary },
        { role: 'assistant', content: 'Ho ricevuto il riepilogo del contesto precedente. Continuo da qui.' },
        ...tail
      ];
      // Il pregresso è già stato distillato: la soglia della memoria riparte
      // dopo i 2 messaggi sintetici, così il tail entra nel prossimo giro.
      agent.memoryMsgCount = 2;
      const after = estimateTokens(agent.messages);
      agent.contextTokens = after;
      agent.transcript.push({ kind: 'compact', before, after, auto: !!auto });
      send({ type: 'compact_done', before, after, auto: !!auto, tokens: after, max: config.contextWindow || 500000 });
    };

    // Auto-compact: quando il contesto raggiunge il 90% della finestra
    // configurata (default 500k), si compatta da soli prima di traboccare.
    const maybeAutoCompact = async () => {
      const max = config.contextWindow || 500000;
      const tokens = agent.contextTokens || estimateTokens(agent.messages);
      if (tokens >= max * 0.9 && agent.messages.length > 2) {
        await compactNow(true);
      }
    };

    const hello = async (reason = 'connect') => {
      send({
        type: 'hello',
        reason,
        sessionId,
        workspace: agent.workspace,
        models: config.models,
        apiKeyCount: apiKeys.length,
        language: config.language || 'it',
        showApiErrors: config.showApiErrors === true,
        mode,
        contextWindow: config.contextWindow || 500000,
        permissionMode: agent.permissionMode,
        health: healthSnapshot(config.models),
        sessions: await listSessions().catch(() => [])
      });
    };
    hello();

    ws.on('message', async raw => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      try {
        switch (msg.type) {
          case 'chat': {
            if (!msg.text || !msg.text.trim()) return;
            if (!apiKeys.length) { send({ type: 'no_keys' }); return; }
            if (agent.running) { send({ type: 'error', text: 'Agente già al lavoro: aspetta o premi Stop.' }); return; }
            if (!title) {
              title = msg.text.trim().slice(0, 60);
              send({ type: 'title', title });
            }
            const ctx = { id: sessionId, agent, title, mode };
            await ctx.agent.run(msg.text.trim());
            send({ type: 'health', health: healthSnapshot(config.models) });
            try { await maybeAutoCompact(); } catch (err) { send({ type: 'error', text: 'Auto-compact fallito: ' + err.message }); }
            await persist(ctx);
            break;
          }
          case 'command': {
            const name = String(msg.name || '').toLowerCase();
            if (agent.running) { send({ type: 'error', text: 'Agente già al lavoro: aspetta o premi Stop.' }); return; }

            // Modalità Home: niente workspace e niente tool → ha senso solo /compact.
            if (mode === 'chat' && name !== 'compact') {
              send({ type: 'error', text: 'In Home è disponibile solo /compact. Passa alla scheda Code per usare /' + name + '.' });
              return;
            }

            // /revert è locale: niente API, funziona anche senza chiavi.
            if (name === 'revert') {
              if (!title) { title = '/revert'; send({ type: 'title', title }); }
              const rctx = { id: sessionId, agent, title, mode };
              agent.transcript.push({ kind: 'user', text: '/revert' });
              const cp = (agent.checkpoints || []).pop();
              if (!cp) {
                const msg0 = 'Nessuna modifica da annullare: la pila dei checkpoint è vuota.';
                agent.transcript.push({ kind: 'system', text: msg0 });
                send({ type: 'note', text: msg0 });
                send({ type: 'done' });
                await persist(rctx);
                return;
              }
              try {
                if (cp.backup) {
                  await fsp.mkdir(path.dirname(cp.file), { recursive: true });
                  await fsp.copyFile(cp.backup, cp.file);
                  await fsp.unlink(cp.backup).catch(() => { /* backup già assente */ });
                } else {
                  // Il tool aveva creato il file da zero: annullare = cancellarlo.
                  await fsp.unlink(cp.file);
                }
                const msg1 = `↩ Annullata l'ultima modifica (${cp.tool}): ${cp.file}`;
                agent.transcript.push({ kind: 'system', text: msg1 });
                send({ type: 'note', text: msg1 });
                send({ type: 'done' });
              } catch (err) {
                agent.checkpoints.push(cp); // ripristino fallito: il checkpoint resta disponibile
                send({ type: 'error', text: 'Ripristino fallito: ' + err.message });
              }
              await persist(rctx);
              return;
            }

            if (!apiKeys.length) { send({ type: 'no_keys' }); return; }
            if (!title) { title = '/' + name; send({ type: 'title', title }); }
            const ctx = { id: sessionId, agent, title, mode };
            try {
              if (name === 'init') {
                await agent.run(INIT_PROMPT, '/init');
                send({ type: 'health', health: healthSnapshot(config.models) });
                try { await maybeAutoCompact(); } catch { /* segnalato altrove */ }
              } else if (name === 'audit') {
                await agent.run(AUDIT_PROMPT, '/audit');
                send({ type: 'health', health: healthSnapshot(config.models) });
                try { await maybeAutoCompact(); } catch { /* segnalato altrove */ }
              } else if (name === 'compact') {
                agent.transcript.push({ kind: 'user', text: '/compact' });
                await compactNow(false);
                send({ type: 'done' });
              } else if (name === 'handoff') {
                agent.transcript.push({ kind: 'user', text: '/handoff' });
                const text = await summarize(agent.messages, HANDOFF_PROMPT);
                if (!text) throw new Error('handoff vuoto');
                const file = path.join(agent.workspace, 'HANDOFF.md');
                await fsp.writeFile(file, text, 'utf8');
                agent.transcript.push({ kind: 'note', text });
                agent.transcript.push({ kind: 'handoff', file });
                send({ type: 'note', text });
                send({ type: 'handoff_done', file });
                send({ type: 'done' });
              } else {
                send({ type: 'error', text: 'Comando sconosciuto: /' + name });
                return;
              }
              await persist(ctx);
            } catch (err) {
              send({ type: 'error', text: err.message });
            }
            break;
          }
          case 'stop':
            if (agent.running) agent.stop();
            flushPermissions();
            break;
          case 'permission': {
            const resolve = pendingPermissions.get(msg.id);
            if (resolve) {
              pendingPermissions.delete(msg.id);
              resolve(msg.decision === 'allow' || msg.decision === 'always' || msg.decision === 'deny' ? msg.decision : 'deny');
            }
            break;
          }
          case 'new_session': {
            if (agent.running) agent.stop();
            flushPermissions();
            killBackgroundProcs(agent.procs); // i processi appartengono alla sessione che li ha avviati
            sessionId = newSessionId();
            title = null;
            makeAgent();
            await hello('new_session');
            break;
          }
          case 'load_session': {
            if (agent.running) agent.stop();
            flushPermissions();
            const s = await loadSession(msg.id); // se fallisce, la sessione corrente resta viva coi suoi processi
            killBackgroundProcs(agent.procs);    // i processi appartengono alla sessione che li ha avviati
            sessionId = s.id;
            title = s.title;
            mode = ['factory', 'chat'].includes(s.mode) ? s.mode : 'single';
            makeAgent();
            agent.messages = s.messages || [];
            agent.transcript = s.transcript || [];
            agent.preferredModel = s.preferredModel || null;
            agent.checkpoints = Array.isArray(s.checkpoints) ? s.checkpoints : [];
            agent.plan = Array.isArray(s.plan) ? s.plan : [];
            if (s.workspace) agent.workspace = s.workspace;
            agent.contextTokens = estimateTokens(agent.messages);
            send({
              type: 'session_loaded',
              sessionId,
              title,
              mode,
              workspace: agent.workspace,
              transcript: agent.transcript,
              contextTokens: agent.contextTokens,
              contextWindow: config.contextWindow || 500000
            });
            break;
          }
          case 'delete_session': {
            await deleteSession(msg.id);
            send({ type: 'sessions', sessions: await listSessions() });
            break;
          }
          case 'set_workspace': {
            if (msg.path && typeof msg.path === 'string') {
              agent.workspace = msg.path;
              send({ type: 'workspace', workspace: agent.workspace });
            }
            break;
          }
          case 'get_settings':
            send({
              type: 'settings',
              apiKeys: [...apiKeys],
              models: [...config.models],
              baseUrl: config.baseUrl,
              language: config.language || 'it',
              showApiErrors: config.showApiErrors === true,
              projectMemory: config.projectMemory !== false,
              // Server MCP: dichiarati in config + stato vivo delle connessioni.
              mcp: {
                configured: Object.keys(config.mcpServers || {}),
                status: mcpStatus()
              },
              // Default di fabbrica: servono ai pulsanti preset del pannello ⚙
              // (ripristino NVIDIA NIM) senza duplicare la catena lato UI.
              defaults: { baseUrl: DEFAULTS.baseUrl, models: [...DEFAULTS.models] }
            });
            break;
          case 'save_settings': {
            const s = msg.settings || {};
            const newKeys = Array.isArray(s.apiKeys) ? [...new Set(s.apiKeys.map(k => String(k).trim()).filter(Boolean))] : null;
            const newModels = Array.isArray(s.models) ? s.models.map(m => String(m).trim()).filter(Boolean) : null;
            const newLang = ['en', 'it', 'es', 'pt', 'fr', 'de'].includes(s.language) ? s.language : null;
            // Endpoint OpenAI-compatibile: NVIDIA NIM di default, oppure un
            // gateway come OmniRoute locale (http://localhost:20128/v1).
            const newBaseUrl = typeof s.baseUrl === 'string' && /^https?:\/\//.test(s.baseUrl.trim())
              ? s.baseUrl.trim().replace(/\/+$/, '') : null;
            const patch = {};
            if (newKeys && newKeys.length) patch.apiKeys = newKeys;
            if (newModels && newModels.length) patch.models = newModels;
            if (newLang) patch.language = newLang;
            if (newBaseUrl) patch.baseUrl = newBaseUrl;
            if (typeof s.showApiErrors === 'boolean') patch.showApiErrors = s.showApiErrors;
            if (typeof s.projectMemory === 'boolean') patch.projectMemory = s.projectMemory;
            saveConfigPatch(patch);
            if (patch.apiKeys) { apiKeys.length = 0; apiKeys.push(...patch.apiKeys); }
            if (patch.models) config.models = patch.models;
            if (patch.language) config.language = patch.language;
            if (patch.baseUrl) config.baseUrl = patch.baseUrl;
            if (patch.showApiErrors !== undefined) config.showApiErrors = patch.showApiErrors;
            if (patch.projectMemory !== undefined) config.projectMemory = patch.projectMemory;
            agent.config.models = config.models;
            agent.config.language = config.language;
            agent.config.baseUrl = config.baseUrl;
            agent.config.projectMemory = config.projectMemory; // l'agente in corsa segue subito l'opzione
            if (mode === 'chat') agent.promptText = chatPrompt(config.language); // la lingua del prompt Home segue le impostazioni
            agent.apiKeys = [...apiKeys];
            if (agent.forcedModel && !config.models.includes(agent.forcedModel)) agent.forcedModel = null;
            send({
              type: 'settings_saved',
              models: [...config.models],
              apiKeyCount: apiKeys.length,
              language: config.language,
              baseUrl: config.baseUrl,
              showApiErrors: config.showApiErrors === true,
              projectMemory: config.projectMemory !== false,
              health: healthSnapshot(config.models)
            });
            break;
          }
          case 'set_permission_mode': {
            agent.permissionMode = msg.mode === 'ask' ? 'ask' : 'auto';
            send({ type: 'permission_mode', mode: agent.permissionMode });
            break;
          }
          case 'set_mode': {
            const target = ['factory', 'chat'].includes(msg.mode) ? msg.mode : 'single';
            if (target === mode) break;
            if (agent.running) agent.stop();
            flushPermissions();
            mode = target;
            swapAgent();
            send({ type: 'mode', mode });
            break;
          }
          case 'force_model': {
            agent.forcedModel = msg.model && config.models.includes(msg.model) ? msg.model : null;
            send({ type: 'forced_model', model: agent.forcedModel });
            break;
          }
          default:
            break;
        }
      } catch (err) {
        send({ type: 'error', text: err.message });
      }
    });

    ws.on('close', () => {
      if (agent && agent.running) agent.stop();
      flushPermissions();
      // La Map dei processi vive nella closure di QUESTA connessione: senza
      // kill qui, dopo un refresh diventerebbero orfani irraggiungibili
      // (porta occupata e nessun background_stop possibile).
      if (agent) killBackgroundProcs(agent.procs);
    });
  });

  return { server, config };
}

function start(port) {
  const { server, config } = createServer();
  const p = (port === undefined || port === null) ? (config.port || 4859) : port;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(p, '127.0.0.1', () => {
      const actual = server.address().port;
      console.log(`PROMETHEUS server su http://127.0.0.1:${actual}`);
      resolve({ server, port: actual });
    });
  });
}

if (require.main === module) {
  start().catch(err => {
    console.error('Avvio fallito:', err.message);
    process.exit(1);
  });
}

module.exports = { start, createServer, splitForCompact, probeLocalAI, LOCAL_AI_PROBES };
