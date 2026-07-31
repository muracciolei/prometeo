// I tool dell'agente PROMETHEUS: lettura/scrittura/modifica file, esplorazione
// del filesystem, ricerca e comandi PowerShell. Stile Claude Code: i tool in
// sola lettura sono liberi, quelli che modificano lo stato richiedono permesso.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const { DATA_ROOT } = require('./config');

const NEEDS_APPROVAL = new Set(['write_file', 'edit_file', 'run_command']);

// Checkpoint per /revert: copia del file com'era prima di ogni write/edit.
const CHECKPOINT_DIR = path.join(DATA_ROOT, 'sessions', 'checkpoints');
const MAX_CHECKPOINTS = 50;

// Il percorso (assoluto o relativo) cade dentro il workspace?
// Confronto case-insensitive: su Windows i path non distinguono le maiuscole.
function isInsideWorkspace(p, workspace) {
  const abs = path.resolve(workspace, p || '.');
  const root = path.resolve(workspace);
  const a = abs.toLowerCase();
  const r = root.toLowerCase();
  return a === r || a.startsWith(r + path.sep);
}

// Guardia di sicurezza: i tool che scrivono o eseguono fuori dal workspace
// richiedono SEMPRE il permesso dell'utente, anche in modalità auto.
// Limite noto: per run_command si controlla solo la cwd, non il contenuto del comando.
function touchesOutsideWorkspace(name, args, workspace) {
  if (name === 'write_file' || name === 'edit_file') return !isInsideWorkspace((args && args.path) || '', workspace);
  if (name === 'run_command') return !isInsideWorkspace((args && args.cwd) || '', workspace);
  return false;
}

// Salva una copia del file prima di modificarlo (backup null = il file non
// esisteva, quindi il revert lo cancella). Se il backup fallisce NON si
// registra il checkpoint: meglio nessun revert che un revert distruttivo.
async function saveCheckpoint(file, toolName, ctx) {
  if (!ctx || !Array.isArray(ctx.checkpoints)) return;
  const dir = ctx.checkpointDir || CHECKPOINT_DIR;
  let exists = false;
  try { exists = (await fsp.stat(file)).isFile(); } catch { /* file nuovo */ }
  let backup = null;
  if (exists) {
    try {
      await fsp.mkdir(dir, { recursive: true });
      backup = path.join(dir, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${path.basename(file)}`);
      await fsp.copyFile(file, backup);
    } catch { return; }
  }
  ctx.checkpoints.push({ file, backup, tool: toolName, ts: Date.now() });
  while (ctx.checkpoints.length > MAX_CHECKPOINTS) {
    const old = ctx.checkpoints.shift();
    if (old.backup) fsp.unlink(old.backup).catch(() => { /* già assente */ });
  }
}

const MAX_READ_BYTES = 60_000;
const MAX_TOOL_OUTPUT = 30_000;
const SKIP_DIRS = new Set(['node_modules', '.git', 'bin', 'obj', 'dist', 'build', '.next', '__pycache__', '.venv', 'venv']);

// --- Lettura binari via markitdown ------------------------------------------
// read_file delega a markitdown (Microsoft, MIT — CLI Python) la conversione in
// Markdown di PDF, Office e immagini. Nessuna dipendenza npm: si invoca la CLI
// come sottoprocesso; se Python o markitdown mancano, errore chiaro con le
// istruzioni di installazione. Le estensioni immagine sono solo quelle che
// l'ImageConverter di markitdown accetta davvero (jpg/jpeg/png).
const MARKITDOWN_EXTS = new Set(['.pdf', '.docx', '.xlsx', '.xls', '.pptx', '.jpg', '.jpeg', '.png']);
const MARKITDOWN_TIMEOUT_MS = 120_000;
const MARKITDOWN_MAX_OUT = 2_000_000; // markdown grezzo accumulato (poi troncato a MAX_READ_BYTES)
const MARKITDOWN_HELP = 'Installa Python 3 e poi esegui: pip install markitdown[all] (i converter PDF/Office sono extra opzionali, il pacchetto base non basta).';

// Candidati da provare in ordine: entry point installato da pip, poi python/py
// col modulo. PROMETHEUS_MARKITDOWN (env) forza un unico comando: serve ai test
// e a chi ha Python fuori dal PATH.
function markitdownCandidates() {
  const override = process.env.PROMETHEUS_MARKITDOWN;
  if (override) return [{ cmd: override, args: [] }];
  return [
    { cmd: 'markitdown', args: [] },
    { cmd: 'python', args: ['-m', 'markitdown'] },
    { cmd: 'py', args: ['-m', 'markitdown'] }
  ];
}

// Un tentativo di conversione. status: 'ok' | 'missing' (comando o modulo
// assente → prova il candidato successivo) | 'failed' (errore reale → fermati).
function markitdownAttempt(cmd, args, file) {
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(cmd, [...args, file], {
        windowsHide: true,
        // Senza PYTHONIOENCODING la print() di markitdown userebbe la codepage
        // di sistema (cp1252) corrompendo gli accenti nel Markdown.
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
      });
    } catch {
      return resolve({ status: 'missing' });
    }
    let out = '';
    let errOut = '';
    let settled = false;
    let timedOut = false;
    const done = r => { if (!settled) { settled = true; clearTimeout(killer); resolve(r); } };
    child.stdout.on('data', c => { if (out.length < MARKITDOWN_MAX_OUT) out += c.toString('utf8'); });
    child.stderr.on('data', c => { if (errOut.length < 10_000) errOut += c.toString('utf8'); });

    // Stesso schema di run_command: taskkill /T uccide l'intero albero (per le
    // immagini markitdown può lanciare exiftool come figlio).
    const killer = setTimeout(() => {
      timedOut = true;
      try { spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }); } catch { /* già morto */ }
    }, MARKITDOWN_TIMEOUT_MS);

    const finish = code => {
      if (timedOut) return done({ status: 'failed', detail: `timeout dopo ${MARKITDOWN_TIMEOUT_MS / 1000} secondi` });
      if (code === 0) return done({ status: 'ok', markdown: out });
      // 9009 = stub Microsoft Store "Python non trovato"; "No module named" =
      // Python c'è ma markitdown no. In entrambi i casi il candidato è inutile.
      if (code === 9009 || /No module named/i.test(errOut)) return done({ status: 'missing' });
      return done({ status: 'failed', detail: (errOut || out).trim().slice(0, 500) || `exit code ${code}` });
    };

    child.on('error', () => done({ status: 'missing' })); // ENOENT: comando non trovato
    child.on('close', finish);
    // Cintura di sicurezza come in run_command: se 'close' non arriva (pipe
    // ereditati da figli orfani), risolvi comunque poco dopo l'uscita.
    child.on('exit', code => { setTimeout(() => finish(code), 2000); });
  });
}

// Converte un file binario in Markdown provando i candidati in ordine.
async function convertiConMarkitdown(file) {
  for (const { cmd, args } of markitdownCandidates()) {
    const r = await markitdownAttempt(cmd, args, file);
    if (r.status === 'ok') return { ok: true, markdown: r.markdown };
    if (r.status === 'failed') return { ok: false, error: `ERRORE: conversione markitdown fallita per ${file}: ${r.detail}` };
  }
  return { ok: false, error: `ERRORE: ${path.basename(file)} è un file binario e markitdown non è disponibile. ${MARKITDOWN_HELP}` };
}

const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Legge un file dal disco. I file di testo tornano così come sono; PDF, DOCX, XLSX, PPTX e immagini (jpg/png) vengono convertiti in Markdown tramite markitdown. Usa sempre questo tool prima di modificare un file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Percorso del file (assoluto o relativo al workspace)' },
          offset: { type: 'integer', description: 'Riga da cui iniziare (1-based, opzionale)' },
          limit: { type: 'integer', description: 'Numero massimo di righe da leggere (opzionale)' }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Crea o sovrascrive un file con il contenuto dato. Crea automaticamente le cartelle mancanti.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Percorso del file' },
          content: { type: 'string', description: 'Contenuto completo del file' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Sostituisce una stringa esatta in un file. old_string deve comparire esattamente una volta (o usa replace_all).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          old_string: { type: 'string', description: 'Testo esatto da sostituire' },
          new_string: { type: 'string', description: 'Nuovo testo' },
          replace_all: { type: 'boolean', description: 'Sostituisci tutte le occorrenze (default false)' }
        },
        required: ['path', 'old_string', 'new_string']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'Elenca file e cartelle di una directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory da elencare (default: workspace)' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'glob',
      description: 'Trova file per pattern glob, es. "**/*.js" oppure "src/**/*.ts". Relativo al workspace.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string' }
        },
        required: ['pattern']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'grep',
      description: 'Cerca un\'espressione regolare nei file di testo del workspace. Restituisce percorso:riga: testo.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Espressione regolare' },
          path: { type: 'string', description: 'Directory in cui cercare (default: workspace)' },
          extension: { type: 'string', description: 'Filtra per estensione, es. ".js" (opzionale)' }
        },
        required: ['pattern']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Esegue un comando PowerShell nel workspace e restituisce stdout/stderr. Timeout 120 secondi.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Comando PowerShell da eseguire' },
          cwd: { type: 'string', description: 'Directory di lavoro (default: workspace)' }
        },
        required: ['command']
      }
    }
  }
];

function resolvePath(p, workspace) {
  if (!p) return workspace;
  return path.isAbsolute(p) ? path.normalize(p) : path.join(workspace, p);
}

function truncate(text, max = MAX_TOOL_OUTPUT) {
  if (text.length <= max) return text;
  return text.slice(0, max) + `\n... [output troncato: ${text.length - max} caratteri omessi]`;
}

async function executeTool(name, args, ctx) {
  switch (name) {
    case 'read_file': return toolReadFile(args, ctx);
    case 'write_file': return toolWriteFile(args, ctx);
    case 'edit_file': return toolEditFile(args, ctx);
    case 'list_dir': return toolListDir(args, ctx);
    case 'glob': return toolGlob(args, ctx);
    case 'grep': return toolGrep(args, ctx);
    case 'run_command': return toolRunCommand(args, ctx);
    default: return `ERRORE: tool sconosciuto "${name}"`;
  }
}

async function toolReadFile({ path: p, offset, limit }, ctx) {
  const file = resolvePath(p, ctx.workspace);
  const stat = await fsp.stat(file);
  if (stat.isDirectory()) return `ERRORE: ${file} è una directory, usa list_dir.`;
  let text;
  let header = '';
  if (MARKITDOWN_EXTS.has(path.extname(file).toLowerCase())) {
    const conv = await convertiConMarkitdown(file);
    if (!conv.ok) return conv.error;
    text = conv.markdown.trim();
    if (!text) return `[markitdown non ha estratto testo da ${path.basename(file)}]`;
    header = `[${path.basename(file)} convertito in Markdown da markitdown]\n`;
  } else {
    text = await fsp.readFile(file, 'utf8');
  }
  if (offset || limit) {
    const lines = text.split('\n');
    const start = Math.max(0, (offset || 1) - 1);
    const end = limit ? start + limit : lines.length;
    text = lines.slice(start, end).map((l, i) => `${start + i + 1}: ${l}`).join('\n');
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_READ_BYTES) {
    text = text.slice(0, MAX_READ_BYTES) + '\n... [file troncato, usa offset/limit per leggere il resto]';
  }
  return text ? header + text : '[file vuoto]';
}

async function toolWriteFile({ path: p, content }, ctx) {
  const file = resolvePath(p, ctx.workspace);
  await saveCheckpoint(file, 'write_file', ctx);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, content ?? '', 'utf8');
  return `Scritto ${Buffer.byteLength(content ?? '', 'utf8')} byte in ${file}`;
}

async function toolEditFile({ path: p, old_string, new_string, replace_all }, ctx) {
  const file = resolvePath(p, ctx.workspace);
  const text = await fsp.readFile(file, 'utf8');
  if (!old_string) return 'ERRORE: old_string vuoto.';
  const count = text.split(old_string).length - 1;
  if (count === 0) return `ERRORE: la stringa da sostituire non è presente in ${file}. Rileggi il file con read_file.`;
  if (count > 1 && !replace_all) {
    return `ERRORE: la stringa compare ${count} volte in ${file}. Rendi old_string univoco o usa replace_all=true.`;
  }
  // split/join in entrambi i rami: replace() interpreterebbe $$, $& ecc. in new_string.
  const updated = text.split(old_string).join(new_string);
  await saveCheckpoint(file, 'edit_file', ctx);
  await fsp.writeFile(file, updated, 'utf8');
  return `Modificato ${file}: ${replace_all ? count : 1} sostituzione/i effettuata/e.`;
}

async function toolListDir({ path: p }, ctx) {
  const dir = resolvePath(p, ctx.workspace);
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const lines = [];
  for (const e of entries.slice(0, 300)) {
    if (e.isDirectory()) lines.push(`[DIR]  ${e.name}`);
    else {
      let size = '';
      try { size = ` (${(await fsp.stat(path.join(dir, e.name))).size} byte)`; } catch { /* ignora */ }
      lines.push(`[FILE] ${e.name}${size}`);
    }
  }
  if (entries.length > 300) lines.push(`... e altri ${entries.length - 300} elementi`);
  return lines.join('\n') || '[directory vuota]';
}

async function toolGlob({ pattern }, ctx) {
  const results = [];
  try {
    const excludeFn = d => {
      const name = typeof d === 'string' ? path.basename(d) : d.name;
      return SKIP_DIRS.has(name);
    };
    for await (const entry of fsp.glob(pattern, { cwd: ctx.workspace, exclude: excludeFn })) {
      results.push(entry);
      if (results.length >= 300) break;
    }
  } catch (err) {
    return `ERRORE glob: ${err.message}`;
  }
  return results.length ? results.join('\n') : '[nessun file corrispondente]';
}

async function toolGrep({ pattern, path: p, extension }, ctx) {
  let regex;
  try { regex = new RegExp(pattern); } catch (err) { return `ERRORE: regex non valida: ${err.message}`; }
  const root = resolvePath(p, ctx.workspace);
  const matches = [];
  let scanned = 0;

  async function walk(dir) {
    if (matches.length >= 150 || scanned >= 3000) return;
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (matches.length >= 150 || scanned >= 3000) return;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) await walk(full);
      } else if (!extension || e.name.endsWith(extension)) {
        scanned++;
        try {
          const stat = await fsp.stat(full);
          if (stat.size > 1_500_000) continue;
          const text = await fsp.readFile(full, 'utf8');
          if (text.includes('\u0000')) continue; // binario
          const lines = text.split('\n');
          for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i])) {
              matches.push(`${full}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
              if (matches.length >= 150) break;
            }
          }
        } catch { /* file illeggibile: salta */ }
      }
    }
  }

  await walk(root);
  return matches.length ? matches.join('\n') : '[nessuna corrispondenza]';
}

function toolRunCommand({ command, cwd }, ctx) {
  return new Promise(resolve => {
    const workDir = resolvePath(cwd, ctx.workspace);
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], {
      cwd: workDir,
      windowsHide: true
    });
    let out = '';
    let settled = false;
    let timedOut = false;
    const cap = chunk => { if (out.length < MAX_TOOL_OUTPUT * 2) out += chunk.toString('utf8'); };
    child.stdout.on('data', cap);
    child.stderr.on('data', cap);

    const finish = code => {
      if (settled) return;
      settled = true;
      clearTimeout(killer);
      const suffix = timedOut ? '\n[TIMEOUT: comando interrotto dopo 120 secondi]' : '';
      resolve(truncate((out.trim() || '[nessun output]') + suffix) + `\n[exit code: ${code}]`);
    };

    // taskkill /T uccide l'intero albero (powershell + figli), altrimenti i
    // figli sopravvissuti terrebbero aperti i pipe e 'close' non arriverebbe mai.
    const killer = setTimeout(() => {
      timedOut = true;
      try { spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }); } catch { /* già morto */ }
    }, 120_000);

    child.on('error', err => {
      if (settled) return;
      settled = true;
      clearTimeout(killer);
      resolve(`ERRORE avvio comando: ${err.message}`);
    });
    child.on('close', code => finish(code));
    // Cintura di sicurezza: se 'close' non arriva (pipe ereditati da processi
    // orfani), risolvi comunque poco dopo l'uscita del processo principale.
    child.on('exit', code => { setTimeout(() => finish(code), 2000); });
  });
}

module.exports = {
  TOOL_DEFS, NEEDS_APPROVAL, executeTool, truncate,
  isInsideWorkspace, touchesOutsideWorkspace, CHECKPOINT_DIR
};
