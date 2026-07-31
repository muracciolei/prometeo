// Test di src/context.js: contesto di progetto auto-caricato e catalogo skills.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadWorkspaceContext, listSkills, parseFrontmatter } = require('../src/context');
const { systemPrompt } = require('../src/agent');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prometheus-context-'));

test.after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function mkws(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

test('loadWorkspaceContext: senza file di contesto → null', () => {
  const ws = mkws('vuoto');
  assert.strictEqual(loadWorkspaceContext(ws), null);
});

test('loadWorkspaceContext: PROMETHEUS.md trovato e restituito', () => {
  const ws = mkws('con-prometheus');
  fs.writeFileSync(path.join(ws, 'PROMETHEUS.md'), '# Progetto\nUsa npm test.', 'utf8');
  const ctx = loadWorkspaceContext(ws);
  assert.strictEqual(ctx.name, 'PROMETHEUS.md');
  assert.match(ctx.text, /npm test/);
});

test('loadWorkspaceContext: priorità PROMETHEUS.md > legacy > CLAUDE.md', () => {
  const ws = mkws('priorita');
  fs.writeFileSync(path.join(ws, 'CLAUDE.md'), 'claude', 'utf8');
  fs.writeFileSync(path.join(ws, 'NVIDIACODE.md'), 'legacy', 'utf8');
  assert.strictEqual(loadWorkspaceContext(ws).name, 'NVIDIACODE.md');
  fs.writeFileSync(path.join(ws, 'PROMETHEUS.md'), 'nuovo', 'utf8');
  assert.strictEqual(loadWorkspaceContext(ws).name, 'PROMETHEUS.md');
});

test('loadWorkspaceContext: file enorme → troncato con avviso', () => {
  const ws = mkws('grande');
  fs.writeFileSync(path.join(ws, 'CLAUDE.md'), 'x'.repeat(20000), 'utf8');
  const ctx = loadWorkspaceContext(ws);
  assert.ok(ctx.text.length < 20000, 'troncato');
  assert.match(ctx.text, /troncato/);
});

test('loadWorkspaceContext: file vuoto → si passa al successivo', () => {
  const ws = mkws('vuoto-poi-pieno');
  fs.writeFileSync(path.join(ws, 'PROMETHEUS.md'), '   \n', 'utf8');
  fs.writeFileSync(path.join(ws, 'CLAUDE.md'), 'pieno', 'utf8');
  assert.strictEqual(loadWorkspaceContext(ws).name, 'CLAUDE.md');
});

test('parseFrontmatter: name e description estratti, apici rimossi', () => {
  const fm = parseFrontmatter('---\nname: mia-skill\ndescription: "Fa cose utili"\n---\ncorpo');
  assert.strictEqual(fm.name, 'mia-skill');
  assert.strictEqual(fm.description, 'Fa cose utili');
});

test('parseFrontmatter: senza frontmatter → oggetto vuoto', () => {
  assert.deepStrictEqual(parseFrontmatter('# Titolo\ntesto'), {});
});

test('listSkills: legge SKILL.md, ignora cartelle senza, deduplica fra directory', () => {
  const dirA = path.join(mkws('skills-utente'));
  const dirB = path.join(mkws('skills-serie'));
  fs.mkdirSync(path.join(dirA, 'alfa'), { recursive: true });
  fs.writeFileSync(path.join(dirA, 'alfa', 'SKILL.md'), '---\nname: alfa\ndescription: versione utente\n---\n', 'utf8');
  fs.mkdirSync(path.join(dirA, 'senza-skillmd'), { recursive: true }); // ignorata
  fs.mkdirSync(path.join(dirB, 'alfa'), { recursive: true });
  fs.writeFileSync(path.join(dirB, 'alfa', 'SKILL.md'), '---\nname: alfa\ndescription: versione di serie\n---\n', 'utf8');
  fs.mkdirSync(path.join(dirB, 'beta'), { recursive: true });
  fs.writeFileSync(path.join(dirB, 'beta', 'SKILL.md'), '# senza frontmatter', 'utf8');

  const skills = listSkills([dirA, dirB]);
  const byName = Object.fromEntries(skills.map(s => [s.name, s]));
  assert.strictEqual(skills.length, 2);
  assert.strictEqual(byName.alfa.description, 'versione utente', 'la prima directory vince');
  assert.strictEqual(byName.beta.description, '', 'fallback: nome cartella, descrizione vuota');
});

test('listSkills: directory inesistenti → lista vuota senza errori', () => {
  assert.deepStrictEqual(listSkills([path.join(tmp, 'non-esiste')]), []);
});

test('systemPrompt: gli extras finiscono in coda al prompt', () => {
  const p = systemPrompt('C:\\Wundev', 'it', '\n\nEXTRA-DI-PROVA');
  assert.match(p, /EXTRA-DI-PROVA$/);
  assert.match(p, /MINIMO codice necessario/, 'regola ponytail presente');
});

test('le skills di serie del repo sono valide e catalogate', () => {
  const shipped = listSkills([path.join(__dirname, '..', 'skills')]);
  const names = shipped.map(s => s.name).sort();
  assert.ok(names.includes('report-excel') && names.includes('landing-page'), `trovate: ${names}`);
  for (const s of shipped) assert.ok(s.description.length > 10, `descrizione di ${s.name}`);
});
