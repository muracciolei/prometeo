// Test del rilevamento dei backend AI locali (preset ⚙ OmniRoute/Ollama/
// llama.cpp): probeLocalAI contro finti endpoint su porte effimere di
// localhost e whitelist dell'endpoint /api/local-ai — tutto offline.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

const { probeLocalAI, LOCAL_AI_PROBES, start } = require('../src/server');

// Avvia un finto backend su una porta effimera e restituisce {url, close}.
function fintoBackend(handler) {
  return new Promise(resolve => {
    const srv = http.createServer(handler);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({
        url: `http://127.0.0.1:${port}/v1/models`,
        close: () => new Promise(r => { srv.closeAllConnections(); srv.close(r); }),
      });
    });
  });
}

test('whitelist: i tre backend noti, solo 127.0.0.1, porte di default', () => {
  assert.deepStrictEqual(Object.keys(LOCAL_AI_PROBES).sort(), ['llamacpp', 'ollama', 'omniroute']);
  assert.strictEqual(LOCAL_AI_PROBES.omniroute, 'http://127.0.0.1:20128/v1/models');
  assert.strictEqual(LOCAL_AI_PROBES.ollama, 'http://127.0.0.1:11434/v1/models');
  assert.strictEqual(LOCAL_AI_PROBES.llamacpp, 'http://127.0.0.1:8080/v1/models');
});

test('probeLocalAI: risposta OpenAI → found con gli id dei modelli', async () => {
  const be = await fintoBackend((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ object: 'list', data: [{ id: 'llama3.1:8b' }, { id: 'qwen2.5:7b' }] }));
  });
  const out = await probeLocalAI(be.url);
  await be.close();
  assert.deepStrictEqual(out, { found: true, count: 2, models: ['llama3.1:8b', 'qwen2.5:7b'] });
});

test('probeLocalAI: id non-stringa scartati, lista a max 100, id a max 200 caratteri', async () => {
  const data = [{ id: 42 }, { id: null }, {}, null, { id: 'X'.repeat(500) }];
  for (let i = 0; i < 150; i++) data.push({ id: 'm' + i });
  const be = await fintoBackend((_req, res) => res.end(JSON.stringify({ data })));
  const out = await probeLocalAI(be.url);
  await be.close();
  assert.strictEqual(out.found, true);
  assert.strictEqual(out.count, 155);
  assert.strictEqual(out.models.length, 100);
  assert.strictEqual(out.models[0].length, 200); // l'id gonfiato è stato troncato
  assert.ok(out.models.every(m => typeof m === 'string' && m.length > 0));
});

test('probeLocalAI: un altro servizio sulla stessa porta (HTML) → found:false', async () => {
  // tipico sulla 8080: un dev server qualunque risponde 200 ma non è OpenAI
  const be = await fintoBackend((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end('<!doctype html><h1>altro dev server</h1>');
  });
  const out = await probeLocalAI(be.url);
  await be.close();
  assert.deepStrictEqual(out, { found: false });
});

test('probeLocalAI: JSON valido ma senza array data → found:false', async () => {
  const be = await fintoBackend((_req, res) => res.end(JSON.stringify({ ok: true, data: 'niente' })));
  const out = await probeLocalAI(be.url);
  await be.close();
  assert.deepStrictEqual(out, { found: false });
});

test('probeLocalAI: HTTP 500 → found:false', async () => {
  const be = await fintoBackend((_req, res) => { res.statusCode = 500; res.end('errore'); });
  const out = await probeLocalAI(be.url);
  await be.close();
  assert.deepStrictEqual(out, { found: false });
});

test('probeLocalAI: servizio che non risponde mai → found:false entro il timeout', async () => {
  const be = await fintoBackend(() => { /* nessuna risposta: si appende */ });
  const t0 = Date.now();
  const out = await probeLocalAI(be.url, 400);
  const ms = Date.now() - t0;
  await be.close();
  assert.deepStrictEqual(out, { found: false });
  assert.ok(ms < 2000, `timeout non rispettato: ${ms}ms`);
});

test('probeLocalAI: porta chiusa (connessione rifiutata) → found:false', async () => {
  // si apre e chiude subito un server per avere una porta certamente libera
  const be = await fintoBackend((_req, res) => res.end('x'));
  const url = be.url;
  await be.close();
  const out = await probeLocalAI(url);
  assert.deepStrictEqual(out, { found: false });
});

test('/api/local-ai: nome fuori whitelist → 404 found:false (mai URL dal client)', async () => {
  const { server } = await start(0); // porta effimera
  const port = server.address().port;
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/local-ai/sconosciuto`);
    assert.strictEqual(r.status, 404);
    assert.deepStrictEqual(await r.json(), { found: false });
    // e nemmeno un URL camuffato da nome: resta un 404 della whitelist
    const r2 = await fetch(`http://127.0.0.1:${port}/api/local-ai/${encodeURIComponent('http://evil')}`);
    assert.strictEqual(r2.status, 404);
    // né i nomi ereditati da Object.prototype (truthy ma non in whitelist)
    for (const nome of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) {
      const r3 = await fetch(`http://127.0.0.1:${port}/api/local-ai/${nome}`);
      assert.strictEqual(r3.status, 404, `${nome} doveva essere 404`);
    }
  } finally {
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  }
});
