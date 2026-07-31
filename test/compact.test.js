// Test di splitForCompact (src/server.js): head da riassumere + tail verbatim,
// senza mai spezzare una coppia assistant.tool_calls ↔ role:'tool'.
// Il require NON avvia il server (guardia require.main === module).
const test = require('node:test');
const assert = require('node:assert');

const { splitForCompact } = require('../src/server');

function user(i) { return { role: 'user', content: `msg ${i}` }; }
function asst(i) { return { role: 'assistant', content: `risposta ${i}` }; }
function asstCalls(...ids) {
  return {
    role: 'assistant',
    content: null,
    tool_calls: ids.map(id => ({ id, type: 'function', function: { name: 'read_file', arguments: '{}' } }))
  };
}
function toolMsg(id) { return { role: 'tool', tool_call_id: id, content: `output ${id}` }; }

test('20 messaggi semplici, keep 6 → head 14 + tail 6, ricomposizione identica', () => {
  const messages = [];
  for (let i = 0; i < 20; i++) messages.push(i % 2 === 0 ? user(i) : asst(i));
  const { head, tail } = splitForCompact(messages, 6);

  assert.strictEqual(head.length, 14);
  assert.strictEqual(tail.length, 6);
  assert.deepStrictEqual([...head, ...tail], messages);
});

test('messages[len-6] è role:tool → il taglio arretra fino all\'assistant con tool_calls', () => {
  const messages = [];
  for (let i = 0; i < 12; i++) messages.push(i % 2 === 0 ? user(i) : asst(i));
  // len finale 20: assistant+tool_calls a len-8 (indice 12), tool a len-7 e len-6.
  messages.push(asstCalls('A', 'B'));   // indice 12 = len-8
  messages.push(toolMsg('A'));          // indice 13 = len-7
  messages.push(toolMsg('B'));          // indice 14 = len-6
  for (let i = 15; i < 20; i++) messages.push(i % 2 === 0 ? asst(i) : user(i));
  assert.strictEqual(messages.length, 20);
  assert.strictEqual(messages[messages.length - 6].role, 'tool');

  const { head, tail } = splitForCompact(messages, 6);

  // Il tail inizia dall'assistant con tool_calls, mai da un role:'tool'.
  assert.strictEqual(tail[0].role, 'assistant');
  assert.ok(Array.isArray(tail[0].tool_calls), 'il primo del tail è l\'assistant con tool_calls');
  assert.notStrictEqual(tail[0].role, 'tool');
  assert.strictEqual(tail.length, 8);
  assert.deepStrictEqual([...head, ...tail], messages);
});

test('4 messaggi, keep 6 → head vuoto, tail = tutti', () => {
  const messages = [user(0), asst(1), user(2), asst(3)];
  const { head, tail } = splitForCompact(messages, 6);

  assert.deepStrictEqual(head, []);
  assert.deepStrictEqual(tail, messages);
});

test('il primo del tail non è mai role:tool su storie sintetiche generate a ciclo', () => {
  // Generatore deterministico di storie plausibili: l'utente parla, l'assistente
  // risponde oppure lancia 1..3 tool (ognuno con la sua risposta role:'tool').
  let seed = 42;
  const rnd = max => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % max; };

  for (let caso = 0; caso < 50; caso++) {
    const messages = [user(0)];
    const lunghezza = 5 + rnd(25);
    let idCounter = 0;
    while (messages.length < lunghezza) {
      if (rnd(2) === 0) {
        const n = 1 + rnd(3);
        const ids = [];
        for (let k = 0; k < n; k++) ids.push(`tc${idCounter++}`);
        messages.push(asstCalls(...ids));
        for (const id of ids) messages.push(toolMsg(id));
      } else {
        messages.push(asst(messages.length));
        messages.push(user(messages.length));
      }
    }

    const { head, tail } = splitForCompact(messages, 6);
    assert.notStrictEqual(tail[0].role, 'tool', `caso ${caso}: il tail inizia con role:'tool'`);
    assert.deepStrictEqual([...head, ...tail], messages, `caso ${caso}: head+tail non ricompongono l'originale`);
  }
});
