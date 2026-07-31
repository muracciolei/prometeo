// Test di src/memory.js: memoria persistente per workspace (PROMETHEUS-MEMORY.md).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  MEMORY_FILE, MAX_MEMORY_CHARS,
  loadProjectMemory, memoryPrompt, cleanMemoryOutput, sliceForMemory, saveProjectMemory
} = require('../src/memory');
const { promptExtras } = require('../src/context');
const { DEFAULTS } = require('../src/config');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prometheus-memory-'));

test.after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function mkws(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

test('la memoria di progetto è attiva di default', () => {
  assert.strictEqual(DEFAULTS.projectMemory, true);
});

test('loadProjectMemory: file assente o vuoto → null', () => {
  const ws = mkws('senza-memoria');
  assert.strictEqual(loadProjectMemory(ws), null);
  fs.writeFileSync(path.join(ws, MEMORY_FILE), '  \n', 'utf8');
  assert.strictEqual(loadProjectMemory(ws), null);
});

test('loadProjectMemory: file presente → testo; oltre il tetto → troncato con avviso', () => {
  const ws = mkws('con-memoria');
  fs.writeFileSync(path.join(ws, MEMORY_FILE), '# Memoria del progetto\n- npm test è la suite', 'utf8');
  assert.match(loadProjectMemory(ws).text, /npm test/);
  fs.writeFileSync(path.join(ws, MEMORY_FILE), 'x'.repeat(MAX_MEMORY_CHARS * 2), 'utf8');
  const mem = loadProjectMemory(ws);
  assert.ok(mem.text.length < MAX_MEMORY_CHARS * 2, 'troncata');
  assert.match(mem.text, /troncata/);
});

test('memoryPrompt: include la memoria esistente, il tetto e la sentinella NIENTE', () => {
  const p = memoryPrompt('- fatto già noto');
  assert.match(p, /fatto già noto/);
  assert.match(p, new RegExp(String(MAX_MEMORY_CHARS)));
  assert.match(p, /NIENTE/);
  assert.match(memoryPrompt(''), /\(vuota\)/);
});

test('cleanMemoryOutput: toglie le recinzioni di codice e gli spazi', () => {
  const out = cleanMemoryOutput('```markdown\n# Memoria del progetto\n- decisione presa\n```');
  assert.strictEqual(out, '# Memoria del progetto\n- decisione presa');
});

test('cleanMemoryOutput: NIENTE (anche con punteggiatura) e risposte inutili → stringa vuota', () => {
  assert.strictEqual(cleanMemoryOutput('NIENTE'), '');
  assert.strictEqual(cleanMemoryOutput('niente.'), '');
  assert.strictEqual(cleanMemoryOutput('   '), '');
  assert.strictEqual(cleanMemoryOutput('ok'), '', 'troppo corta per essere una memoria');
});

test('cleanMemoryOutput: oltre il tetto → troncata a fine riga entro il massimo', () => {
  const righe = Array.from({ length: 500 }, (_, i) => `- fatto durevole numero ${i}`).join('\n');
  const out = cleanMemoryOutput(righe);
  assert.ok(out.length <= MAX_MEMORY_CHARS, `lunghezza ${out.length}`);
  assert.ok(!out.endsWith('numero'), 'taglio a fine riga, non a metà parola');
});

test('sliceForMemory: non comincia mai da un role:tool orfano', () => {
  const msgs = [
    { role: 'user', content: 'ciao' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'a' }] },
    { role: 'tool', tool_call_id: 'a', content: 'esito' },
    { role: 'assistant', content: 'fatto' }
  ];
  // from=2 cadrebbe sul messaggio tool: deve arretrare fino all'assistant coi tool_calls
  const slice = sliceForMemory(msgs, 2);
  assert.strictEqual(slice[0].role, 'assistant');
  assert.ok(slice[0].tool_calls, 'include il portatore dei tool_calls');
  assert.strictEqual(slice.length, 3);
});

test('sliceForMemory: from oltre la lunghezza (storia compattata) → riparte da zero', () => {
  const msgs = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }];
  assert.strictEqual(sliceForMemory(msgs, 99).length, 2);
});

test('sliceForMemory: tetto di caratteri → scarta i più vecchi senza spezzare le coppie', () => {
  const msgs = [
    { role: 'user', content: 'x'.repeat(500) },
    { role: 'assistant', content: '', tool_calls: [{ id: 'a' }] },
    { role: 'tool', tool_call_id: 'a', content: 'y'.repeat(500) },
    { role: 'user', content: 'domanda finale' },
    { role: 'assistant', content: 'risposta finale' }
  ];
  const slice = sliceForMemory(msgs, 0, 300);
  assert.ok(slice.length >= 2, 'tiene almeno la coda');
  assert.notStrictEqual(slice[0].role, 'tool', 'niente tool orfani in testa');
  assert.strictEqual(slice[slice.length - 1].content, 'risposta finale');
});

test('saveProjectMemory + promptExtras: la memoria entra nel prompt, e l\'opzione la spegne', async () => {
  const ws = mkws('prompt-extras');
  await saveProjectMemory(ws, '# Memoria del progetto\n- convenzione: virgolette singole');
  assert.ok(fs.existsSync(path.join(ws, MEMORY_FILE)));
  const con = promptExtras(ws);
  assert.match(con, /MEMORIA DEL PROGETTO/);
  assert.match(con, /virgolette singole/);
  const senza = promptExtras(ws, { memory: false });
  assert.ok(!/MEMORIA DEL PROGETTO/.test(senza), 'opzione disattivata → niente memoria nel prompt');
});
