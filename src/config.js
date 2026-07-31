// Configurazione di PROMETHEUS: chiavi API + impostazioni con default sensati.
// APP_ROOT = dove vive il codice (ui/, node_modules/) — dentro resources/app nel build packaged.
// DATA_ROOT = dove vivono chiavi, config e sessioni — accanto all'exe nel build packaged.
const fs = require('fs');
const path = require('path');

const APP_ROOT = path.join(__dirname, '..');

function resolveDataRoot() {
  if (process.env.PROMETHEUS_HOME) return process.env.PROMETHEUS_HOME;
  if (process.env.NVIDIACODE_HOME) return process.env.NVIDIACODE_HOME;   // legacy (era NVIDIA CODE)
  if (process.env.WUNDERCODE_HOME) return process.env.WUNDERCODE_HOME;   // legacy (era WunderCode)
  const lower = __dirname.toLowerCase();
  const packaged = lower.includes('app.asar') || lower.includes(path.sep + 'resources' + path.sep + 'app');
  if (packaged) return path.dirname(process.execPath);
  return APP_ROOT;
}

const DATA_ROOT = resolveDataRoot();

// File di configurazione: prometheus.config.json. I vecchi nomi
// nvidiacode.config.json e wundercode.config.json (pre-rebranding) restano
// letti come riserva e il primo esistente viene copiato sul nome nuovo al
// primo avvio; i salvataggi scrivono solo il nuovo.
const CONFIG_NAME = 'prometheus.config.json';
const LEGACY_CONFIG_NAMES = ['nvidiacode.config.json', 'wundercode.config.json'];

const LINGUE = ['en', 'it', 'es', 'pt', 'fr', 'de'];

// Lingua di partenza dal locale di sistema (it-IT -> it); fuori dalle sei, inglese.
function linguaDiSistema() {
  let loc = '';
  try { loc = Intl.DateTimeFormat().resolvedOptions().locale || ''; } catch { /* ICU ridotto */ }
  const due = loc.slice(0, 2).toLowerCase();
  return LINGUE.includes(due) ? due : 'en';
}

function readUserConfig() {
  for (const name of [CONFIG_NAME, ...LEGACY_CONFIG_NAMES]) {
    try { return JSON.parse(fs.readFileSync(path.join(DATA_ROOT, name), 'utf8')); }
    catch { /* assente o corrotta: prova la successiva */ }
  }
  return {};
}

// Migrazione una tantum: se esiste solo una config legacy, copiala sul nome nuovo.
try {
  const nuovo = path.join(DATA_ROOT, CONFIG_NAME);
  if (!fs.existsSync(nuovo)) {
    for (const legacy of LEGACY_CONFIG_NAMES) {
      const vecchio = path.join(DATA_ROOT, legacy);
      if (fs.existsSync(vecchio)) { fs.copyFileSync(vecchio, nuovo); break; }
    }
  }
} catch { /* dati in sola lettura: basta la lettura di riserva */ }

const DEFAULTS = {
  baseUrl: 'https://integrate.api.nvidia.com/v1',
  models: [
    'nvidia/nemotron-3-ultra-550b-a55b',
    'nvidia/nemotron-3-super-120b-a12b',
    'mistralai/mistral-medium-3.5-128b',
    'openai/gpt-oss-120b',
    'deepseek-ai/deepseek-v4-flash',
    'qwen/qwen3-next-80b-a3b-instruct',
    'meta/llama-3.3-70b-instruct',
    'z-ai/glm-5.2',
    'moonshotai/kimi-k2.6',
    'minimaxai/minimax-m3',
    'deepseek-ai/deepseek-v4-pro'
  ],
  permissionMode: 'auto',      // 'auto' = esegue i tool senza chiedere; 'ask' = conferma ogni volta
  language: linguaDiSistema(), // lingua UI: en | it | es | pt | fr | de (dal locale di sistema, altrimenti en)
  showApiErrors: false,        // false = niente chip di fallback/retry in chat (per sviluppatori: true)
  projectMemory: true,         // memoria per workspace: distilla i fatti durevoli in PROMETHEUS-MEMORY.md
  contextWindow: 500000,       // massimo della barra di contesto (token, stima)
  firstTokenTimeoutMs: 90000,
  idleTimeoutMs: 120000,
  cooldownMs: 600000,
  maxTokens: 8192,
  maxAgentIterations: 40,
  workspace: 'C:\\Wundev',
  port: 4859,
  // Server MCP esterni (client stdio in src/mcp.js). Stesso formato di Claude
  // Desktop: { "nome": { "command": "npx", "args": ["-y", "@pacchetto"], "env": {} } }
  mcpServers: {}
};

function tryRead(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

// Ritorna le chiavi API in ordine di priorità. Quando un modello fallisce con
// la chiave 1 si riprova con la 2, poi la 3, ecc.; solo quando fallisce con
// TUTTE le chiavi si passa al modello successivo della catena.
// Fonte primaria: array "apiKeys" in prometheus.config.json (gestibile dalle
// Impostazioni). Retrocompatibilità: env NVIDIA_API_KEY + file nvapi / nvapi2.
function loadApiKeys() {
  let fromConfig = [];
  const cfg = readUserConfig();
  if (Array.isArray(cfg.apiKeys)) fromConfig = cfg.apiKeys.map(k => String(k).trim()).filter(Boolean);

  const legacy = [
    process.env.NVIDIA_API_KEY,
    tryRead(path.join(DATA_ROOT, 'nvapi')),
    tryRead(path.join(DATA_ROOT, 'nvapi.txt')),
    process.env.NVIDIA_API_KEY_2,
    tryRead(path.join(DATA_ROOT, 'nvapi2')),
    tryRead(path.join(DATA_ROOT, 'nvapi2.txt'))
  ].map(k => (k || '').trim()).filter(Boolean);

  // Config prima, poi le legacy non duplicate: l'ordine è la priorità.
  const keys = [];
  for (const k of [...fromConfig, ...legacy]) {
    if (!keys.includes(k)) keys.push(k);
  }

  // Nessuna chiave = array vuoto: l'app parte comunque e la UI invita ad
  // aggiungerla dalle Impostazioni (⚙). Indispensabile per l'installer
  // condivisibile, che non contiene le chiavi personali.
  return keys;
}

// Aggiorna prometheus.config.json preservando i campi non toccati (se esiste
// solo la config legacy, i suoi campi vengono ripresi e salvati sul nome nuovo).
function saveConfigPatch(patch) {
  const file = path.join(DATA_ROOT, CONFIG_NAME);
  const current = readUserConfig();
  const merged = { ...current, ...patch };
  fs.writeFileSync(file, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

// Retrocompatibilità: la prima chiave.
function loadApiKey() {
  return loadApiKeys()[0];
}

function loadConfig() {
  const user = readUserConfig(); // config opzionale: senza file valgono i DEFAULTS
  const cfg = { ...DEFAULTS, ...user };
  if (!Array.isArray(cfg.models) || cfg.models.length === 0) cfg.models = DEFAULTS.models;
  if (cfg.permissionMode !== 'ask') cfg.permissionMode = 'auto';
  if (!LINGUE.includes(cfg.language)) cfg.language = DEFAULTS.language;
  cfg.showApiErrors = cfg.showApiErrors === true;
  cfg.projectMemory = cfg.projectMemory !== false; // attiva salvo opt-out esplicito
  if (!cfg.mcpServers || typeof cfg.mcpServers !== 'object' || Array.isArray(cfg.mcpServers)) cfg.mcpServers = {};
  return cfg;
}

module.exports = { loadConfig, loadApiKey, loadApiKeys, saveConfigPatch, ROOT: DATA_ROOT, APP_ROOT, DATA_ROOT, DEFAULTS };
