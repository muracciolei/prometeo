// Contesto di progetto, memoria e Skills per il system prompt dell'agente.
//
// - loadWorkspaceContext: se nel workspace c'è un file di contesto (PROMETHEUS.md
//   generato da /init, i legacy NVIDIACODE.md/WUNDERCODE.md, o un CLAUDE.md),
//   viene iniettato nel system prompt — stesso pattern di Claude Code con CLAUDE.md.
// - memoria di progetto: PROMETHEUS-MEMORY.md (fatti durevoli distillati dalle
//   sessioni precedenti, v. src/memory.js) entra nel prompt accanto al contesto.
// - listSkills: elenca le skills (cartelle con dentro SKILL.md, stesso formato di
//   https://github.com/anthropics/skills — frontmatter YAML con name/description).
//   Si cercano in DATA_ROOT/skills (le tue, accanto all'exe o nella repo) e in
//   APP_ROOT/skills (quelle di serie dentro il pacchetto); a parità di nome
//   vince quella dell'utente.
const fs = require('fs');
const path = require('path');
const { APP_ROOT, DATA_ROOT } = require('./config');
const { MEMORY_FILE, loadProjectMemory } = require('./memory');

const CONTEXT_FILES = ['PROMETHEUS.md', 'NVIDIACODE.md', 'WUNDERCODE.md', 'CLAUDE.md'];
const MAX_CONTEXT_CHARS = 8000;   // il file entra nel prompt a ogni giro: tetto prudente
const MAX_SKILL_HEAD = 2000;      // basta per il frontmatter

function loadWorkspaceContext(workspace) {
  for (const name of CONTEXT_FILES) {
    let raw;
    try { raw = fs.readFileSync(path.join(workspace, name), 'utf8'); }
    catch { continue; }
    if (!raw.trim()) continue;
    const text = raw.length > MAX_CONTEXT_CHARS
      ? raw.slice(0, MAX_CONTEXT_CHARS) + '\n[…contesto troncato: leggi il file completo con read_file se serve…]'
      : raw;
    return { name, text };
  }
  return null;
}

// Parser minimale del frontmatter YAML (solo chiavi piatte "chiave: valore"):
// evita una dipendenza YAML per due campi.
function parseFrontmatter(head) {
  const out = {};
  const lines = head.split('\n');
  if ((lines[0] || '').trim() !== '---') return out;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '---') break;
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.+)\s*$/);
    if (m) out[m[1].toLowerCase()] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

function listSkills(dirs) {
  const roots = dirs || [path.join(DATA_ROOT, 'skills'), path.join(APP_ROOT, 'skills')];
  const seen = new Map(); // nome cartella -> {name, description, file}
  for (const dir of roots) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory() || seen.has(e.name)) continue;
      const file = path.join(dir, e.name, 'SKILL.md');
      let head;
      try { head = fs.readFileSync(file, 'utf8').slice(0, MAX_SKILL_HEAD); }
      catch { continue; /* cartella senza SKILL.md: non è una skill */ }
      const fm = parseFrontmatter(head);
      seen.set(e.name, {
        name: fm.name || e.name,
        description: fm.description || '',
        file
      });
    }
  }
  return [...seen.values()];
}

// Blocco extra da appendere al system prompt dell'agente (stringa vuota se
// non c'è nulla): contesto del progetto + memoria + elenco delle skills.
// opts.memory: false = memoria disattivata dalle impostazioni (config.projectMemory).
function promptExtras(workspace, opts = {}) {
  let out = '';
  const ctx = loadWorkspaceContext(workspace);
  if (ctx) {
    out += `\n\nCONTESTO DEL PROGETTO (dal file ${ctx.name} nel workspace — rispetta le sue convenzioni e i suoi comandi):\n${ctx.text}`;
  }
  if (opts.memory !== false) {
    const mem = loadProjectMemory(workspace);
    if (mem) {
      out += `\n\nMEMORIA DEL PROGETTO (${MEMORY_FILE} — fatti durevoli distillati dalle sessioni precedenti in questo workspace; fidati ma, in caso di dubbio, verifica sul codice):\n${mem.text}`;
    }
  }
  const skills = listSkills();
  if (skills.length) {
    out += '\n\nSKILLS DISPONIBILI — guide operative passo-passo. Quando il compito corrisponde a una skill, PRIMA leggi il suo file con read_file e poi segui le istruzioni:\n'
      + skills.map(s => `- ${s.name}${s.description ? ': ' + s.description : ''} → ${s.file}`).join('\n');
  }
  return out;
}

module.exports = { loadWorkspaceContext, listSkills, promptExtras, parseFrontmatter, CONTEXT_FILES };
