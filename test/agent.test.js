// Test di sanitizeHistory(): ogni assistant.tool_calls deve avere il suo
// messaggio role:'tool' corrispondente (invariante della doppia storia).
const test = require('node:test');
const assert = require('node:assert');

const { Agent } = require('../src/agent');

// Costruisce un Agent minimale, senza rete: serve solo per sanitizeHistory.
function makeAgent() {
  return new Agent({
    config: { permissionMode: 'auto', workspace: 'C:\\tmp', maxAgentIterations: 1 },
    apiKeys: ['test'],
    send: () => {},
    askPermission: async () => 'allow'
  });
}

function assistantWithCalls(...ids) {
  return {
    role: 'assistant',
    content: null,
    tool_calls: ids.map(id => ({
      id,
      type: 'function',
      function: { name: 'read_file', arguments: '{"path":"x.txt"}' }
    }))
  };
}

test('tool_calls [A, B] senza nessuna risposta → due stub role:tool in ordine', () => {
  const agent = makeAgent();
  agent.messages = [
    { role: 'user', content: 'ciao' },
    assistantWithCalls('A', 'B')
  ];
  agent.sanitizeHistory();

  assert.strictEqual(agent.messages.length, 4);
  assert.strictEqual(agent.messages[2].role, 'tool');
  assert.strictEqual(agent.messages[2].tool_call_id, 'A');
  assert.strictEqual(agent.messages[3].role, 'tool');
  assert.strictEqual(agent.messages[3].tool_call_id, 'B');
});

test('tool_calls [A, B] con solo la risposta di A → aggiunto solo lo stub di B, dopo A', () => {
  const agent = makeAgent();
  const rispostaA = { role: 'tool', tool_call_id: 'A', content: 'risultato A' };
  agent.messages = [
    { role: 'user', content: 'ciao' },
    assistantWithCalls('A', 'B'),
    rispostaA
  ];
  agent.sanitizeHistory();

  assert.strictEqual(agent.messages.length, 4);
  // La risposta vera di A resta al suo posto, intatta.
  assert.deepStrictEqual(agent.messages[2], rispostaA);
  // Lo stub di B arriva dopo la risposta di A.
  assert.strictEqual(agent.messages[3].role, 'tool');
  assert.strictEqual(agent.messages[3].tool_call_id, 'B');
});

test('storia già valida → resta identica', () => {
  const agent = makeAgent();
  const storia = [
    { role: 'user', content: 'leggi x' },
    assistantWithCalls('A'),
    { role: 'tool', tool_call_id: 'A', content: 'contenuto' },
    { role: 'assistant', content: 'fatto' }
  ];
  agent.messages = storia.map(m => ({ ...m }));
  const prima = JSON.parse(JSON.stringify(agent.messages));
  agent.sanitizeHistory();

  assert.deepStrictEqual(agent.messages, prima);
});

test('due assistant con tool_calls consecutivi entrambi monchi → entrambi riparati', () => {
  const agent = makeAgent();
  agent.messages = [
    { role: 'user', content: 'ciao' },
    assistantWithCalls('A'),
    assistantWithCalls('B')
  ];
  agent.sanitizeHistory();

  assert.strictEqual(agent.messages.length, 5);
  assert.strictEqual(agent.messages[1].role, 'assistant');
  assert.strictEqual(agent.messages[2].role, 'tool');
  assert.strictEqual(agent.messages[2].tool_call_id, 'A');
  assert.strictEqual(agent.messages[3].role, 'assistant');
  assert.strictEqual(agent.messages[4].role, 'tool');
  assert.strictEqual(agent.messages[4].tool_call_id, 'B');
});
