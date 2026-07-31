// Client MCP (Model Context Protocol) su stdio — zero dipendenze.
// I server esterni si dichiarano in prometheus.config.json → "mcpServers",
// STESSO formato di Claude Desktop (copia-incolla compatibile):
//   { "filesystem": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\dati"], "env": {} } }
// Ogni server è un processo figlio che parla JSON-RPC 2.0 a righe (una riga =
// un messaggio); i suoi tool compaiono accanto a quelli nativi con il nome
// mcp_<server>_<tool> e passano dal permission gate come run_command.
// Un processo per server per tutta la vita dell'app (condiviso fra sessioni).
//
// Regola d'oro, verificata a suon di crash in review: TUTTO ciò che arriva dal
// processo figlio (stdout, schema, description, morte improvvisa) è input non
// fidato e non deve MAI far cadere il processo che ospita Express+WebSocket.

const { spawn, spawnSync } = require('child_process');

// PROMETHEUS_MCP_INIT_TIMEOUT_MS: override per i test (handshake muto in ms, non 20s).
const INIT_TIMEOUT_MS = Number(process.env.PROMETHEUS_MCP_INIT_TIMEOUT_MS) || 20_000; // npx a freddo può scaricare
const LIST_TIMEOUT_MS = 15_000;
const CALL_TIMEOUT_MS = 60_000;
const MAX_START_ATTEMPTS = 3;     // dopo 3 avvii falliti si smette (niente crash-loop)
const MAX_TOOLS_PER_SERVER = 50;
const MAX_DESC_CHARS = 400;       // le description entrano nel prompt: tetto per non gonfiarlo
const MAX_SCHEMA_CHARS = 4000;    // idem per l'inputSchema serializzato (un server gonfio
                                  // o malevolo non deve riempire il prompt via schema)
const MAX_STDERR_KEEP = 1000;
const MAX_LINE_CHARS = 4_000_000; // una risposta oltre 4 MB è fuori scala: connessione malata

// nome → connessione. toolIndex: nome generato (mcp_srv_tool) → {server, tool}.
// nameRegistry: nome generato → coppia server\ntool che lo possiede — un nome,
// una volta assegnato, NON può mai ripuntare a un'altra coppia per tutta la
// vita dell'app (altrimenti una tool_call in volo, o un "consenti sempre",
// finirebbe in silenzio su un tool DIVERSO da quello che il modello ha visto).
const connections = new Map();
const toolIndex = new Map();
const nameRegistry = new Map();

// I nomi dei tool OpenAI ammettono solo [A-Za-z0-9_-], max 64 caratteri.
function sanitizeName(s) {
  return String(s || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'x';
}

// Hash breve e deterministico (djb2) per disambiguare le collisioni di nome.
function shortHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(4, '0').slice(0, 4);
}

// Ambiente MINIMO per i processi server: l'env completo di PROMETHEUS può
// contenere chiavi API (le fonti legacy NVIDIA_API_KEY* sono ancora lette da
// config.js) e altri segreti — non si regalano a pacchetti npm di terze parti.
// Stessa filosofia di Claude Desktop. spec.env della config si aggiunge sopra.
const ENV_WHITELIST = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'OS',
  'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'ALLUSERSPROFILE',
  'PROGRAMFILES', 'PROGRAMFILES(X86)', 'COMMONPROGRAMFILES',
  'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH',
  'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS',
  'HOME', 'USER', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'NODE_PATH'
]);

function baseEnv() {
  const out = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (ENV_WHITELIST.has(k.toUpperCase())) out[k] = v;
  }
  return out;
}

// Prepara comando e argomenti per spawn. Su Windows npx/npm sono .cmd: serve
// la shell (cmd.exe), che però RIMONTA la riga — ogni argomento va quotato e i
// doppi apici interni raddoppiati, altrimenti & | ^ dentro un argomento
// (es. una URL con query string) diventerebbero comandi separati. I path con
// separatore che non sono .cmd/.bat si lanciano diretti: niente shell, gli
// spazi nel percorso funzionano. Limite noto: dentro cmd.exe %VAR% viene
// comunque espansa anche fra apici.
function prepareSpawn(command, args) {
  let cmd = String(command);
  let list = Array.isArray(args) ? args.map(String) : [];
  const shell = process.platform === 'win32' && (/\.(cmd|bat)$/i.test(cmd) || !/[\\/]/.test(cmd));
  if (shell) {
    list = list.map(a => '"' + a.replace(/"/g, '""') + '"');
    // Il comando NUDO resta nudo: quotarlo ("npx") rompe %~dp0 dentro npx.cmd,
    // che risolverebbe i propri moduli rispetto alla cwd invece che alla sua
    // cartella (verificato sul collaudo reale: MODULE_NOT_FOUND). Si quota
    // solo se contiene spazi — il caso path-a-.cmd-con-spazi già dichiarato fragile.
    if (/\s/.test(cmd) && !/^".*"$/.test(cmd)) cmd = '"' + cmd + '"';
  }
  return { cmd, args: list, shell };
}

class McpConnection {
  constructor(name, spec) {
    this.name = name;
    this.spec = spec || {};
    this.status = 'spento';   // spento | avvio | attivo | errore
    this.error = '';
    this.tools = [];          // [{name, description, inputSchema}] come da server
    this.child = null;
    this.pending = new Map(); // id → {resolve, reject, timer}
    this.nextId = 1;
    this.buf = '';
    this.lastStderr = '';
    this.attempts = 0;
    this.ready = null;        // promise dell'avvio in corso (evita doppi avvii)
  }

  // Avvio + handshake + catalogo tool. Idempotente: riusa l'avvio in corso.
  start() {
    if (this.status === 'attivo') return Promise.resolve();
    if (this.ready) return this.ready;
    if (this.attempts >= MAX_START_ATTEMPTS) return Promise.resolve(); // resta 'errore'
    this.attempts++;
    this.status = 'avvio';
    this.error = '';
    this.ready = this._start().catch(err => {
      this.status = 'errore';
      this.error = String(err && err.message || err).slice(0, 300)
        + (this.lastStderr ? ` — stderr: ${this.lastStderr.slice(-200)}` : '');
      this._kill();
    }).finally(() => { this.ready = null; });
    return this.ready;
  }

  async _start() {
    if (!this.spec.command || typeof this.spec.command !== 'string') {
      throw new Error('config senza "command"');
    }
    // Ripartenza pulita: una riga parziale o lo stderr della vita precedente
    // avvelenerebbero il nuovo handshake (JSON concatenato a frammenti morti).
    this.buf = '';
    this.lastStderr = '';

    // Il comando viene dalla config LOCALE dell'utente (fiducia piena, come
    // run_command); niente input del modello finisce in questa riga.
    const { cmd, args, shell } = prepareSpawn(this.spec.command, this.spec.args);
    this.child = spawn(cmd, args, {
      shell,
      windowsHide: true,
      env: { ...baseEnv(), ...(this.spec.env || {}) },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    // Ogni listener ignora gli eventi di un figlio ORMAI SOSTITUITO: dopo un
    // riavvio, i chunk residui del processo vecchio non devono toccare lo
    // stato della connessione nuova.
    const child = this.child;
    // Senza questo listener un EPIPE asincrono (server morto con una write in
    // coda) sarebbe una uncaughtException che abbatte l'INTERA app.
    child.stdin.on('error', () => { /* la morte vera la gestisce 'exit' */ });
    child.on('error', err => { if (this.child === child) this._onDeath('avvio fallito: ' + err.message); });
    child.on('exit', code => { if (this.child === child) this._onDeath(`processo terminato (exit ${code})`); });
    child.stderr.on('data', c => {
      if (this.child === child) this.lastStderr = (this.lastStderr + c.toString('utf8')).slice(-MAX_STDERR_KEEP);
    });
    child.stdout.on('data', c => { if (this.child === child) this._onData(c); });

    const init = await this.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'PROMETHEUS', version: '2.0.0' }
    }, INIT_TIMEOUT_MS);
    this.notify('notifications/initialized', {});

    // Catalogo tool, con paginazione (cursor) limitata a qualche pagina.
    const tools = [];
    let cursor;
    for (let page = 0; page < 4; page++) {
      const r = await this.request('tools/list', cursor ? { cursor } : {}, LIST_TIMEOUT_MS);
      for (const t of (r && Array.isArray(r.tools) ? r.tools : [])) {
        if (t && typeof t.name === 'string') tools.push(t);
        if (tools.length >= MAX_TOOLS_PER_SERVER) break;
      }
      cursor = r && r.nextCursor;
      if (!cursor || tools.length >= MAX_TOOLS_PER_SERVER) break;
    }
    this.tools = tools;
    this.status = 'attivo';
    this.attempts = 0; // avvio riuscito: il contatore riparte
    this.serverInfo = init && init.serverInfo;
    rebuildToolIndex();
  }

  // Righe JSON-RPC dal server. Le righe non-JSON o non-oggetto si ignorano
  // (qualche server logga su stdout per errore — anche la parola "null", che
  // JSON.parse accetta); le richieste dal server ricevono un rifiuto educato
  // (di 'ping' si risponde con {}).
  _onData(chunk) {
    this.buf += chunk.toString('utf8');
    if (this.buf.length > MAX_LINE_CHARS) {
      this._onDeath('risposta oltre il limite di 4 MB');
      return;
    }
    let nl;
    while ((nl = this.buf.indexOf('\n')) !== -1) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (!msg || typeof msg !== 'object') continue;
      if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
        const p = this.pending.get(msg.id);
        if (!p) continue;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(String(msg.error.message || 'errore MCP').slice(0, 300)));
        else p.resolve(msg.result);
      } else if (msg.id !== undefined && msg.method) {
        // richiesta dal server verso il client
        if (msg.method === 'ping') this._send({ jsonrpc: '2.0', id: msg.id, result: {} });
        else this._send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'not supported' } });
      }
      // notifiche dal server: ignorate in questa versione
    }
  }

  _send(obj) {
    if (!this.child || !this.child.stdin.writable) throw new Error('server MCP non in esecuzione');
    this.child.stdin.write(JSON.stringify(obj) + '\n');
  }

  request(method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timeout ${method} dopo ${timeoutMs / 1000}s`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this._send({ jsonrpc: '2.0', id, method, params: params || {} }); }
      catch (err) { this.pending.delete(id); clearTimeout(timer); reject(err); }
    });
  }

  notify(method, params) {
    try { this._send({ jsonrpc: '2.0', method, params: params || {} }); } catch { /* già morto */ }
  }

  // Morte (o condanna) della connessione: uccide il figlio se ancora vivo,
  // azzera il buffer, rigetta le richieste in volo e toglie i tool dal catalogo.
  _onDeath(why) {
    this.buf = '';
    this._kill();
    if (this.status === 'errore' && !this.pending.size) return;
    if (this.status !== 'avvio') this.status = 'errore';
    this.error = this.error || String(why).slice(0, 300);
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('server MCP terminato: ' + why));
    }
    this.pending.clear();
    this.tools = [];
    rebuildToolIndex();
  }

  // sync=true: variante bloccante per il path di uscita del processo, dove gli
  // spawn asincroni non farebbero in tempo a partire e i figli resterebbero orfani.
  _kill(sync) {
    const c = this.child;
    this.child = null;
    if (!c || c.killed) return;
    // shell su Windows: il pid è quello di cmd.exe → taskkill /t prende l'albero.
    if (process.platform === 'win32') {
      const args = ['/pid', String(c.pid), '/t', '/f'];
      try { sync ? spawnSync('taskkill', args, { windowsHide: true }) : spawn('taskkill', args, { windowsHide: true }); }
      catch { /* già morto */ }
    } else {
      try { c.kill(sync ? 'SIGKILL' : 'SIGTERM'); } catch { /* già morto */ }
    }
  }
}

// Ricostruisce l'indice dei tool attivi. I nomi generati sono STABILI per
// tutta la vita dell'app grazie a nameRegistry: in caso di collisione (nomi
// troncati o server che sanificano uguale) il nuovo arrivato riceve un
// suffisso hash deterministico della coppia server+tool — mai un contatore
// posizionale, che alla morte di un server rimapperebbe il nome in silenzio.
function rebuildToolIndex() {
  toolIndex.clear();
  for (const conn of connections.values()) {
    if (conn.status !== 'attivo') continue;
    for (const t of conn.tools) {
      const key = conn.name + '\n' + t.name;
      const base = `mcp_${sanitizeName(conn.name)}_${sanitizeName(t.name)}`.slice(0, 55);
      let gen = base;
      if (nameRegistry.has(gen) && nameRegistry.get(gen) !== key) {
        gen = (base + '_' + shortHash(key)).slice(0, 64);
        // collisione anche sul nome con hash (caso accademico): tool scartato
        if (nameRegistry.has(gen) && nameRegistry.get(gen) !== key) continue;
      }
      nameRegistry.set(gen, key);
      toolIndex.set(gen, { server: conn.name, tool: t.name, def: t });
    }
  }
}

// Allinea le connessioni alla config: avvia i server dichiarati non ancora
// attivi. Best-effort e parallelo: un server rotto non blocca né gli altri né
// il run dell'agente (resta in stato 'errore' nel pannello ⚙).
async function syncServers(mcpServers) {
  const spec = mcpServers && typeof mcpServers === 'object' ? mcpServers : {};
  const jobs = [];
  for (const [name, cfg] of Object.entries(spec)) {
    let conn = connections.get(name);
    if (!conn) {
      conn = new McpConnection(name, cfg);
      connections.set(name, conn);
    }
    if (conn.status !== 'attivo') jobs.push(conn.start());
  }
  await Promise.allSettled(jobs);
}

function isMcpTool(name) {
  return typeof name === 'string' && name.startsWith('mcp_');
}

// Definizioni OpenAI dei tool MCP attivi, da accodare a TOOL_DEFS nel run.
// description e inputSchema arrivano dal server (non fidato) e finiscono nel
// prompt di OGNI richiesta: caratteri di controllo via, tetti su entrambi.
function mcpToolDefs() {
  const defs = [];
  for (const [gen, { server, def }] of toolIndex) {
    let params = def.inputSchema && typeof def.inputSchema === 'object'
      ? def.inputSchema
      : { type: 'object', properties: {} };
    try {
      if (JSON.stringify(params).length > MAX_SCHEMA_CHARS) params = { type: 'object', properties: {} };
    } catch {
      params = { type: 'object', properties: {} };
    }
    const desc = String(def.description || def.name)
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .slice(0, MAX_DESC_CHARS);
    defs.push({
      type: 'function',
      function: {
        name: gen,
        description: `[MCP:${server}] ${desc}`,
        parameters: params
      }
    });
  }
  return defs;
}

// Esegue un tool MCP. Il risultato MCP è una lista di "content": si concatena
// il testo; le parti non testuali diventano una nota. isError → prefisso ERRORE.
async function callMcpTool(genName, args, signal) {
  const entry = toolIndex.get(genName);
  if (!entry) return `ERRORE: tool MCP sconosciuto "${genName}" (server spento o rimosso).`;
  const conn = connections.get(entry.server);
  if (!conn || conn.status !== 'attivo') return `ERRORE: il server MCP "${entry.server}" non è attivo.`;
  if (signal && signal.aborted) return 'INTERROTTO: l\'utente ha fermato l\'agente.';

  let onAbort;
  try {
    const call = conn.request('tools/call', { name: entry.tool, arguments: args || {} }, CALL_TIMEOUT_MS);
    const raced = signal
      ? Promise.race([call, new Promise((_, rej) => {
          onAbort = () => rej(new Error('interrotto dall\'utente'));
          signal.addEventListener('abort', onAbort, { once: true });
        })])
      : call;
    const result = await raced;
    const parts = [];
    for (const c of (result && Array.isArray(result.content) ? result.content : [])) {
      if (c && c.type === 'text' && typeof c.text === 'string') parts.push(c.text);
      else if (c && c.type) parts.push(`[contenuto ${c.type} omesso]`);
    }
    const text = parts.join('\n').trim() || '[risposta vuota dal server MCP]';
    return (result && result.isError) ? `ERRORE dal server MCP "${entry.server}": ${text}` : text;
  } catch (err) {
    return `ERRORE MCP (${entry.server}/${entry.tool}): ${err.message}`;
  } finally {
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
}

// Stato per il pannello ⚙.
function mcpStatus() {
  return [...connections.values()].map(c => ({
    name: c.name,
    status: c.status,
    tools: c.tools.length,
    error: c.error || undefined
  }));
}

// Spegne tutto (uscita dell'app e teardown dei test). Il kill è SINCRONO:
// nel handler di 'exit' uno spawn asincrono non partirebbe mai e i server
// (con l'ambiente che hanno ereditato) resterebbero orfani a ogni chiusura.
function stopAll() {
  for (const conn of connections.values()) {
    conn._kill(true);
    conn._onDeath('spegnimento');
    conn.status = 'spento';
  }
  connections.clear();
  toolIndex.clear();
  nameRegistry.clear();
}

process.on('exit', () => { try { stopAll(); } catch { /* uscita comunque */ } });
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { try { stopAll(); } catch { /* uscita comunque */ } process.exit(0); });
}

module.exports = { syncServers, mcpToolDefs, callMcpTool, mcpStatus, isMcpTool, stopAll, sanitizeName, prepareSpawn };
