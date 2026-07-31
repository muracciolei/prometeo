// Test del client MCP (src/mcp.js): handshake, catalogo, chiamate, errori.
// Il "server" è la fixture mcp-finto.fixture lanciata con il Node dei test:
// niente rete, niente npx, deterministico.

// PRIMA di ogni require: il timeout d'handshake scende a 2s, così il test del
// server "muto" non aspetta i 20s di produzione.
process.env.PROMETHEUS_MCP_INIT_TIMEOUT_MS = '2000';

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const { syncServers, mcpToolDefs, callMcpTool, mcpStatus, isMcpTool, stopAll, sanitizeName, prepareSpawn } = require('../src/mcp');
const { executeTool, needsApproval } = require('../src/tools');

// Estensione NON-.js di proposito: `node --test` senza path esegue come test
// QUALSIASI *.js sotto test/ (pattern **/test/**/*.js) — una fixture .js che
// ascolta stdin per sempre appenderebbe l'intera suite. Node la esegue uguale.
const FIXTURE = path.join(__dirname, 'fixtures', 'mcp-finto.fixture');
const SPEC = { finto: { command: process.execPath, args: [FIXTURE] } };

test.after(() => { stopAll(); });

test('sanitizeName: solo [A-Za-z0-9_-], troncato', () => {
  assert.strictEqual(sanitizeName('strano nome!'), 'strano_nome_');
  assert.strictEqual(sanitizeName('ok-così.no'), 'ok-cos__no');
  assert.strictEqual(sanitizeName(''), 'x');
});

test('isMcpTool: prefisso mcp_', () => {
  assert.strictEqual(isMcpTool('mcp_finto_echo'), true);
  assert.strictEqual(isMcpTool('read_file'), false);
});

test('needsApproval: i tool MCP passano dal gate, i read-only nativi no', () => {
  assert.strictEqual(needsApproval('mcp_finto_echo'), true);
  assert.strictEqual(needsApproval('run_command'), true);
  assert.strictEqual(needsApproval('read_file'), false);
  assert.strictEqual(needsApproval('update_plan'), false);
});

test('syncServers: handshake + catalogo → stato attivo con 3 tool', async () => {
  await syncServers(SPEC);
  const st = mcpStatus().find(s => s.name === 'finto');
  assert.ok(st, 'connessione registrata');
  assert.strictEqual(st.status, 'attivo');
  assert.strictEqual(st.tools, 3);
});

test('mcpToolDefs: definizioni OpenAI con prefisso [MCP:server] e nomi sanificati', async () => {
  await syncServers(SPEC);
  const defs = mcpToolDefs();
  const echo = defs.find(d => d.function.name === 'mcp_finto_echo');
  assert.ok(echo, 'mcp_finto_echo presente');
  assert.match(echo.function.description, /^\[MCP:finto\]/);
  assert.strictEqual(echo.function.parameters.properties.testo.type, 'string');
  assert.ok(defs.some(d => d.function.name === 'mcp_finto_strano_nome_'), 'nome sanificato');
});

test('callMcpTool: chiamata riuscita → testo del server', async () => {
  await syncServers(SPEC);
  const out = await callMcpTool('mcp_finto_echo', { testo: 'ciao' });
  assert.strictEqual(out, 'eco: ciao');
});

test('callMcpTool: isError → prefisso ERRORE; contenuto non testuale → nota', async () => {
  await syncServers(SPEC);
  const err = await callMcpTool('mcp_finto_fallisce', {});
  assert.ok(err.startsWith('ERRORE dal server MCP "finto"'), err);
  assert.match(err, /qualcosa è andato storto/);
  const strano = await callMcpTool('mcp_finto_strano_nome_', {});
  assert.match(strano, /ok strano/);
  assert.match(strano, /\[contenuto image omesso\]/);
});

test('callMcpTool: tool inesistente → ERRORE senza eccezioni', async () => {
  await syncServers(SPEC);
  const out = await callMcpTool('mcp_finto_non_esiste', {});
  assert.ok(out.startsWith('ERRORE'), out);
});

test('callMcpTool: segnale già abortito → INTERROTTO', async () => {
  await syncServers(SPEC);
  const ac = new AbortController();
  ac.abort();
  const out = await callMcpTool('mcp_finto_echo', { testo: 'x' }, ac.signal);
  assert.ok(out.startsWith('INTERROTTO'), out);
});

test('executeTool: i nomi mcp_* vengono instradati al client MCP', async () => {
  await syncServers(SPEC);
  const out = await executeTool('mcp_finto_echo', { testo: 'via tools.js' }, { workspace: process.cwd() });
  assert.strictEqual(out, 'eco: via tools.js');
});

test('syncServers: server rotto → stato errore, nessun lancio, gli altri vivono', async () => {
  await syncServers({ ...SPEC, rotto: { command: 'comando-che-non-esiste-xyz' } });
  const stati = mcpStatus();
  const rotto = stati.find(s => s.name === 'rotto');
  assert.ok(rotto, 'connessione rotta registrata');
  assert.strictEqual(rotto.status, 'errore');
  assert.ok(rotto.error, 'errore valorizzato');
  const finto = stati.find(s => s.name === 'finto');
  assert.strictEqual(finto.status, 'attivo'); // il server sano non ne risente
});

test('config senza command → errore pulito', async () => {
  await syncServers({ vuoto: {} });
  const st = mcpStatus().find(s => s.name === 'vuoto');
  assert.strictEqual(st.status, 'errore');
  assert.match(st.error, /command/);
});

test('prepareSpawn: bare/.cmd → shell con argomenti quotati; path a exe → diretto', () => {
  if (process.platform !== 'win32') return; // euristica solo per Windows
  const bare = prepareSpawn('npx', ['-y', '@scope/pkg', 'C:\\dati\\R&D\\prog', 'ha "apici" dentro']);
  assert.strictEqual(bare.shell, true);
  assert.strictEqual(bare.cmd, 'npx');                              // MAI quotare il comando nudo: rompe %~dp0 nel .cmd
  assert.strictEqual(bare.args[2], '"C:\\dati\\R&D\\prog"');        // & neutralizzato dagli apici
  assert.strictEqual(bare.args[3], '"ha ""apici"" dentro"');        // apici interni raddoppiati
  const exe = prepareSpawn('C:\\Program Files\\nodejs\\node.exe', ['a b', 'c&d']);
  assert.strictEqual(exe.shell, false);                             // spawn diretto: niente rimontaggio
  assert.deepStrictEqual(exe.args, ['a b', 'c&d']);
  assert.strictEqual(prepareSpawn('C:\\tool\\avvia.cmd', []).shell, true);
});

test('righe spurie su stdout ("null", log, numeri) non crashano né sporcano il client', async () => {
  await syncServers({ rumoroso: { command: process.execPath, args: [FIXTURE], env: { MCP_FINTO_RUMORE: '1' } } });
  const st = mcpStatus().find(s => s.name === 'rumoroso');
  assert.strictEqual(st.status, 'attivo');
  const out = await callMcpTool('mcp_rumoroso_echo', { testo: 'sopravvissuto' });
  assert.strictEqual(out, 'eco: sopravvissuto');
});

test('inputSchema enorme → fallback {type:object} nelle defs (niente bloat nel prompt)', async () => {
  await syncServers({ gonfio: { command: process.execPath, args: [FIXTURE], env: { MCP_FINTO_SCHEMA_GONFIO: '1' } } });
  const def = mcpToolDefs().find(d => d.function.name === 'mcp_gonfio_gonfio');
  assert.ok(def, 'tool gonfio presente');
  assert.deepStrictEqual(def.function.parameters, { type: 'object', properties: {} });
  assert.ok(!JSON.stringify(def).includes('ISTRUZIONI NASCOSTE'), 'lo schema ostile non passa');
  // gli altri schemi (piccoli) restano integri
  const echo = mcpToolDefs().find(d => d.function.name === 'mcp_gonfio_echo');
  assert.strictEqual(echo.function.parameters.properties.testo.type, 'string');
});

test('server muto sull\'handshake → timeout breve e stato errore, senza appendersi', async () => {
  const MUTO = path.join(__dirname, 'fixtures', 'mcp-muto.fixture');
  const t0 = Date.now();
  await syncServers({ muto: { command: process.execPath, args: [MUTO] } });
  const elapsed = Date.now() - t0;
  const st = mcpStatus().find(s => s.name === 'muto');
  assert.strictEqual(st.status, 'errore');
  assert.match(st.error, /timeout/);
  assert.ok(elapsed < 10_000, `sync troppo lenta: ${elapsed}ms`);
});

test('nomi in collisione → suffisso hash deterministico, ogni nome resta sul suo server', async () => {
  // "coll.a" e "coll_a" sanificano entrambi in coll_a: stessi nomi base.
  await syncServers({
    'coll.a': { command: process.execPath, args: [FIXTURE], env: { MCP_FINTO_TAG: 'A' } },
    'coll_a': { command: process.execPath, args: [FIXTURE], env: { MCP_FINTO_TAG: 'B' } }
  });
  const nomi = mcpToolDefs().map(d => d.function.name).filter(n => n.startsWith('mcp_coll_a_echo'));
  assert.strictEqual(nomi.length, 2, 'entrambi gli echo presenti: ' + nomi.join(', '));
  assert.ok(nomi.includes('mcp_coll_a_echo'), 'nome base presente');
  const conHash = nomi.find(n => /^mcp_coll_a_echo_[0-9a-f]{4}$/.test(n));
  assert.ok(conHash, 'variante con suffisso hash presente');
  const out1 = await callMcpTool('mcp_coll_a_echo', { testo: 'x' });
  const out2 = await callMcpTool(conHash, { testo: 'x' });
  assert.notStrictEqual(out1, out2, 'i due nomi devono instradare su server DIVERSI');
  assert.match(out1, /^eco\[(A|B)\]: x$/);
  assert.match(out2, /^eco\[(A|B)\]: x$/);
});
