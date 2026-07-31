// Scarica in locale le skills ufficiali di Anthropic (github.com/anthropics/skills)
// che NON possono viaggiare dentro il repo di PROMETHEUS: le "document skills"
// (docx, pdf, pptx, xlsx) e doc-coauthoring hanno una licenza proprietaria che
// vieta la ridistribuzione — ognuno deve prenderle dal canale ufficiale.
// Questo script le clona e le copia in skills/ (dove restano git-ignorate).
//
// Uso: npm run skills:anthropic          (richiede git nel PATH)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = 'https://github.com/anthropics/skills.git';
const DEST = path.join(__dirname, '..', 'skills');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'anthropic-skills-'));

try {
  console.log('Clono ' + REPO + ' …');
  execFileSync('git', ['clone', '--depth', '1', REPO, tmp], { stdio: 'inherit' });

  const srcRoot = path.join(tmp, 'skills');
  let copiate = 0, saltate = 0;
  for (const e of fs.readdirSync(srcRoot, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const dest = path.join(DEST, e.name);
    if (fs.existsSync(dest)) { saltate++; continue; } // mai sovrascrivere le locali
    fs.cpSync(path.join(srcRoot, e.name), dest, { recursive: true });
    console.log('  + ' + e.name);
    copiate++;
  }
  console.log(`\nFatto: ${copiate} skills copiate in skills/ (${saltate} già presenti, non toccate).`);
  console.log('Nota: docx/pdf/pptx/xlsx e doc-coauthoring sono coperte dalla licenza');
  console.log('Anthropic (v. LICENSE.txt in ogni cartella): uso personale, NIENTE');
  console.log('ridistribuzione — per questo non stanno nel repository di PROMETHEUS.');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
