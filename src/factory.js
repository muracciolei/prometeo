// Modalità Factory di PROMETHEUS: pipeline multi-agente deterministica
// Architetto → Sviluppatore → Reviewer → Fixer (max 2 giri di revisione).
// L'orchestrazione è codice, non un modello: ogni ruolo è un Agent con prompt
// dedicato, contesto stretto e set di tool limitato al necessario. I modelli
// medi rendono al meglio proprio così: compiti piccoli, revisione sistematica.

const { Agent } = require('./agent');
const { TOOL_DEFS } = require('./tools');

const READ_ONLY_TOOLS = TOOL_DEFS.filter(t =>
  ['read_file', 'list_dir', 'glob', 'grep', 'web_fetch'].includes(t.function.name)
);

// Modello preferito per ruolo (se presente in catena; altrimenti catena normale).
// L'Architetto beneficia del reasoning profondo; gli altri della velocità.
const ROLE_PREFS = {
  architect: 'deepseek-ai/deepseek-v4-pro',
  developer: null,
  reviewer: null,
  fixer: null
};

const ROLE_ITER = { architect: 8, developer: 40, reviewer: 10, fixer: 25 };

const LANG_NAMES = { en: 'inglese', it: 'italiano', es: 'spagnolo', pt: 'portoghese', fr: 'francese', de: 'tedesco' };

const VERDICT_RULE = `L'ULTIMA riga della tua risposta deve essere ESATTAMENTE una di queste due:
ESITO: APPROVATO
ESITO: CORREZIONI`;

const OFFICE_HINT = `Per generare file Office scrivi uno script Python (write_file) che usa openpyxl per .xlsx, python-docx per .docx, python-pptx per .pptx — sono GIÀ installati — ed eseguilo con run_command (python nomescript.py). Controlla l'output del comando e verifica con list_dir che i file esistano davvero.`;

function rolePrompt(role, workspace, language, taskType) {
  const lang = LANG_NAMES[language] || 'italiano';
  const base = `Fai parte della pipeline Factory di PROMETEO (Architetto → Sviluppatore → Reviewer → Fixer) sul computer dell'utente (Windows 11).
Directory di lavoro (workspace): ${workspace}
Rispondi nella lingua dell'utente; se ambigua, in ${lang}. Sii conciso.`;
  const type = taskType || 'code';

  if (role === 'architect') {
    return `${base}

Sei l'ARCHITETTO. Analizza la richiesta e produci SOLO un piano operativo.
La PRIMA riga della tua risposta deve essere ESATTAMENTE una fra:
TIPO: CODICE
TIPO: DOCUMENTO
TIPO: OFFICE
(CODICE = software, script, pagine web; DOCUMENTO = libri, articoli, report testuali da scrivere in file .md o .txt; OFFICE = file Excel/Word/PowerPoint da generare)

Poi il piano:
1) Obiettivo in una riga.
2) Elenco numerato di massimo 8 passi concreti (per un DOCUMENTO: la scaletta — capitoli/sezioni con i punti chiave di ciascuno).
3) Elenco dei file da creare/modificare, con percorsi precisi.

Puoi esplorare il progetto con i tool di sola lettura (poche letture mirate, solo se servono).
NON scrivere codice né contenuti, NON creare né modificare file. Il piano deve essere breve e attuabile.`;
  }

  if (role === 'developer') {
    if (type === 'document') {
      return `${base}

Sei lo SCRITTORE. Ricevi la richiesta dell'utente e la scaletta dell'Architetto.
Scrivi TUTTI i contenuti previsti in file Markdown (.md) o testo, con write_file: un file per capitolo/sezione come da scaletta, nella lingua della richiesta.
Prosa curata e scorrevole, struttura chiara con titoli, niente riempitivi. Sviluppa davvero i contenuti: un capitolo vero, non un abbozzo.
Alla fine elenca i file scritti con una riga di descrizione ciascuno.`;
    }
    if (type === 'office') {
      return `${base}

Sei l'ANALISTA. Ricevi la richiesta dell'utente e il piano dell'Architetto.
Genera i file Office richiesti. ${OFFICE_HINT}
Cura la qualità del contenuto: intestazioni, formattazione, dati coerenti con la richiesta (fogli e colonne per Excel, stili e sezioni per Word, layout per PowerPoint).
Se Python non funzionasse, ripiega su PowerShell con COM (New-Object -ComObject Excel.Application ecc.).
Alla fine elenca i file generati e come hai verificato che esistono.`;
    }
    return `${base}

Sei lo SVILUPPATORE. Ricevi la richiesta dell'utente e il piano dell'Architetto.
Implementa TUTTO il piano usando i tool: read_file prima di modificare, edit_file per modifiche puntuali, write_file per file nuovi.
Se possibile verifica il risultato con run_command (compila/esegui/testa).
Non inventare contenuti di file: se non li hai letti, leggili.
Alla fine elenca in breve i file creati/modificati e come hai verificato.`;
  }

  if (role === 'reviewer') {
    if (type === 'document') {
      return `${base}

Sei l'EDITOR. Ricevi richiesta, scaletta e riassunto dello Scrittore.
Leggi i file scritti con i tool di sola lettura e valuta: la scaletta è stata rispettata? I contenuti sono completi, coerenti e nella lingua giusta? Ci sono sezioni mancanti, ripetizioni, refusi evidenti, capitoli troppo abbozzati?
Segnala SOLO problemi concreti e correggibili (massimo 5), in elenco numerato con file e descrizione.
${VERDICT_RULE}`;
    }
    if (type === 'office') {
      return `${base}

Sei il REVISORE. Ricevi richiesta, piano e riassunto dell'Analista.
Verifica con list_dir che i file Office esistano e non siano vuoti (dimensione > 0). Leggi lo script Python generato e controlla che sia coerente col piano: fogli/colonne/dati per Excel, sezioni per Word, slide per PowerPoint.
Segnala SOLO problemi concreti e correggibili (massimo 5), in elenco numerato.
${VERDICT_RULE}`;
    }
    return `${base}

Sei il REVIEWER. Ricevi richiesta, piano e riassunto dello Sviluppatore.
Leggi i file toccati con i tool di sola lettura e verifica: il piano è stato rispettato? Ci sono bug reali, file mancanti, errori di sintassi, incoerenze con la richiesta?
Segnala SOLO problemi concreti e correggibili (massimo 5), in elenco numerato con file e descrizione.
${VERDICT_RULE}`;
  }

  if (role === 'fixer') {
    if (type === 'document') {
      return `${base}

Sei il REVISORE DEI TESTI. Ricevi l'elenco di correzioni dell'Editor.
Applica SOLO quelle correzioni editoriali usando i tool (leggi il file prima di modificarlo, edit_file per ritocchi, write_file per riscritture di sezione). Non stravolgere ciò che va bene.
Alla fine riassumi in breve cosa hai corretto.`;
    }
    if (type === 'office') {
      return `${base}

Sei il FIXER. Ricevi l'elenco di correzioni del Revisore.
Correggi lo script Python e RIESEGUILO con run_command per rigenerare i file Office; verifica con list_dir. ${OFFICE_HINT}
Alla fine riassumi in breve cosa hai corretto.`;
    }
    return `${base}

Sei il FIXER. Ricevi l'elenco di correzioni del Reviewer.
Applica SOLO quelle correzioni usando i tool (leggi prima di modificare). Non aggiungere funzionalità nuove.
Alla fine riassumi in breve cosa hai corretto.`;
  }

  return base;
}

class FactoryAgent {
  constructor({ config, apiKeys, send, askPermission }) {
    this.config = config;
    this.apiKeys = [...(apiKeys || [])];
    this.send = send;
    this.askPermission = askPermission;
    this.messages = [];
    this.transcript = [];
    this.alwaysAllow = new Set();
    this.checkpoints = [];       // condivisa con i sotto-agenti: /revert copre tutta la pipeline
    this.plan = [];              // aggiornato dai ruoli via update_plan (v. runRole)
    this.procs = new Map();      // processi in background, condivisi fra i ruoli
    this.permissionMode = config.permissionMode === 'ask' ? 'ask' : 'auto';
    this.workspace = config.workspace;
    this.preferredModel = null;
    this.forcedModel = null;
    this.running = false;
    this.stopped = false;
    this.currentSub = null;
    this.abort = null; // compatibilità con l'interfaccia di Agent
  }

  stop() {
    this.stopped = true;
    if (this.currentSub) this.currentSub.stop();
  }

  phase(role, round) {
    this.transcript.push({ kind: 'phase', role, round: round || 0 });
    this.send({ type: 'phase', role, round: round || 0 });
  }

  /**
   * Esegue un ruolo come sotto-agente. Ritorna il testo finale del ruolo,
   * oppure null se il ruolo è fallito (errore già mostrato in UI).
   */
  async runRole(role, input) {
    const cfg = { ...this.config, maxAgentIterations: ROLE_ITER[role] || 20 };
    const sub = new Agent({
      config: cfg,
      apiKeys: this.apiKeys,
      send: this.send,
      askPermission: this.askPermission,
      promptText: rolePrompt(role, this.workspace, this.config.language, this.taskType),
      tools: (role === 'architect' || role === 'reviewer') ? READ_ONLY_TOOLS : TOOL_DEFS,
      suppressDone: true
    });
    sub.workspace = this.workspace;
    sub.permissionMode = this.permissionMode;
    sub.alwaysAllow = this.alwaysAllow; // "consenti sempre" vale per tutta la pipeline
    sub.checkpoints = this.checkpoints; // stessa pila: /revert annulla anche le modifiche dei ruoli
    sub.procs = this.procs;             // stessi processi background: il Reviewer vede il server del Developer
    sub.forcedModel = this.forcedModel;
    const pref = ROLE_PREFS[role];
    sub.preferredModel = (pref && this.config.models.includes(pref)) ? pref : this.preferredModel;

    this.currentSub = sub;
    await sub.run(input);
    this.currentSub = null;

    // I ruoli operativi tramandano il modello che ha funzionato (sticky).
    if (role !== 'architect' && sub.preferredModel) this.preferredModel = sub.preferredModel;

    // Unisci il transcript del ruolo (senza il blob di contesto interno kind:'user').
    for (const item of sub.transcript) {
      if (item.kind !== 'user') this.transcript.push(item);
    }

    // Il piano del ruolo diventa quello della factory: senza questa copia
    // persist() salverebbe un piano vuoto/stantio mentre la UI mostra il suo.
    if (Array.isArray(sub.plan) && sub.plan.length) this.plan = sub.plan;

    if (sub.failed) return null;
    const lastText = [...sub.messages].reverse().find(m => m.role === 'assistant' && m.content && m.content.trim());
    return (lastText ? lastText.content : '').slice(0, 6000);
  }

  async run(userText, displayText) {
    if (this.running) throw new Error('Agente già in esecuzione');
    this.running = true;
    this.stopped = false;

    this.transcript.push({ kind: 'user', text: displayText || userText });
    this.messages.push({ role: 'user', content: userText });

    try {
      this.taskType = 'code';
      this.phase('architect');
      const plan = await this.runRole('architect', `RICHIESTA DELL'UTENTE:\n${userText}`);
      if (plan === null || this.stopped) return;

      // L'Architetto classifica il compito: i ruoli successivi si adattano.
      // Le parole chiave della richiesta hanno però la precedenza (deterministico):
      // un modello medio a volte etichetta "crea un Excel" come CODICE.
      const typeMatch = /TIPO:\s*(CODICE|DOCUMENTO|OFFICE)/i.exec(plan);
      const typeMap = { CODICE: 'code', DOCUMENTO: 'document', OFFICE: 'office' };
      const kwOffice = /(excel|xlsx|docx|pptx|powerpoint|power point|\bword\b|foglio di calcolo|spreadsheet|\bslide\b|\bslides\b)/i.test(userText);
      const kwDocument = /(\blibro\b|\bbook\b|\bromanzo\b|\bcapitol|chapter|\bsaggio\b|\barticolo\b|\bebook\b)/i.test(userText);
      this.taskType = kwOffice ? 'office'
        : (typeMatch ? typeMap[typeMatch[1].toUpperCase()] : (kwDocument ? 'document' : 'code'));
      this.transcript.push({ kind: 'task_type', taskType: this.taskType });
      this.send({ type: 'task_type', taskType: this.taskType });

      this.phase('developer');
      const dev = await this.runRole('developer', `RICHIESTA:\n${userText}\n\nPIANO DELL'ARCHITETTO:\n${plan}`);
      if (dev === null || this.stopped) return;

      let verdict = '';
      let lastFix = '';
      for (let round = 1; round <= 2; round++) {
        this.phase('reviewer', round);
        verdict = await this.runRole('reviewer',
          `RICHIESTA:\n${userText.slice(0, 2000)}\n\nPIANO:\n${plan}\n\nRIASSUNTO DELLO SVILUPPATORE:\n${dev}` +
          (lastFix ? `\n\nCORREZIONI GIÀ APPLICATE NEL GIRO PRECEDENTE:\n${lastFix}` : ''));
        if (verdict === null || this.stopped) return;
        if (/ESITO:\s*APPROVATO/i.test(verdict)) break;

        this.phase('fixer', round);
        lastFix = await this.runRole('fixer',
          `CORREZIONI DA APPLICARE (dal Reviewer):\n${verdict}\n\nRICHIESTA ORIGINALE (solo contesto):\n${userText.slice(0, 1500)}`);
        if (lastFix === null || this.stopped) return;
      }

      this.phase('done');

      // Riassunto compatto nella storia: i messaggi successivi hanno contesto
      // senza trascinarsi dietro tutti i turni dei sotto-agenti.
      const approved = /ESITO:\s*APPROVATO/i.test(verdict);
      this.messages.push({
        role: 'assistant',
        content: `[Pipeline Factory completata]\nPIANO:\n${(plan || '').slice(0, 1500)}\n\nIMPLEMENTAZIONE:\n${(dev || '').slice(0, 1500)}\n\nREVISIONE FINALE: ${approved ? 'APPROVATO' : 'correzioni applicate'}${lastFix ? `\nULTIME CORREZIONI:\n${lastFix.slice(0, 800)}` : ''}`
      });
      this.send({ type: 'done' });
    } catch (err) {
      if (err.name === 'AbortError') {
        this.send({ type: 'aborted' });
        return;
      }
      const msg = `Errore Factory: ${err.message}`;
      this.transcript.push({ kind: 'error', text: msg });
      this.send({ type: 'error', text: msg });
    } finally {
      this.running = false;
      this.currentSub = null;
    }
  }
}

module.exports = { FactoryAgent };
