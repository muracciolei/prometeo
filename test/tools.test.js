// Test di src/tools.js: edit_file (trappola replace), guardie di workspace
// e checkpoint pre-modifica per /revert.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { executeTool, isInsideWorkspace, touchesOutsideWorkspace } = require('../src/tools');

// Fixture temporanee: workspace e cartella checkpoint isolati, puliti alla fine.
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nvcode-tools-'));
const wsDir = path.join(tmpRoot, 'ws');
const ckDir = path.join(tmpRoot, 'checkpoints');
fs.mkdirSync(wsDir, { recursive: true });
fs.mkdirSync(ckDir, { recursive: true });

test.after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function makeCtx() {
  return { workspace: wsDir, checkpoints: [], checkpointDir: ckDir };
}

// ---------- a. edit_file ----------

test('edit_file: sostituzione singola ok', async () => {
  const file = path.join(wsDir, 'singolo.txt');
  fs.writeFileSync(file, 'ciao mondo', 'utf8');
  const out = await executeTool('edit_file', { path: file, old_string: 'mondo', new_string: 'terra' }, makeCtx());
  assert.ok(!out.startsWith('ERRORE'), out);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'ciao terra');
});

test('edit_file: 0 occorrenze → errore che invita a rileggere il file', async () => {
  const file = path.join(wsDir, 'zero.txt');
  fs.writeFileSync(file, 'ciao mondo', 'utf8');
  const out = await executeTool('edit_file', { path: file, old_string: 'assente', new_string: 'x' }, makeCtx());
  assert.ok(out.startsWith('ERRORE'), out);
  assert.match(out, /[Rr]ileggi/);
  // Il file non deve essere stato toccato.
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'ciao mondo');
});

test('edit_file: 2 occorrenze senza replace_all → errore col conteggio', async () => {
  const file = path.join(wsDir, 'doppio.txt');
  fs.writeFileSync(file, 'foo bar foo', 'utf8');
  const out = await executeTool('edit_file', { path: file, old_string: 'foo', new_string: 'baz' }, makeCtx());
  assert.ok(out.startsWith('ERRORE'), out);
  assert.match(out, /2/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'foo bar foo');
});

test('edit_file: replace_all → tutte le occorrenze sostituite', async () => {
  const file = path.join(wsDir, 'tutti.txt');
  fs.writeFileSync(file, 'foo bar foo baz foo', 'utf8');
  const out = await executeTool('edit_file', { path: file, old_string: 'foo', new_string: 'qux', replace_all: true }, makeCtx());
  assert.ok(!out.startsWith('ERRORE'), out);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'qux bar qux baz qux');
});

test('edit_file: new_string con $& e $$ resta letterale (trappola replace)', async () => {
  const file = path.join(wsDir, 'dollari.txt');
  fs.writeFileSync(file, 'prezzo: VALORE fine', 'utf8');
  const out = await executeTool('edit_file', { path: file, old_string: 'VALORE', new_string: 'costa $& ovvero $$10' }, makeCtx());
  assert.ok(!out.startsWith('ERRORE'), out);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'prezzo: costa $& ovvero $$10 fine');
});

// ---------- b. isInsideWorkspace ----------

test('isInsideWorkspace: percorso relativo interno → true', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(isInsideWorkspace('sub\\file.txt', ws), true);
});

test('isInsideWorkspace: il workspace stesso → true', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(isInsideWorkspace(ws, ws), true);
});

test('isInsideWorkspace: percorso assoluto esterno → false', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(isInsideWorkspace('C:\\altrove\\x', ws), false);
});

test('isInsideWorkspace: ..\\evaso.txt → false', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(isInsideWorkspace('..\\evaso.txt', ws), false);
});

test('isInsideWorkspace: confronto case-insensitive → true', () => {
  assert.strictEqual(isInsideWorkspace('C:\\TMP\\WS\\file.txt', 'c:\\tmp\\ws'), true);
});

// ---------- c. touchesOutsideWorkspace ----------

test('touchesOutsideWorkspace: write_file con path esterno → true', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(touchesOutsideWorkspace('write_file', { path: 'C:\\altrove\\x.txt' }, ws), true);
});

test('touchesOutsideWorkspace: edit_file con path interno → false', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(touchesOutsideWorkspace('edit_file', { path: 'sub\\x.txt' }, ws), false);
});

test('touchesOutsideWorkspace: run_command senza cwd → false', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(touchesOutsideWorkspace('run_command', { command: 'dir' }, ws), false);
});

test('touchesOutsideWorkspace: run_command con cwd esterno → true', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(touchesOutsideWorkspace('run_command', { command: 'dir', cwd: 'C:\\altrove' }, ws), true);
});

test('touchesOutsideWorkspace: read_file con path esterno → false (tool di lettura)', () => {
  const ws = 'C:\\tmp\\ws';
  assert.strictEqual(touchesOutsideWorkspace('read_file', { path: 'C:\\altrove\\x.txt' }, ws), false);
});

// ---------- d. checkpoint ----------

test('checkpoint: write_file su file esistente → backup con il contenuto pre-modifica', async () => {
  const file = path.join(wsDir, 'esistente.txt');
  fs.writeFileSync(file, 'contenuto originale', 'utf8');
  const ctx = makeCtx();
  await executeTool('write_file', { path: file, content: 'contenuto nuovo' }, ctx);

  assert.strictEqual(ctx.checkpoints.length, 1);
  const cp = ctx.checkpoints[0];
  assert.strictEqual(cp.file, file);
  assert.strictEqual(cp.tool, 'write_file');
  assert.ok(cp.backup, 'backup atteso non-null per file esistente');
  assert.strictEqual(fs.readFileSync(cp.backup, 'utf8'), 'contenuto originale');
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'contenuto nuovo');
});

test('checkpoint: write_file su file nuovo → backup null', async () => {
  const file = path.join(wsDir, 'nuovo.txt');
  const ctx = makeCtx();
  await executeTool('write_file', { path: file, content: 'appena nato' }, ctx);

  assert.strictEqual(ctx.checkpoints.length, 1);
  assert.strictEqual(ctx.checkpoints[0].backup, null);
  assert.strictEqual(ctx.checkpoints[0].file, file);
});

test('checkpoint: edit_file → backup con il contenuto precedente', async () => {
  const file = path.join(wsDir, 'editato.txt');
  fs.writeFileSync(file, 'vecchio testo qui', 'utf8');
  const ctx = makeCtx();
  await executeTool('edit_file', { path: file, old_string: 'vecchio', new_string: 'nuovo' }, ctx);

  assert.strictEqual(ctx.checkpoints.length, 1);
  const cp = ctx.checkpoints[0];
  assert.strictEqual(cp.tool, 'edit_file');
  assert.ok(cp.backup, 'backup atteso non-null');
  assert.strictEqual(fs.readFileSync(cp.backup, 'utf8'), 'vecchio testo qui');
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'nuovo testo qui');
});

// ---------- e. read_file su binari (markitdown) ----------
// PROMETHEUS_MARKITDOWN puntato su un comando inesistente rende il test
// deterministico: non dipende da Python/markitdown installati sulla macchina.

test('read_file: binario con markitdown assente → errore con istruzioni pip install', async () => {
  const file = path.join(wsDir, 'documento.pdf');
  fs.writeFileSync(file, '%PDF-1.4 finto');
  process.env.PROMETHEUS_MARKITDOWN = 'comando-markitdown-inesistente-xyz';
  try {
    const out = await executeTool('read_file', { path: file }, makeCtx());
    assert.ok(out.startsWith('ERRORE'), out);
    assert.match(out, /pip install markitdown/);
  } finally {
    delete process.env.PROMETHEUS_MARKITDOWN;
  }
});

test('read_file: estensione binaria maiuscola (.XLSX) → instradata comunque su markitdown', async () => {
  const file = path.join(wsDir, 'TABELLA.XLSX');
  fs.writeFileSync(file, 'finto xlsx');
  process.env.PROMETHEUS_MARKITDOWN = 'comando-markitdown-inesistente-xyz';
  try {
    const out = await executeTool('read_file', { path: file }, makeCtx());
    assert.ok(out.startsWith('ERRORE'), out);
    assert.match(out, /markitdown/);
  } finally {
    delete process.env.PROMETHEUS_MARKITDOWN;
  }
});

test('read_file: file di testo NON passa da markitdown anche se il comando è rotto', async () => {
  const file = path.join(wsDir, 'normale.txt');
  fs.writeFileSync(file, 'testo normale con àccènti', 'utf8');
  process.env.PROMETHEUS_MARKITDOWN = 'comando-markitdown-inesistente-xyz';
  try {
    const out = await executeTool('read_file', { path: file }, makeCtx());
    assert.strictEqual(out, 'testo normale con àccènti');
  } finally {
    delete process.env.PROMETHEUS_MARKITDOWN;
  }
});
