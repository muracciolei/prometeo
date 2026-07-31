// Client per l'API NVIDIA NIM (OpenAI-compatibile) con streaming SSE e
// catena di fallback: se un modello fallisce (HTTP 4xx/5xx, timeout sul primo
// token, stream che si blocca) si passa automaticamente al successivo.
// I modelli falliti entrano in cooldown per non ripagare l'attesa a ogni messaggio.

const healthMap = new Map(); // modello -> timestamp fine cooldown

function inCooldown(model) {
  return (healthMap.get(model) || 0) > Date.now();
}
function markFailure(model, cooldownMs) {
  healthMap.set(model, Date.now() + cooldownMs);
}
function markSuccess(model) {
  healthMap.delete(model);
}
function healthSnapshot(models) {
  return models.map(m => ({
    model: m,
    cooldownUntil: healthMap.get(m) || null,
    inCooldown: inCooldown(m)
  }));
}

class ModelStreamError extends Error {
  constructor(message, { status = null, phase = 'request' } = {}) {
    super(message);
    this.name = 'ModelStreamError';
    this.status = status;
    this.phase = phase;
  }
}

/**
 * Esegue una chat completion in streaming provando i modelli della catena in ordine.
 * Per ogni modello si provano in sequenza tutte le chiavi API (nvapi, poi nvapi2):
 * solo quando il modello fallisce con TUTTE le chiavi si passa al successivo.
 * onEvent riceve: {type:'model_attempt'|'delta'|'reasoning'|'key_retry'|'fallback', ...}
 * Ritorna { model, content, reasoning, toolCalls, finishReason, usage }.
 */
async function streamChat({ messages, tools, onEvent, signal, config, apiKey, apiKeys, preferredModel, temperature }) {
  const keys = (apiKeys && apiKeys.length ? apiKeys : [apiKey]).filter(Boolean);
  if (!keys.length) throw new Error('Nessuna chiave API disponibile');

  const chain = [...config.models];
  let ordered = chain;
  if (preferredModel && chain.includes(preferredModel)) {
    ordered = [preferredModel, ...chain.filter(m => m !== preferredModel)];
  }
  const usable = ordered.filter(m => !inCooldown(m));
  const finalList = usable.length ? usable : ordered; // se tutto è in cooldown, riprova comunque

  let lastErr = null;
  for (const model of finalList) {
    let modelErr = null;
    for (let k = 0; k < keys.length; k++) {
      if (signal && signal.aborted) {
        const e = new Error('Interrotto dall\'utente');
        e.name = 'AbortError';
        throw e;
      }
      if (k > 0) {
        onEvent({ type: 'key_retry', model, keyIndex: k + 1, reason: String(modelErr && modelErr.message || '').slice(0, 200) });
      }
      onEvent({ type: 'model_attempt', model, keyIndex: k + 1 });
      try {
        const result = await attemptStream({ model, messages, tools, onEvent, signal, config, apiKey: keys[k], temperature });
        markSuccess(model);
        return { ...result, model };
      } catch (err) {
        if (err.name === 'AbortError' || (signal && signal.aborted)) throw err;
        modelErr = err;
      }
    }
    lastErr = modelErr;
    markFailure(model, config.cooldownMs);
    onEvent({
      type: 'fallback',
      from: model,
      reason: String(modelErr && modelErr.message || modelErr).slice(0, 300)
    });
  }
  throw new Error(
    'Tutti i modelli della catena hanno fallito (con tutte le chiavi API). Ultimo errore: ' + (lastErr ? lastErr.message : 'sconosciuto')
  );
}

async function attemptStream({ model, messages, tools, onEvent, signal, config, apiKey, temperature }) {
  const controller = new AbortController();
  let timeoutReason = null;
  const onOuterAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onOuterAbort, { once: true });

  let watchdog = setTimeout(() => {
    timeoutReason = `nessuna risposta entro ${Math.round(config.firstTokenTimeoutMs / 1000)}s (primo token)`;
    controller.abort();
  }, config.firstTokenTimeoutMs);

  const armIdle = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      timeoutReason = `stream bloccato per oltre ${Math.round(config.idleTimeoutMs / 1000)}s`;
      controller.abort();
    }, config.idleTimeoutMs);
  };

  const body = {
    model,
    messages,
    stream: true,
    max_tokens: config.maxTokens
  };
  if (tools && tools.length) body.tools = tools;
  if (typeof temperature === 'number') body.temperature = temperature;

  try {
    let res;
    try {
      res = await fetch(config.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream'
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });
    } catch (err) {
      throw wrapAbort(err, signal, timeoutReason);
    }

    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 400); } catch { /* corpo illeggibile */ }
      throw new ModelStreamError(`HTTP ${res.status}: ${detail || res.statusText}`, { status: res.status });
    }

    const state = {
      content: '',
      reasoning: '',
      toolCalls: new Map(), // index -> {id, name, args}
      finishReason: null,
      usage: null,
      gotEvent: false,  // almeno un evento SSE parsato con successo
      rawHead: ''       // primi byte grezzi, per diagnosticare risposte 200 anomale
    };

    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of res.body) {
        armIdle();
        const textChunk = decoder.decode(chunk, { stream: true });
        if (state.rawHead.length < 400) state.rawHead += textChunk.slice(0, 400 - state.rawHead.length);
        buffer += textChunk;
        let nl;
        while ((nl = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') continue;
          let json;
          try { json = JSON.parse(payload); } catch { continue; }
          state.gotEvent = true;
          consumeChunk(json, state, onEvent);
        }
      }
    } catch (err) {
      throw wrapAbort(err, signal, timeoutReason);
    }

    // Un 200 con body vuoto, JSON d'errore o solo keep-alive NON è un successo:
    // deve far scattare il fallback verso il modello successivo.
    if (!state.gotEvent) {
      const snippet = state.rawHead.trim().slice(0, 200);
      throw new ModelStreamError(
        snippet ? `Risposta 200 senza eventi SSE validi: ${snippet}` : 'Lo stream si è chiuso senza produrre alcun dato',
        { phase: 'stream' }
      );
    }

    const toolCalls = [...state.toolCalls.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, tc]) => tc)
      .filter(tc => tc.name);

    return {
      content: state.content,
      reasoning: state.reasoning,
      toolCalls,
      finishReason: state.finishReason,
      usage: state.usage
    };
  } finally {
    clearTimeout(watchdog);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

function consumeChunk(json, state, onEvent) {
  if (json.usage) state.usage = json.usage;
  const choice = json.choices && json.choices[0];
  if (!choice) return;
  if (choice.finish_reason) state.finishReason = choice.finish_reason;
  const delta = choice.delta || {};

  // Alcuni modelli usano reasoning_content (DeepSeek, Nemotron), altri reasoning (Mistral).
  const reasoningDelta = typeof delta.reasoning_content === 'string' && delta.reasoning_content
    ? delta.reasoning_content
    : (typeof delta.reasoning === 'string' && delta.reasoning ? delta.reasoning : null);
  if (reasoningDelta) {
    state.reasoning += reasoningDelta;
    onEvent({ type: 'reasoning', text: reasoningDelta });
  }
  if (typeof delta.content === 'string' && delta.content) {
    state.content += delta.content;
    onEvent({ type: 'delta', text: delta.content });
  }
  if (Array.isArray(delta.tool_calls)) {
    for (const tc of delta.tool_calls) {
      const idx = typeof tc.index === 'number' ? tc.index : 0;
      if (!state.toolCalls.has(idx)) {
        state.toolCalls.set(idx, { id: tc.id || `call_${idx}_${json.id || 'x'}`, name: '', args: '' });
      }
      const entry = state.toolCalls.get(idx);
      if (tc.id) entry.id = tc.id;
      if (tc.function) {
        if (tc.function.name) entry.name += tc.function.name;
        if (tc.function.arguments) entry.args += tc.function.arguments;
      }
    }
  }
}

function wrapAbort(err, signal, timeoutReason) {
  if (signal && signal.aborted) {
    const e = new Error('Interrotto dall\'utente');
    e.name = 'AbortError';
    return e;
  }
  if (timeoutReason) {
    return new ModelStreamError(timeoutReason, { phase: 'timeout' });
  }
  return err;
}

module.exports = { streamChat, healthSnapshot, markFailure, markSuccess };
