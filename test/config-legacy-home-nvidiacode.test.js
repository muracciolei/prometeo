// La env legacy NVIDIACODE_HOME (era NVIDIA CODE) deve continuare a funzionare
// quando PROMETHEUS_HOME non è impostata, e vincere sulla più vecchia WUNDERCODE_HOME.
// File separato: DATA_ROOT si fissa al require e node --test usa un processo per file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prometheus-legacyhome-nvc-'));
const otherHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prometheus-legacyhome-wc-'));
delete process.env.PROMETHEUS_HOME;
process.env.NVIDIACODE_HOME = tmpHome;
process.env.WUNDERCODE_HOME = otherHome;

const { DATA_ROOT } = require('../src/config');

test.after(() => {
  fs.rmSync(tmpHome, { recursive: true, force: true });
  fs.rmSync(otherHome, { recursive: true, force: true });
});

test('DATA_ROOT segue la legacy NVIDIACODE_HOME (che vince su WUNDERCODE_HOME)', () => {
  assert.strictEqual(DATA_ROOT, tmpHome);
});
