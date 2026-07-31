// Test di src/config.js: DATA_ROOT si fissa al require, quindi PROMETHEUS_HOME
// va impostato PRIMA del require (node --test esegue ogni file in un processo
// separato, quindi qui è sicuro). loadConfig/loadApiKeys rileggono a ogni chiamata.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prometheus-config-'));
process.env.PROMETHEUS_HOME = tmpHome;
delete process.env.NVIDIACODE_HOME;
delete process.env.WUNDERCODE_HOME;
// Le env legacy inquinerebbero loadApiKeys: via prima del require.
delete process.env.NVIDIA_API_KEY;
delete process.env.NVIDIA_API_KEY_2;

const { loadConfig, loadApiKeys, saveConfigPatch, DEFAULTS, DATA_ROOT } = require('../src/config');

const CONFIG_FILE = path.join(tmpHome, 'prometheus.config.json');
const LEGACY_FILE = path.join(tmpHome, 'nvidiacode.config.json');
const LEGACY_FILE2 = path.join(tmpHome, 'wundercode.config.json');
const NVAPI_FILE = path.join(tmpHome, 'nvapi');

// Pulisce i file di configurazione fra un test e l'altro.
function reset() {
  for (const f of [CONFIG_FILE, LEGACY_FILE, LEGACY_FILE2, NVAPI_FILE]) {
    try { fs.unlinkSync(f); } catch { /* già assente */ }
  }
}

test.after(() => {
  fs.rmSync(tmpHome, { recursive: true, force: true });
});

test('DATA_ROOT segue PROMETHEUS_HOME', () => {
  assert.strictEqual(DATA_ROOT, tmpHome);
});

test('nessun file di config → tutti i DEFAULTS', () => {
  reset();
  const cfg = loadConfig();
  assert.ok(Array.isArray(cfg.models) && cfg.models.length > 0, 'models pieno');
  assert.deepStrictEqual(cfg.models, DEFAULTS.models);
  assert.strictEqual(cfg.permissionMode, 'auto');
  assert.strictEqual(cfg.workspace, DEFAULTS.workspace);
  assert.strictEqual(cfg.port, 4859);
});

test('override parziale {maxTokens: 1234} → merge coi default', () => {
  reset();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ maxTokens: 1234 }), 'utf8');
  const cfg = loadConfig();
  assert.strictEqual(cfg.maxTokens, 1234);
  assert.strictEqual(cfg.port, DEFAULTS.port);
  assert.deepStrictEqual(cfg.models, DEFAULTS.models);
  assert.strictEqual(cfg.permissionMode, 'auto');
});

test('valori invalidi → fallback sicuri', () => {
  reset();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ models: [] }), 'utf8');
  assert.deepStrictEqual(loadConfig().models, DEFAULTS.models);

  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ permissionMode: 'x' }), 'utf8');
  assert.strictEqual(loadConfig().permissionMode, 'auto');

  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ permissionMode: 'ask' }), 'utf8');
  assert.strictEqual(loadConfig().permissionMode, 'ask');

  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ language: 'xx' }), 'utf8');
  assert.strictEqual(loadConfig().language, 'it');
});

test('config legacy (nvidiacode.config.json) letta se manca la nuova', () => {
  reset();
  fs.writeFileSync(LEGACY_FILE, JSON.stringify({ maxTokens: 777 }), 'utf8');
  assert.strictEqual(loadConfig().maxTokens, 777);
});

test('config legacy più vecchia (wundercode.config.json) letta come ultima riserva', () => {
  reset();
  fs.writeFileSync(LEGACY_FILE2, JSON.stringify({ maxTokens: 555 }), 'utf8');
  assert.strictEqual(loadConfig().maxTokens, 555);
});

test('ordine di priorità: nuova > nvidiacode > wundercode', () => {
  reset();
  fs.writeFileSync(LEGACY_FILE2, JSON.stringify({ maxTokens: 555 }), 'utf8');
  fs.writeFileSync(LEGACY_FILE, JSON.stringify({ maxTokens: 777 }), 'utf8');
  assert.strictEqual(loadConfig().maxTokens, 777, 'nvidiacode vince su wundercode');
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ maxTokens: 888 }), 'utf8');
  assert.strictEqual(loadConfig().maxTokens, 888, 'prometheus vince su tutte');
});

test('saveConfigPatch migra la legacy sul nome nuovo', () => {
  reset();
  fs.writeFileSync(LEGACY_FILE, JSON.stringify({ maxTokens: 777, apiKeys: ['k1'] }), 'utf8');
  const merged = saveConfigPatch({ language: 'en' });
  assert.strictEqual(merged.maxTokens, 777, 'campi legacy ripresi');
  const onDisk = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  assert.strictEqual(onDisk.language, 'en');
  assert.deepStrictEqual(onDisk.apiKeys, ['k1'], 'chiavi migrate sul nome nuovo');
});

test('loadApiKeys: config prima, legacy dopo, senza duplicati', () => {
  reset();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ apiKeys: ['b', 'a'] }), 'utf8');
  fs.writeFileSync(NVAPI_FILE, 'a\n', 'utf8');
  assert.deepStrictEqual(loadApiKeys(), ['b', 'a']);
});

test('loadApiKeys: apiKeys nella config legacy → lette comunque', () => {
  reset();
  fs.writeFileSync(LEGACY_FILE, JSON.stringify({ apiKeys: ['x'] }), 'utf8');
  assert.deepStrictEqual(loadApiKeys(), ['x']);
});

test('loadApiKeys: nessuna fonte → [] senza mai lanciare', () => {
  reset();
  assert.deepStrictEqual(loadApiKeys(), []);
});
