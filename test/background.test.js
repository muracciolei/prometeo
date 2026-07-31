// Test dei processi in background (run_background / background_output /
// background_stop) e delle guardie del sotto-agente esploratore.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { executeTool, TOOL_DEFS, NEEDS_APPROVAL, needsApproval, touchesOutsideWorkspace, killBackgroundProcs } = require('../src/tools');
const { EXPLORER_TOOLS } = require('../src/agent');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'prometheus-bg-'));
const procs = new Map();

// Script che stampa subito e poi continua a vivere: il "dev server" dei test.
const SERVER_JS = path.join(tmpRoot, 'finto-server.js');
fs.writeFileSync(SERVER_JS, "console.log('pronto sulla porta finta'); setInterval(() => console.log('tick'), 150);", 'utf8');

const ctx = () => ({ workspace: tmpRoot, procs });

test.after(async () => {
  killBackgroundProcs(procs);
  // il taskkill è asincrono: si aspetta che i figli mollino i file prima di
  // cancellare la cartella (e comunque rm con retry, EPERM su Windows)
  await new Promise(r => setTimeout(r, 1000));
  try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch { /* cartella temporanea: la pulirà il sistema */ }
});

test('run_background: avvia, restituisce id e (prima o poi) il primo output', async () => {
  const out = await executeTool('run_background', { command: `node "${SERVER_JS}"` }, ctx());
  assert.match(out, /Avviato in background \[bg1\]/);
  // l'head entro 1,5s è best-effort: se un cold start lento lo salta, l'output
  // deve comunque arrivare dalla prima lettura
  if (!/pronto sulla porta finta/.test(out)) {
    const primo = await executeTool('background_output', { id: 'bg1', wait_ms: 5000 }, ctx());
    assert.match(primo, /pronto sulla porta finta/);
  }
  assert.strictEqual(procs.get('bg1').done, false);
});

test('background_output: legge SOLO l\'output nuovo, con wait_ms', async () => {
  const out1 = await executeTool('background_output', { id: 'bg1', wait_ms: 2000 }, ctx());
  assert.match(out1, /in esecuzione/);
  assert.match(out1, /tick/);
  const out2 = await executeTool('background_output', { id: 'bg1', wait_ms: 2000 }, ctx());
  assert.match(out2, /tick/);          // nel frattempo sono arrivati tick nuovi
  assert.ok(!out2.includes('pronto'), 'l\'output già letto non deve ripresentarsi');
});

test('background_stop: ferma il processo e lo toglie dalla lista', async () => {
  const out = await executeTool('background_stop', { id: 'bg1' }, ctx());
  assert.match(out, /fermato/);
  assert.strictEqual(procs.has('bg1'), false);
});

test('run_background: comando che esce subito → terminato, e la voce si libera dopo la lettura', async () => {
  const out = await executeTool('run_background', { command: 'node -e "console.log(123)"' }, ctx());
  assert.match(out, /terminato \(exit 0\)|Avviato in background/); // a seconda del timing
  const id = [...procs.keys()].filter(k => k.startsWith('bg')).pop();
  const letto = await executeTool('background_output', { id, wait_ms: 3000 }, ctx());
  assert.ok(letto.includes('123') || out.includes('123'), 'output 123 mai visto');
  assert.match(letto, /terminato/);
  // post-mortem consegnato per intero → la voce non resta a occupare memoria
  assert.strictEqual(procs.has(id), false);
});

test('background_output: output enorme → si riceve la CODA con la nota di taglio', async () => {
  procs.set('bgFinto', { id: 'bgFinto', child: null, command: 'x', output: 'V'.repeat(50_000) + 'FINE-DELLA-CODA', readOffset: 0, done: true, exitCode: 0, trimmed: false });
  const out = await executeTool('background_output', { id: 'bgFinto' }, ctx());
  assert.match(out, /caratteri più vecchi omessi/);
  assert.match(out, /FINE-DELLA-CODA/);           // le righe RECENTI sopravvivono al taglio
  assert.strictEqual(procs.has('bgFinto'), false); // morto + letto tutto → voce liberata
});

test('background_output: Stop dell\'utente → l\'attesa termina subito', async () => {
  procs.set('bgVivo', { id: 'bgVivo', child: null, command: 'x', output: '', readOffset: 0, done: false, exitCode: null, trimmed: false });
  const ac = new AbortController();
  ac.abort();
  const t0 = Date.now();
  const out = await executeTool('background_output', { id: 'bgVivo', wait_ms: 8000 }, { ...ctx(), signal: ac.signal });
  assert.ok(Date.now() - t0 < 1000, `attesa non interrotta: ${Date.now() - t0}ms`);
  assert.match(out, /nessun output nuovo/);
  procs.delete('bgVivo');
});

test('background_output: id sconosciuto → ERRORE con la lista degli attivi', async () => {
  const out = await executeTool('background_output', { id: 'bg99' }, ctx());
  assert.ok(out.startsWith('ERRORE'), out);
});

test('run_background: oltre 5 processi vivi → ERRORE', async () => {
  for (let i = 0; i < 5; i++) procs.set('finto' + i, { done: false });
  const out = await executeTool('run_background', { command: 'node -e "1"' }, ctx());
  assert.ok(out.startsWith('ERRORE'), out);
  assert.match(out, /background_stop/);
  for (let i = 0; i < 5; i++) procs.delete('finto' + i);
});

test('killBackgroundProcs: svuota la mappa e uccide i vivi', async () => {
  await executeTool('run_background', { command: `node "${SERVER_JS}"` }, ctx());
  assert.ok(procs.size >= 1);
  killBackgroundProcs(procs);
  assert.strictEqual(procs.size, 0);
});

test('permessi: run_background è gateato, background_output/stop ed esplora no', () => {
  assert.strictEqual(NEEDS_APPROVAL.has('run_background'), true);
  assert.strictEqual(needsApproval('background_output'), false);
  assert.strictEqual(needsApproval('background_stop'), false);
  assert.strictEqual(needsApproval('esplora'), false);
  assert.strictEqual(touchesOutsideWorkspace('run_background', { cwd: 'C:\\FuoriDalWorkspace' }, tmpRoot), true);
  assert.strictEqual(touchesOutsideWorkspace('run_background', {}, tmpRoot), false);
});

test('esplora: definito nel catalogo; EXPLORER_TOOLS è in sola lettura e senza ricorsione', () => {
  assert.ok(TOOL_DEFS.some(d => d.function.name === 'esplora'), 'def esplora presente');
  const nomi = EXPLORER_TOOLS.map(d => d.function.name);
  assert.deepStrictEqual([...nomi].sort(), ['glob', 'grep', 'list_dir', 'read_file', 'web_fetch']);
  assert.ok(!nomi.includes('esplora'), 'niente ricorsione');
  assert.ok(!nomi.includes('write_file') && !nomi.includes('run_command') && !nomi.includes('run_background'), 'niente scrittura/esecuzione');
});
