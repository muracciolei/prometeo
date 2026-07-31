// La env legacy più vecchia WUNDERCODE_HOME deve continuare a funzionare quando
// né PROMETHEUS_HOME né NVIDIACODE_HOME sono impostate (installazioni pre-rebranding).
// File separato: DATA_ROOT si fissa al require e node --test usa un processo per file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prometheus-legacyhome-'));
delete process.env.PROMETHEUS_HOME;
delete process.env.NVIDIACODE_HOME;
process.env.WUNDERCODE_HOME = tmpHome;

const { DATA_ROOT } = require('../src/config');

test.after(() => {
  fs.rmSync(tmpHome, { recursive: true, force: true });
});

test('DATA_ROOT segue la legacy WUNDERCODE_HOME', () => {
  assert.strictEqual(DATA_ROOT, tmpHome);
});
