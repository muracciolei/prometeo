// Persistenza delle sessioni di chat su disco (cartella ./sessions, un JSON per sessione).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ROOT } = require('./config');

const DIR = path.join(ROOT, 'sessions');

async function ensureDir() {
  await fsp.mkdir(DIR, { recursive: true });
}

// Le nuove sessioni usano il prefisso prm-; i vecchi id (nvc-, wc-) restano caricabili.
function newSessionId() {
  return 'prm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

async function saveSession(session) {
  await ensureDir();
  const file = path.join(DIR, session.id + '.json');
  await fsp.writeFile(file, JSON.stringify(session, null, 2), 'utf8');
}

async function loadSession(id) {
  const safe = String(id).replace(/[^a-z0-9\-]/gi, '');
  const file = path.join(DIR, safe + '.json');
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

async function listSessions() {
  await ensureDir();
  const files = (await fsp.readdir(DIR)).filter(f => f.endsWith('.json'));
  const sessions = [];
  for (const f of files) {
    try {
      const s = JSON.parse(await fsp.readFile(path.join(DIR, f), 'utf8'));
      sessions.push({ id: s.id, title: s.title || 'Sessione', updatedAt: s.updatedAt || 0, workspace: s.workspace, mode: s.mode || 'single' });
    } catch { /* file corrotto: salta */ }
  }
  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  return sessions.slice(0, 50);
}

async function deleteSession(id) {
  const safe = String(id).replace(/[^a-z0-9\-]/gi, '');
  try { await fsp.unlink(path.join(DIR, safe + '.json')); } catch { /* già assente */ }
}

module.exports = { newSessionId, saveSession, loadSession, listSessions, deleteSession };
