// Memoria persistente per workspace, ispirata a claude-mem ma in versione
// nativa leggera (zero dipendenze): i fatti DUREVOLI del progetto (decisioni,
// convenzioni, gotcha, preferenze dell'utente) vengono distillati dalla catena
// di modelli in PROMETHEUS-MEMORY.md nella radice del workspace, con merge
// intelligente sul contenuto esistente e un tetto di dimensione. Il file viene
// poi ricaricato nel system prompt (v. promptExtras in src/context.js).
//
// Chi orchestra la distillazione è src/server.js (persist/compactNow), che ha
// già streamChat sotto mano; qui vivono solo le parti pure e testabili.
const fs = require('fs');
const path = require('path');

const MEMORY_FILE = 'PROMETHEUS-MEMORY.md';
const MAX_MEMORY_CHARS = 6000;        // tetto del file: entra nel prompt a ogni giro
const MAX_MEMORY_INPUT_CHARS = 100000; // tetto della fetta di conversazione da distillare
const NOTHING_WORD = 'NIENTE';        // sentinella: il modello non ha trovato nulla di nuovo

// Legge la memoria del workspace (null se assente o vuota). Il troncamento è
// solo una rete di sicurezza per file modificati a mano: alla scrittura il
// tetto è già garantito da cleanMemoryOutput.
function loadProjectMemory(workspace) {
  let raw;
  try { raw = fs.readFileSync(path.join(workspace, MEMORY_FILE), 'utf8'); }
  catch { return null; }
  if (!raw.trim()) return null;
  const text = raw.length > MAX_MEMORY_CHARS
    ? raw.slice(0, MAX_MEMORY_CHARS) + '\n[…memoria troncata…]'
    : raw;
  return { text };
}

// System prompt della distillazione: il merge intelligente lo fa il modello,
// che riceve la memoria attuale e riscrive il file completo e aggiornato.
function memoryPrompt(existing) {
  return `Sei l'archivista della memoria di progetto di PROMETHEUS. Dalla conversazione che segue estrai SOLO i fatti DUREVOLI, utili anche nelle sessioni future su questo workspace:
- decisioni prese e loro motivazioni
- convenzioni, comandi e vincoli del progetto scoperti lavorando
- gotcha e trappole incontrate (bug noti, workaround, cose da non rifare)
- preferenze espresse dall'utente
ESCLUDI la cronaca della sessione: niente elenco delle modifiche fatte, niente stato temporaneo, niente contenuti di file rileggibili dal disco e MAI segreti (chiavi API, password, token).

MEMORIA ATTUALE (da aggiornare):
${existing && existing.trim() ? existing.trim() : '(vuota)'}

Rispondi con il TESTO COMPLETO e aggiornato del file di memoria, in Markdown puro senza recinzioni di codice: integra i fatti nuovi in quelli esistenti (unisci i duplicati, correggi i fatti superati, elimina ciò che non è più vero), scrivi nella lingua della memoria esistente o dell'utente, e resta sotto ${MAX_MEMORY_CHARS} caratteri sacrificando i fatti meno utili. Formato: titolo "# Memoria del progetto" e sezioni brevi con elenchi puntati.
Se la conversazione non contiene NULLA di durevole che manchi alla memoria attuale, rispondi con la sola parola ${NOTHING_WORD}.`;
}

// Pulisce la risposta del modello: via le recinzioni di codice, sentinella
// NIENTE → stringa vuota (= non scrivere), troncamento duro a fine riga come
// rete di sicurezza se il modello ha ignorato il tetto.
function cleanMemoryOutput(raw) {
  let text = String(raw || '').trim();
  const fenced = text.match(/^```[a-z]*\r?\n([\s\S]*?)\r?\n?```$/i);
  if (fenced) text = fenced[1].trim();
  if (!text || text.length < 10) return '';
  if (new RegExp('^' + NOTHING_WORD + '\\W*$', 'i').test(text)) return '';
  if (text.length > MAX_MEMORY_CHARS) {
    const cut = text.lastIndexOf('\n', MAX_MEMORY_CHARS);
    text = text.slice(0, cut > MAX_MEMORY_CHARS / 2 ? cut : MAX_MEMORY_CHARS).trimEnd();
  }
  return text;
}

// Fetta di conversazione da distillare: dai messaggi nuovi (da `from` in poi),
// senza MAI cominciare da un role:'tool' orfano (stessa regola di
// splitForCompact: si arretra fino all'assistant che porta i tool_calls) e con
// un tetto di caratteri che scarta i turni più vecchi mantenendo le coppie.
function sliceForMemory(messages, from, maxChars = MAX_MEMORY_INPUT_CHARS) {
  let start = Number.isInteger(from) && from > 0 ? from : 0;
  if (start > messages.length) start = 0; // storia rimpiazzata (es. compattata): riparti
  while (start > 0 && messages[start] && messages[start].role === 'tool') start--;
  let slice = messages.slice(start);
  const size = list => {
    let chars = 0;
    for (const m of list) { try { chars += JSON.stringify(m).length; } catch { /* ignora */ } }
    return chars;
  };
  while (slice.length > 2 && size(slice) > maxChars) {
    slice.shift(); // scarta il più vecchio…
    while (slice.length && slice[0].role === 'tool') slice.shift(); // …e i suoi tool orfani
  }
  return slice;
}

// Scrive la memoria nel workspace (il chiamante ha già validato il testo).
async function saveProjectMemory(workspace, text) {
  await fs.promises.writeFile(path.join(workspace, MEMORY_FILE), text.endsWith('\n') ? text : text + '\n', 'utf8');
}

module.exports = { MEMORY_FILE, MAX_MEMORY_CHARS, loadProjectMemory, memoryPrompt, cleanMemoryOutput, sliceForMemory, saveProjectMemory };
