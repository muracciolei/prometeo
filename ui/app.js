// PROMETHEUS UI — client WebSocket, rendering chat, tool card, permessi, impostazioni.
/* global marked */

(() => {
  const $ = sel => document.querySelector(sel);
  const t = (...a) => window.pmI18n.t(...a);
  const chat = $('#chat');
  const input = $('#input');
  const btnSend = $('#btn-send');
  const btnStop = $('#btn-stop');
  const statusLine = $('#status-line');
  const modelName = $('#model-name');
  const modelDot = $('#model-dot');
  const modelPanel = $('#model-panel');
  const modelChain = $('#model-chain');
  const sessionList = $('#session-list');
  const wsPath = $('#ws-path');
  const chatTitle = $('#chat-title');
  const permToggle = $('#perm-toggle');
  const modeToggle = $('#mode-toggle');
  const tabHome = $('#tab-home');
  const tabCode = $('#tab-code');
  const planPanel = $('#plan-panel');
  const planList = $('#plan-list');
  const planCount = $('#plan-count');

  marked.setOptions({ breaks: true, gfm: true });

  // highlight.js: servito in locale da /vendor/highlight (vedi server.js).
  // ignoreUnescapedHTML evita i warning sui blocchi già sanificati da DOMPurify.
  if (window.hljs) hljs.configure({ ignoreUnescapedHTML: true });

  // Evidenzia i blocchi di codice dentro un nodo il cui HTML è già passato da DOMPurify.
  function highlightCode(root) {
    if (!window.hljs || !root) return;
    root.querySelectorAll('pre code').forEach(block => {
      try { hljs.highlightElement(block); } catch { /* blocco malformato: lascia il testo piatto */ }
    });
  }

  // Logo PROMETHEUS: piramide piena di diciassette triangolini (16 nel corpo +
  // la scintilla in alto a destra), gradiente rosso→arancio→ambra con il cuore
  // caldo al centro della base. Markup statico locale (nessun input esterno):
  // sicuro da inserire con innerHTML.
  const LOGO_SVG = '<svg viewBox="0 0 100 87" aria-hidden="true"><g stroke="#0a0a0a" stroke-width="1" stroke-linejoin="round">'
    + '<polygon points="50,0 37.5,21.65 62.5,21.65" fill="#e8420e"/>'
    + '<polygon points="66,3 78,3 72,13" fill="#ff8a3d"/>'
    + '<polygon points="37.5,21.65 25,43.3 50,43.3" fill="#f04f12"/>'
    + '<polygon points="37.5,21.65 62.5,21.65 50,43.3" fill="#ff6d1f"/>'
    + '<polygon points="62.5,21.65 50,43.3 75,43.3" fill="#d1330f"/>'
    + '<polygon points="25,43.3 12.5,64.95 37.5,64.95" fill="#c62d12"/>'
    + '<polygon points="25,43.3 50,43.3 37.5,64.95" fill="#ff8a3d"/>'
    + '<polygon points="50,43.3 37.5,64.95 62.5,64.95" fill="#ffb648"/>'
    + '<polygon points="50,43.3 75,43.3 62.5,64.95" fill="#ff6d1f"/>'
    + '<polygon points="75,43.3 62.5,64.95 87.5,64.95" fill="#e8420e"/>'
    + '<polygon points="37.5,64.95 25,86.6 50,86.6" fill="#ff9333"/>'
    + '<polygon points="37.5,64.95 62.5,64.95 50,86.6" fill="#ffd166"/>'
    + '<polygon points="62.5,64.95 50,86.6 75,86.6" fill="#ff7a26"/>'
    + '<polygon points="12.5,64.95 0,86.6 25,86.6" fill="#c62d12"/>'
    + '<polygon points="12.5,64.95 37.5,64.95 25,86.6" fill="#e8420e"/>'
    + '<polygon points="62.5,64.95 87.5,64.95 75,86.6" fill="#f04f12"/>'
    + '<polygon points="87.5,64.95 75,86.6 100,86.6" fill="#d1330f"/>'
    + '</g></svg>';

  const state = {
    ws: null,
    running: false,
    models: [],
    health: [],
    currentModel: null,
    forcedModel: null,
    showApiErrors: false, // OFF di default: le chip di fallback/retry restano nascoste
    activeSession: null,
    // elementi in corso di streaming
    curAssistant: null,   // {wrap, mdEl, raw}
    curThinking: null,    // {wrap, body, raw}
    toolCards: new Map()  // id -> card
  };

  // ---------- Helpers DOM ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function nearBottom() {
    return chat.scrollHeight - chat.scrollTop - chat.clientHeight < 120;
  }
  function scrollDown(force) {
    if (force || nearBottom()) chat.scrollTop = chat.scrollHeight;
  }

  function clearEmpty() {
    const e = $('#empty');
    if (e) e.remove();
  }

  // Pannello del piano (tool update_plan): il testo dei passi viene dal
  // modello, quindi SOLO textContent — mai innerHTML.
  const PLAN_MARKS = { pending: '○', in_progress: '◉', done: '✓' };
  function renderPlan(steps) {
    state.plan = Array.isArray(steps) ? steps : [];
    planList.innerHTML = '';
    if (!state.plan.length) {
      planPanel.classList.add('hidden');
      planPanel.classList.remove('collapsed'); // il collapse non deve sopravvivere a un cambio sessione
      return;
    }
    for (const s of state.plan) {
      const li = el('li', 'plan-step ' + (PLAN_MARKS[s.status] ? s.status : 'pending'));
      li.appendChild(el('span', 'plan-mark', PLAN_MARKS[s.status] || '○'));
      li.appendChild(el('span', 'plan-text', String(s.text || '')));
      planList.appendChild(li);
    }
    const done = state.plan.filter(s => s.status === 'done').length;
    planCount.textContent = done + '/' + state.plan.length;
    planPanel.classList.remove('hidden');
  }
  $('#plan-head').addEventListener('click', () => planPanel.classList.toggle('collapsed'));

  function showEmpty() {
    chat.innerHTML = '';
    state.curAssistant = null;
    state.curThinking = null;
    state.afterTools = false;
    state.toolCards.clear();
    renderPlan([]);
    const wrap = el('div', '', '');
    wrap.id = 'empty';
    const big = el('div', 'big', '');
    big.innerHTML = LOGO_SVG;
    const h2 = el('h2', '', t('emptyTitle'));
    const p = el('p', '');
    t(state.mode === 'chat' ? 'emptyTextHome' : 'emptyText').split('\n').forEach((line, i) => {
      if (i) p.appendChild(document.createElement('br'));
      p.appendChild(document.createTextNode(line));
    });
    wrap.appendChild(big); wrap.appendChild(h2); wrap.appendChild(p);
    chat.appendChild(wrap);
  }

  // ---------- Rendering messaggi ----------
  function addUserMsg(text) {
    clearEmpty();
    const wrap = el('div', 'msg user');
    wrap.appendChild(el('div', 'who', t('you')));
    const bubble = el('div', 'bubble', text);
    wrap.appendChild(bubble);
    chat.appendChild(wrap);
    scrollDown(true);
  }

  function ensureAssistant() {
    if (state.curAssistant) return state.curAssistant;
    clearEmpty();
    const wrap = el('div', 'msg assistant');
    const who = el('div', 'who');
    who.appendChild(el('span', '', 'PROMETEO'));
    const wm = el('span', 'who-model', state.currentModel || '');
    who.appendChild(wm);
    wrap.appendChild(who);
    const mdEl = el('div', 'md');
    wrap.appendChild(mdEl);
    chat.appendChild(wrap);
    state.curAssistant = { wrap, mdEl, raw: '', whoModel: wm };
    return state.curAssistant;
  }

  function renderAssistant() {
    if (!state.curAssistant) return;
    const html = marked.parse(state.curAssistant.raw);
    if (window.DOMPurify) {
      state.curAssistant.mdEl.innerHTML = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
      highlightCode(state.curAssistant.mdEl);
    } else {
      // Se il sanitizer non è caricato, meglio testo piatto che HTML non fidato.
      state.curAssistant.mdEl.textContent = state.curAssistant.raw;
    }
  }

  function ensureThinking() {
    if (state.curThinking) return state.curThinking;
    const a = ensureAssistant();
    const wrap = document.createElement('details');
    wrap.className = 'thinking';
    const summary = el('summary', '', t('thinking'));
    const body = el('div', 'think-body', '');
    wrap.appendChild(summary);
    wrap.appendChild(body);
    a.wrap.insertBefore(wrap, a.mdEl);
    state.curThinking = { wrap, body, raw: '' };
    return state.curThinking;
  }

  function finishAssistant() {
    renderAssistant();
    if (state.curAssistant && !state.curAssistant.raw.trim()) {
      // niente testo (solo tool): togli il blocco md vuoto se non ha thinking
      if (!state.curAssistant.wrap.querySelector('.thinking') &&
          !state.curAssistant.wrap.querySelector('.tool-card')) {
        state.curAssistant.wrap.remove();
      }
    }
    state.curAssistant = null;
    state.curThinking = null;
  }

  const TOOL_ICONS = {
    read_file: '📄', write_file: '✏️', edit_file: '🔧',
    list_dir: '📁', glob: '🔍', grep: '🔎', run_command: '💻',
    web_fetch: '🌐', update_plan: '📋',
    run_background: '🖥️', background_output: '📜', background_stop: '⏹️', esplora: '🕵️'
  };

  function toolArgSummary(name, args) {
    if (!args) return '';
    if (args.path) return args.path;
    if (args.pattern) return args.pattern;
    if (args.command) return args.command;
    if (args.url) return args.url;
    if (args.domanda) return args.domanda;
    if (args.id) return args.id;
    if (Array.isArray(args.steps)) return t('planSteps', args.steps.length);
    return JSON.stringify(args).slice(0, 120);
  }

  // Diff LCS a livello di riga: ritorna [{type:'del'|'add'|'ctx', text}].
  // Funzione pura; chiamata solo sotto la soglia delle 300 righe totali.
  function diffLines(oldText, newText) {
    const a = String(oldText).split('\n');
    const b = String(newText).split('\n');
    const m = a.length, n = b.length;
    // Tabella LCS classica (dp[i][j] = lunghezza LCS tra a[i..] e b[j..]).
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const out = [];
    let i = 0, j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) { out.push({ type: 'ctx', text: a[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ type: 'del', text: a[i] }); i++; }
      else { out.push({ type: 'add', text: b[j] }); j++; }
    }
    while (i < m) { out.push({ type: 'del', text: a[i] }); i++; }
    while (j < n) { out.push({ type: 'add', text: b[j] }); j++; }
    return out;
  }

  // Costruisce l'elemento .diff per una edit_file. old/new arrivano dal modello
  // (NON fidati): solo createElement/textContent, mai innerHTML.
  function buildDiffEl(oldText, newText) {
    const box = el('div', 'diff');
    const line = (cls, text) => box.appendChild(el('div', 'diff-line ' + cls, text));
    const aLines = String(oldText).split('\n');
    const bLines = String(newText).split('\n');
    if (aLines.length + bLines.length > 300) {
      // Troppo grande per l'LCS: mostra le due sezioni troncate.
      line('del', '− vecchio');
      aLines.slice(0, 40).forEach(l => line('del', '−' + l));
      line('add', '+ nuovo');
      bLines.slice(0, 40).forEach(l => line('add', '+' + l));
      return box;
    }
    for (const d of diffLines(oldText, newText)) {
      line(d.type, (d.type === 'del' ? '−' : d.type === 'add' ? '+' : ' ') + d.text);
    }
    return box;
  }

  function addToolCard(id, name, args) {
    const a = ensureAssistant();
    const card = el('div', 'tool-card');
    const head = el('div', 'tool-head');
    head.appendChild(el('span', 't-icon', TOOL_ICONS[name] || (name.startsWith('mcp_') ? '🔌' : '⚙️')));
    head.appendChild(el('span', 't-name', name));
    head.appendChild(el('span', 't-arg', toolArgSummary(name, args)));
    const stateEl = el('span', 't-state run', t('toolRun'));
    head.appendChild(stateEl);
    const body = el('div', 'tool-body', '');
    let hasDiff = false;
    if (name === 'write_file' && args && typeof args.content === 'string') {
      body.textContent = args.content.slice(0, 4000);
      card.classList.add('open');
    } else if (name === 'edit_file' && args && typeof args.old_string === 'string') {
      // Diff colorato al posto della preview grezza degli argomenti.
      body.appendChild(el('div', 'diff-path', String(args.path || '')));
      body.appendChild(buildDiffEl(args.old_string, typeof args.new_string === 'string' ? args.new_string : ''));
      hasDiff = true;
      card.classList.add('open');
    }
    card.appendChild(head);
    card.appendChild(body);
    head.addEventListener('click', () => card.classList.toggle('open'));
    a.wrap.appendChild(card);
    state.toolCards.set(id, { card, body, stateEl, hasDiff });
    scrollDown();
  }

  function endToolCard(id, output) {
    const tc = state.toolCards.get(id);
    if (!tc) return;
    const denied = output.startsWith('PERMESSO NEGATO') || output.startsWith('INTERROTTO');
    const isErr = output.startsWith('ERRORE');
    tc.stateEl.textContent = denied ? t('toolDeny') : isErr ? t('toolErr') : t('toolDone');
    tc.stateEl.className = 't-state ' + (denied || isErr ? 'deny' : 'done');
    if (tc.hasDiff) {
      // La card di edit_file mantiene il diff: l'output va in un blocco separato.
      if (!tc.outEl) { tc.outEl = el('div', 'tool-out'); tc.body.appendChild(tc.outEl); }
      tc.outEl.textContent = output.slice(0, 8000);
    } else {
      tc.body.textContent = output.slice(0, 8000);
    }
    scrollDown();
  }

  function addSysChip(text, kind) {
    clearEmpty();
    const wrap = el('div', 'sys-chip');
    const chip = el('span', 'chip ' + (kind || ''), text);
    wrap.appendChild(chip);
    chat.appendChild(wrap);
    scrollDown();
  }

  // ---------- Permessi ----------
  function showPermission(req) {
    const a = ensureAssistant();
    const card = el('div', 'perm-card');
    card.appendChild(el('div', 'perm-title', t('permRequest', req.name)));
    const detail = el('div', 'perm-detail');
    if (req.name === 'run_command' || req.name === 'run_background') detail.textContent = req.args.command || '';
    else if (req.name === 'web_fetch') {
      // URL NORMALIZZATO, non la stringa grezza: newline/tab nell'argomento
      // permetterebbero di mostrare un host e contattarne un altro.
      let shown = String(req.args.url || '').slice(0, 600);
      try {
        const u = new URL(req.args.url);
        shown = u.href.slice(0, 600) + '\nHost: ' + u.hostname;
      } catch { /* URL malformato: si mostra il grezzo troncato */ }
      detail.textContent = shown;
    }
    else if (req.name === 'write_file') detail.textContent = `${req.args.path}\n---\n${String(req.args.content || '').slice(0, 1500)}`;
    else if (req.name === 'edit_file') detail.textContent = `${req.args.path}\n--- rimuove ---\n${String(req.args.old_string || '').slice(0, 600)}\n--- inserisce ---\n${String(req.args.new_string || '').slice(0, 600)}`;
    else detail.textContent = JSON.stringify(req.args, null, 2).slice(0, 1500);
    card.appendChild(detail);
    // Path fuori dal workspace: avviso ben visibile (il server chiede sempre in questo caso).
    if (req.outside) card.appendChild(el('div', 'perm-outside', t('permOutside')));
    const actions = el('div', 'perm-actions');
    const mk = (label, decision, cls) => {
      const b = el('button', cls || '', label);
      b.addEventListener('click', () => {
        send({ type: 'permission', id: req.id, decision });
        actions.remove();
        card.appendChild(el('div', 'perm-done', decision === 'deny' ? t('deniedTxt') : t('allowedOnce')));
      });
      return b;
    };
    actions.appendChild(mk(t('allowOnce'), 'allow', 'allow'));
    actions.appendChild(mk(t('denyBtn'), 'deny'));
    card.appendChild(actions);
    a.wrap.appendChild(card);
    scrollDown(true);
  }

  // ---------- Stato / status line ----------
  function setRunning(running) {
    state.running = running;
    btnSend.classList.toggle('hidden', running);
    btnStop.classList.toggle('hidden', !running);
    if (!running) {
      statusLine.classList.add('hidden');
      modelDot.className = 'dot ' + (state.currentModel ? 'ok' : '');
    }
  }

  function setStatus(text) {
    statusLine.innerHTML = '';
    const sp = el('span', 'spinner');
    statusLine.appendChild(sp);
    statusLine.appendChild(el('span', '', text));
    statusLine.classList.remove('hidden');
  }

  // ---------- Modalità permessi ----------
  function renderPermMode() {
    const auto = state.permissionMode !== 'ask';
    permToggle.className = auto ? 'auto' : 'ask';
    permToggle.textContent = auto ? t('permAuto') : t('permAsk');
    permToggle.title = auto ? t('permAutoTip') : t('permAskTip');
  }

  // ---------- Barra della finestra di contesto ----------
  const ctxFill = $('#ctx-fill');
  const ctxLabel = $('#ctx-label');

  function fmtTokens(n) {
    return n >= 1000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n);
  }

  function updateCtxBar(tokens) {
    const max = state.ctxMax || 500000;
    state.ctxTokens = tokens;
    const pct = Math.min(100, (tokens / max) * 100);
    ctxFill.style.width = pct + '%';
    ctxFill.className = pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : '';
    ctxLabel.textContent = `${fmtTokens(tokens)} / ${fmtTokens(max)}`;
    $('#ctx-wrap').title = t('ctxTitle', fmtTokens(max));
  }

  // ---------- Nota (blocco markdown non streaming, es. handoff) ----------
  function addNote(text) {
    clearEmpty();
    const wrap = el('div', 'msg assistant');
    const who = el('div', 'who');
    who.appendChild(el('span', '', 'PROMETEO'));
    wrap.appendChild(who);
    const mdEl = el('div', 'md');
    const html = marked.parse(text);
    if (window.DOMPurify) { mdEl.innerHTML = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } }); highlightCode(mdEl); }
    else mdEl.textContent = text;
    wrap.appendChild(mdEl);
    chat.appendChild(wrap);
    scrollDown();
  }

  // ---------- Modalità agente (Singolo / Factory) ----------
  function renderModeToggle() {
    const factory = state.mode === 'factory';
    modeToggle.className = factory ? 'factory' : 'single';
    modeToggle.textContent = factory ? t('modeFactory') : t('modeSingle');
    modeToggle.title = factory ? t('modeTipFactory') : t('modeTipSingle');
  }

  // ---------- Aree: Home (solo chat) / Code (agente con tool) ----------
  function renderAreaTabs() {
    const home = state.mode === 'chat';
    tabHome.classList.toggle('active', home);
    tabCode.classList.toggle('active', !home);
    tabHome.title = t('tabHomeTip');
    tabCode.title = t('tabCodeTip');
    // body.area-home nasconde workspace, permessi e toggle Factory (v. style.css)
    document.body.classList.toggle('area-home', home);
    input.placeholder = home ? t('placeholderHome') : t('placeholder');
  }

  const PHASE_KEYS = {
    architect: 'roleArchitect', developer: 'roleDeveloper',
    reviewer: 'roleReviewer', fixer: 'roleFixer', done: 'roleDone'
  };

  function addPhaseChip(role, round) {
    const label = t(PHASE_KEYS[role] || role) + (round ? ` — ${t('roundLbl', round)}` : '');
    clearEmpty();
    const wrap = el('div', 'sys-chip');
    wrap.appendChild(el('span', 'chip phase', label));
    chat.appendChild(wrap);
    scrollDown();
  }

  // ---------- Testi statici (rieseguito al cambio lingua) ----------
  // Banner sopra la casella: appare solo quando non c'è nessuna chiave API.
  function updateKeyBanner() {
    const el = $('#key-banner');
    if (!el) return;
    el.textContent = t('noKeysBanner');
    el.classList.toggle('hidden', state.apiKeyCount > 0);
  }

  function applyStaticTexts() {
    $('#btn-new').textContent = t('newChat');
    $('#btn-ws').textContent = t('change');
    $('#btn-settings').title = t('settingsBtn');
    $('.ws-row').title = t('wsTooltip');
    $('.powered').textContent = t('tagline');
    $('.mp-title').textContent = t('chainTitle');
    $('.mp-hint').textContent = t('chainHint');
    $('#plan-title').textContent = t('planTitle');
    input.placeholder = t('placeholder');
    renderPermMode();
    renderModeToggle();
    renderAreaTabs();
  }

  // ---------- Catena modelli ----------
  function renderChain() {
    modelChain.innerHTML = '';
    state.models.forEach((m, i) => {
      const item = el('div', 'chain-item');
      if (m === state.currentModel) item.classList.add('current');
      if (m === state.forcedModel) item.classList.add('forced');
      item.appendChild(el('span', 'ci-num', String(i + 1)));
      item.appendChild(el('span', '', m));
      const h = state.health.find(x => x.model === m);
      const st = el('span', 'ci-state');
      if (h && h.inCooldown) { st.textContent = t('cooldown'); st.classList.add('cool'); }
      else if (m === state.currentModel) { st.textContent = t('active'); st.classList.add('okk'); }
      item.appendChild(st);
      item.title = m === state.forcedModel ? t('unforceTip') : t('forceTip');
      item.addEventListener('click', () => {
        const target = state.forcedModel === m ? null : m;
        send({ type: 'force_model', model: target });
      });
      modelChain.appendChild(item);
    });
  }

  // ---------- Sessioni ----------
  function renderSessions(sessions) {
    sessionList.innerHTML = '';
    for (const s of sessions) {
      const item = el('div', 'session-item');
      if (s.id === state.activeSession) item.classList.add('active');
      item.appendChild(el('span', '', s.mode === 'chat' ? '💬' : s.mode === 'factory' ? '🏭' : '🛠'));
      const titleEl = el('span', '', s.title || t('sessionFallback'));
      titleEl.style.overflow = 'hidden'; titleEl.style.textOverflow = 'ellipsis';
      item.appendChild(titleEl);
      const del = el('button', 'del', '✕');
      del.title = t('delSession');
      del.addEventListener('click', ev => {
        ev.stopPropagation();
        send({ type: 'delete_session', id: s.id });
      });
      item.appendChild(del);
      item.addEventListener('click', () => send({ type: 'load_session', id: s.id }));
      sessionList.appendChild(item);
    }
  }

  function replayTranscript(transcript) {
    chat.innerHTML = '';
    state.curAssistant = null;
    state.curThinking = null;
    state.toolCards.clear();
    renderPlan([]); // la sessione caricata ripopola il piano dai suoi eventi 'plan'
    if (!transcript || !transcript.length) { showEmpty(); return; }
    for (const item of transcript) {
      if (item.kind === 'user') {
        state.curAssistant = null;
        state.curThinking = null;
        addUserMsg(item.text);
      }
      else if (item.kind === 'assistant') {
        // Ogni item 'assistant' è un'iterazione del modello: apre un nuovo
        // blocco, e le tool card successive si attaccano a questo blocco.
        state.curAssistant = null;
        state.curThinking = null;
        const a = ensureAssistant();
        if (item.model) a.whoModel.textContent = item.model;
        if (item.reasoning) {
          const th = ensureThinking();
          th.raw = item.reasoning;
          th.body.textContent = item.reasoning;
        }
        a.raw = item.text || '';
        renderAssistant();
        state.curThinking = null;
      }
      else if (item.kind === 'tool_start') addToolCard(item.id, item.name, item.args);
      else if (item.kind === 'tool_end') endToolCard(item.id, item.output || '');
      else if (item.kind === 'fallback') { if (state.showApiErrors) addSysChip(t('fallbackChip', item.from, (item.reason || '').slice(0, 120)), 'warn'); }
      else if (item.kind === 'key_retry') { if (state.showApiErrors) addSysChip(t('keyRetryChip', item.model, item.keyIndex, (item.reason || '').slice(0, 80)), 'warn'); }
      else if (item.kind === 'empty_response') { if (state.showApiErrors) addSysChip(t('emptyRespChip', item.model), 'warn'); }
      else if (item.kind === 'error') addSysChip('✗ ' + item.text, 'err');
      else if (item.kind === 'system') {
        // Le vecchie sessioni salvavano la risposta vuota come chip di sistema '∅ …'.
        if (state.showApiErrors || !/^∅/.test(item.text || '')) addSysChip(item.text, '');
      }
      else if (item.kind === 'phase') {
        state.curAssistant = null;
        state.curThinking = null;
        addPhaseChip(item.role, item.round);
      }
      else if (item.kind === 'task_type') addSysChip(t('task_' + item.taskType), '');
      else if (item.kind === 'compact') addSysChip(t('compactChip', fmtTokens(item.before || 0), fmtTokens(item.after || 0)), '');
      else if (item.kind === 'note') addNote(item.text || '');
      else if (item.kind === 'handoff') addSysChip(t('handoffChip', item.file), '');
      else if (item.kind === 'plan') renderPlan(item.steps || []);
    }
    state.curAssistant = null;
    scrollDown(true);
  }

  // ---------- WebSocket ----------
  function send(obj) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(obj));
  }

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    state.ws = ws;

    ws.addEventListener('open', () => {
      modelDot.className = 'dot ok';
    });

    ws.addEventListener('close', () => {
      modelDot.className = 'dot err';
      modelName.textContent = t('disconnected');
      setRunning(false);
      setTimeout(connect, 1500);
    });

    ws.addEventListener('message', ev => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      handleMessage(msg);
    });
  }

  let renderQueued = false;
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      renderAssistant();
      scrollDown();
    });
  }

  function handleMessage(msg) {
    switch (msg.type) {
      case 'hello': {
        state.models = msg.models || [];
        state.health = msg.health || [];
        state.permissionMode = msg.permissionMode || 'auto';
        state.showApiErrors = msg.showApiErrors === true;
        state.mode = msg.mode || 'single';
        state.apiKeyCount = typeof msg.apiKeyCount === 'number' ? msg.apiKeyCount : 1;
        state.ctxMax = msg.contextWindow || 500000;
        if (msg.language && msg.language !== state.language) {
          state.language = msg.language;
          window.pmI18n.setLang(msg.language);
        }
        applyStaticTexts();
        updateKeyBanner();
        wsPath.textContent = msg.workspace || '—';
        renderSessions(msg.sessions || []);
        renderChain();
        const isFresh = msg.reason === 'new_session' || !state.firstHelloDone;
        if (isFresh) {
          state.firstHelloDone = true;
          state.activeSession = msg.sessionId;
          state.forcedModel = null;
          chatTitle.textContent = t('newSession');
          showEmpty();
          updateCtxBar(0);
          if (!state.currentModel) modelName.textContent = t('autoChain', state.models.length);
        } else {
          // Riconnessione: NON cancellare la chat a schermo. Se c'era una
          // conversazione, ricaricala dal disco (il server la salva su close).
          setRunning(false);
          addSysChip(t('reconnected'), '');
          const hasContent = document.querySelectorAll('.msg.user').length > 0;
          if (hasContent && state.activeSession) {
            send({ type: 'load_session', id: state.activeSession });
          } else {
            state.activeSession = msg.sessionId;
          }
        }
        break;
      }

      case 'title':
        chatTitle.textContent = msg.title;
        break;

      case 'sessions':
        renderSessions(msg.sessions || []);
        break;

      case 'session_loaded':
        state.activeSession = msg.sessionId;
        chatTitle.textContent = msg.title || t('sessionFallback');
        wsPath.textContent = msg.workspace || '—';
        if (msg.mode) { state.mode = msg.mode; renderModeToggle(); renderAreaTabs(); }
        if (msg.contextWindow) state.ctxMax = msg.contextWindow;
        updateCtxBar(msg.contextTokens || 0);
        replayTranscript(msg.transcript);
        setRunning(false);
        break;

      case 'workspace':
        wsPath.textContent = msg.workspace;
        break;

      case 'model_attempt':
        modelName.textContent = msg.model + (msg.keyIndex > 1 ? ` (API ${msg.keyIndex})` : '');
        modelDot.className = 'dot busy';
        setStatus(t('statusQuery', msg.model));
        break;

      case 'model':
        // Fine iterazione: se il giro precedente ha eseguito tool, il prossimo
        // contenuto (anche solo tool) appartiene a un nuovo blocco assistant.
        if (state.afterTools) {
          state.afterTools = false;
          state.curAssistant = null;
          state.curThinking = null;
        }
        state.currentModel = msg.model;
        modelName.textContent = msg.model;
        if (state.curAssistant) state.curAssistant.whoModel.textContent = msg.model;
        renderChain();
        break;

      case 'fallback':
        state.health = state.health.map(h => h.model === msg.from ? { ...h, inCooldown: true } : h);
        // Scarta il testo parziale del tentativo fallito: il prossimo modello
        // ristreama la risposta da zero. Il reset dei buffer resta SEMPRE
        // attivo: l'interruttore "Errori API" nasconde solo la chip.
        if (state.curAssistant) { state.curAssistant.raw = ''; renderAssistant(); }
        if (state.curThinking) { state.curThinking.raw = ''; state.curThinking.body.textContent = ''; }
        if (state.showApiErrors) addSysChip(t('fallbackChip', msg.from, (msg.reason || '').slice(0, 140)), 'warn');
        renderChain();
        break;

      case 'mode': {
        state.mode = msg.mode;
        renderModeToggle();
        renderAreaTabs();
        // Su una chat ancora vuota basta rifare l'area vuota (sottotitolo giusto);
        // a conversazione avviata si segnala il cambio con una chip.
        if (document.querySelector('#empty')) showEmpty();
        else addSysChip(msg.mode === 'factory' ? t('modeChipFactory') : msg.mode === 'chat' ? t('modeChipHome') : t('modeChipSingle'), '');
        break;
      }

      case 'phase':
        finishPartialText();
        state.curAssistant = null;
        state.curThinking = null;
        state.afterTools = false;
        addPhaseChip(msg.role, msg.round);
        break;

      case 'task_type':
        addSysChip(t('task_' + msg.taskType), '');
        break;

      case 'context':
        if (msg.max) state.ctxMax = msg.max;
        updateCtxBar(msg.tokens || 0);
        break;

      case 'compact_start':
        addSysChip(msg.auto ? t('autoCompactChip') : t('compactStartChip'), 'warn');
        setStatus(t('compactStartChip'));
        break;

      case 'compact_done':
        if (msg.max) state.ctxMax = msg.max;
        updateCtxBar(msg.tokens || 0);
        addSysChip(t('compactChip', fmtTokens(msg.before || 0), fmtTokens(msg.after || 0)), '');
        break;

      case 'note':
        addNote(msg.text || '');
        break;

      case 'handoff_done':
        addSysChip(t('handoffChip', msg.file), '');
        break;

      case 'permission_mode':
        state.permissionMode = msg.mode;
        renderPermMode();
        addSysChip(msg.mode === 'ask' ? t('permModeAsk') : t('permModeAuto'), '');
        break;

      case 'empty_response':
        if (state.showApiErrors) addSysChip(t('emptyRespChip', msg.model), 'warn');
        break;

      case 'key_retry':
        // Il tentativo con la nuova chiave ristreama da zero: scarta il parziale.
        // (reset SEMPRE attivo, la chip è opzionale — vedi 'fallback')
        if (state.curAssistant) { state.curAssistant.raw = ''; renderAssistant(); }
        if (state.curThinking) { state.curThinking.raw = ''; state.curThinking.body.textContent = ''; }
        if (state.showApiErrors) addSysChip(t('keyRetryChip', msg.model, msg.keyIndex, (msg.reason || '').slice(0, 100)), 'warn');
        break;

      case 'forced_model':
        state.forcedModel = msg.model;
        renderChain();
        addSysChip(msg.model ? t('forcedChip', msg.model) : t('autoModelChip'), '');
        break;

      case 'settings':
        openSettings(msg);
        break;

      case 'settings_saved': {
        state.models = msg.models || state.models;
        state.health = msg.health || state.health;
        state.apiKeyCount = typeof msg.apiKeyCount === 'number' ? msg.apiKeyCount : state.apiKeyCount;
        if (typeof msg.showApiErrors === 'boolean') state.showApiErrors = msg.showApiErrors;
        updateKeyBanner();
        if (msg.language && msg.language !== state.language) {
          state.language = msg.language;
          window.pmI18n.setLang(msg.language);
          applyStaticTexts();
        }
        renderChain();
        if (!state.currentModel) modelName.textContent = t('autoChain', state.models.length);
        closeSettings();
        addSysChip(t('sSaved'), '');
        break;
      }

      case 'health':
        state.health = msg.health || [];
        renderChain();
        break;

      case 'reasoning': {
        if (state.afterTools) { state.afterTools = false; state.curAssistant = null; state.curThinking = null; }
        const th = ensureThinking();
        th.raw += msg.text;
        th.body.textContent = th.raw;
        setStatus(t('statusThinking'));
        scrollDown();
        break;
      }

      case 'delta': {
        if (state.afterTools) { state.afterTools = false; state.curAssistant = null; state.curThinking = null; }
        const a = ensureAssistant();
        a.raw += msg.text;
        setStatus(t('statusWriting'));
        queueRender();
        break;
      }

      case 'tool_start':
        finishPartialText();
        addToolCard(msg.id, msg.name, msg.args);
        setStatus(t('statusTool', msg.name));
        break;

      case 'tool_end':
        endToolCard(msg.id, msg.output || '');
        state.afterTools = true;
        break;

      case 'plan':
        renderPlan(msg.steps || []);
        break;

      case 'permission_request':
        showPermission(msg);
        setStatus(t('statusPerm'));
        break;

      case 'done':
        finishAssistant();
        setRunning(false);
        break;

      case 'aborted':
        finishAssistant();
        addSysChip(t('interrupted'), '');
        setRunning(false);
        break;

      case 'no_keys':
        // Nessuna chiave API configurata: niente chiamate al modello.
        finishAssistant();
        addSysChip(t('noKeysErr'), 'err');
        setRunning(false);
        updateKeyBanner();
        break;

      case 'error':
        finishAssistant();
        addSysChip('✗ ' + msg.text, 'err');
        setRunning(false);
        break;

      default:
        break;
    }
  }

  // Quando parte un tool, il testo parziale resta nel blocco corrente ma il
  // prossimo delta (nuovo giro del loop) deve aprire un nuovo blocco assistant.
  function finishPartialText() {
    renderAssistant();
    state.curThinking = null;
  }

  // ---------- Comandi slash ----------
  const SLASH_COMMANDS = ['init', 'audit', 'compact', 'handoff', 'revert'];
  const slashMenu = $('#slash-menu');

  // In Home (solo chat) l'unico comando sensato è /compact: niente workspace né tool.
  function availableSlash() {
    return state.mode === 'chat' ? ['compact'] : SLASH_COMMANDS;
  }

  function renderSlashMenu(filter) {
    const items = availableSlash().filter(c => c.startsWith(filter));
    if (!items.length) { slashMenu.classList.add('hidden'); return; }
    slashMenu.innerHTML = '';
    for (const c of items) {
      const row = el('div', 'slash-item');
      row.appendChild(el('span', 'sc-name', '/' + c));
      row.appendChild(el('span', 'sc-desc', t('slash' + c.charAt(0).toUpperCase() + c.slice(1))));
      row.addEventListener('click', () => {
        input.value = '/' + c;
        slashMenu.classList.add('hidden');
        input.focus();
      });
      slashMenu.appendChild(row);
    }
    slashMenu.classList.remove('hidden');
  }

  function updateSlashMenu() {
    const v = input.value;
    if (v.startsWith('/') && !v.includes(' ') && v.length <= 20) renderSlashMenu(v.slice(1).toLowerCase());
    else slashMenu.classList.add('hidden');
  }

  // ---------- Input ----------
  function sendChat() {
    const text = input.value.trim();
    if (!text || state.running) return;
    slashMenu.classList.add('hidden');

    if (text.startsWith('/')) {
      const name = text.slice(1).trim().toLowerCase();
      if (!availableSlash().includes(name)) {
        addSysChip(t('unknownCmd', name), 'err');
        input.value = '';
        autoSize();
        return;
      }
      addUserMsg('/' + name);
      send({ type: 'command', name });
      input.value = '';
      autoSize();
      setRunning(true);
      setStatus(t('statusStart'));
      state.curAssistant = null;
      state.curThinking = null;
      return;
    }

    addUserMsg(text);
    send({ type: 'chat', text });
    input.value = '';
    autoSize();
    setRunning(true);
    setStatus(t('statusStart'));
    // il prossimo testo assistant è un nuovo messaggio
    state.curAssistant = null;
    state.curThinking = null;
  }

  function autoSize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 200) + 'px';
  }

  input.addEventListener('input', () => { autoSize(); updateSlashMenu(); });
  input.addEventListener('blur', () => setTimeout(() => slashMenu.classList.add('hidden'), 200));
  input.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      sendChat();
    }
  });
  btnSend.addEventListener('click', sendChat);
  btnStop.addEventListener('click', () => send({ type: 'stop' }));

  $('#btn-new').addEventListener('click', () => {
    state.currentModel = null;
    modelName.textContent = t('autoChain', state.models.length || 9);
    send({ type: 'new_session' });
  });

  permToggle.addEventListener('click', () => {
    const next = state.permissionMode === 'ask' ? 'auto' : 'ask';
    send({ type: 'set_permission_mode', mode: next });
  });

  modeToggle.addEventListener('click', () => {
    const next = state.mode === 'factory' ? 'single' : 'factory';
    send({ type: 'set_mode', mode: next });
  });

  // Tab Home/Code: il passaggio conserva la conversazione (swapAgent lato server).
  tabHome.addEventListener('click', () => {
    if (state.mode !== 'chat') send({ type: 'set_mode', mode: 'chat' });
  });
  tabCode.addEventListener('click', () => {
    if (state.mode === 'chat') send({ type: 'set_mode', mode: 'single' });
  });

  // ---------- Impostazioni ----------
  const sOverlay = $('#settings-overlay');
  const draft = { apiKeys: [], models: [], baseUrl: '', language: 'it', showApiErrors: false, projectMemory: true };
  // Default di fabbrica ricevuti dal server con il messaggio 'settings':
  // usati dal preset "NVIDIA NIM" per ripristinare endpoint e catena originali.
  let sDefaults = { baseUrl: '', models: [] };

  function maskKey(k) {
    return k.length > 18 ? k.slice(0, 10) + '••••••' + k.slice(-4) : k;
  }

  function renderDraftList(containerSel, items, mask) {
    const box = $(containerSel);
    box.innerHTML = '';
    items.forEach((val, i) => {
      const row = el('div', 's-row');
      row.appendChild(el('span', 's-num', String(i + 1)));
      row.appendChild(el('span', 's-val', mask ? maskKey(val) : val));
      const up = el('button', '', '↑'); up.title = t('sUp');
      const down = el('button', '', '↓'); down.title = t('sDown');
      const del = el('button', 's-del', '✕'); del.title = t('sRemove');
      up.addEventListener('click', () => {
        if (i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; renderSettingsLists(); }
      });
      down.addEventListener('click', () => {
        if (i < items.length - 1) { [items[i + 1], items[i]] = [items[i], items[i + 1]]; renderSettingsLists(); }
      });
      del.addEventListener('click', () => { items.splice(i, 1); renderSettingsLists(); });
      row.appendChild(up); row.appendChild(down); row.appendChild(del);
      box.appendChild(row);
    });
  }

  function renderSettingsLists() {
    renderDraftList('#s-keys-list', draft.apiKeys, true);
    renderDraftList('#s-models-list', draft.models, false);
  }

  function applySettingsTexts() {
    $('#s-title').textContent = t('sTitle');
    $('#s-lang-label').textContent = t('sLang');
    $('#s-mem-label').textContent = t('sMemLabel');
    $('#s-mem-help').textContent = t('sMemHelp');
    $('#s-mcp-label').textContent = t('sMcpLabel');
    $('#s-mcp-help').textContent = t('sMcpHelp');
    $('#s-apierr-label').textContent = t('sApiErrLabel');
    $('#s-apierr-help').textContent = t('sApiErrHelp');
    $('#s-endpoint-label').textContent = t('sEndpoint');
    $('#s-endpoint-help').textContent = t('sEndpointHelp');
    $('#s-baseurl').placeholder = t('sEndpointPh');
    $('#s-preset-omni').textContent = t('sPresetOmni');
    $('#s-preset-ollama').textContent = t('sPresetOllama');
    $('#s-preset-llamacpp').textContent = t('sPresetLlamaCpp');
    $('#s-preset-nim').textContent = t('sPresetNim');
    $('#s-keys-label').textContent = t('sKeys');
    $('#s-keys-help').textContent = t('sKeysHelp');
    $('#s-key-input').placeholder = t('sKeyPh');
    $('#s-key-add').textContent = t('sAdd');
    $('#s-models-label').textContent = t('sModels');
    $('#s-models-help').textContent = t('sModelsHelp');
    $('#s-model-input').placeholder = t('sModelPh');
    $('#s-model-add').textContent = t('sAdd');
    $('#s-save').textContent = t('sSave');
    $('#s-cancel').textContent = t('sCancel');
  }

  // Sezione Server MCP del pannello ⚙ (sola lettura: si configurano nel file
  // di config). Nomi ed errori sono testo esterno → solo textContent.
  function renderMcpList(mcp) {
    const box = $('#s-mcp-list');
    box.innerHTML = '';
    const configured = (mcp && mcp.configured) || [];
    const status = new Map(((mcp && mcp.status) || []).map(s => [s.name, s]));
    if (!configured.length) {
      box.appendChild(el('div', 's-help', t('sMcpNone')));
      return;
    }
    for (const name of configured) {
      const st = status.get(name);
      const row = el('div', 'mcp-row');
      const stato = st ? st.status : 'spento';
      row.appendChild(el('span', 'mcp-dot ' + (stato === 'attivo' ? 'ok' : stato === 'errore' ? 'err' : ''), '●'));
      row.appendChild(el('span', 'mcp-name', name));
      if (stato === 'attivo') row.appendChild(el('span', 'mcp-info', t('mcpTools', st.tools)));
      else if (st && st.error) {
        const e = el('span', 'mcp-info err', st.error.slice(0, 120));
        e.title = st.error;
        row.appendChild(e);
      }
      else row.appendChild(el('span', 'mcp-info', stato === 'avvio' ? t('mcpStStarting') : t('mcpStOff')));
      box.appendChild(row);
    }
  }

  function openSettings(msg) {
    draft.apiKeys = [...(msg.apiKeys || [])];
    draft.models = [...(msg.models || [])];
    draft.baseUrl = msg.baseUrl || '';
    draft.language = msg.language || state.language || 'it';
    draft.showApiErrors = msg.showApiErrors === true;
    draft.projectMemory = msg.projectMemory !== false;
    if (msg.defaults) sDefaults = msg.defaults;
    $('#s-apierr').checked = draft.showApiErrors;
    $('#s-mem').checked = draft.projectMemory;
    renderMcpList(msg.mcp);
    $('#s-baseurl').value = draft.baseUrl;
    presetEpoch++; // le probe preset di un'apertura precedente non contano più
    const omniStatus = $('#s-omni-status');
    omniStatus.textContent = '';
    omniStatus.className = 's-help hidden';
    const sel = $('#s-lang');
    sel.innerHTML = '';
    for (const l of window.pmI18n.languages) {
      const opt = el('option', '', window.pmI18n.labels[l]);
      opt.value = l;
      if (l === draft.language) opt.selected = true;
      sel.appendChild(opt);
    }
    applySettingsTexts();
    renderSettingsLists();
    sOverlay.classList.remove('hidden');
  }

  function closeSettings() {
    presetEpoch++; // invalida le probe preset ancora in volo
    sOverlay.classList.add('hidden');
  }

  function addFromInput(inputSel, list) {
    const inp = $(inputSel);
    const v = inp.value.trim();
    if (v && !list.includes(v)) { list.push(v); inp.value = ''; renderSettingsLists(); }
  }

  $('#btn-settings').addEventListener('click', () => send({ type: 'get_settings' }));
  $('#key-banner').addEventListener('click', () => send({ type: 'get_settings' }));
  $('#s-cancel').addEventListener('click', closeSettings);
  sOverlay.addEventListener('click', ev => { if (ev.target === sOverlay) closeSettings(); });
  $('#s-key-add').addEventListener('click', () => addFromInput('#s-key-input', draft.apiKeys));
  $('#s-model-add').addEventListener('click', () => addFromInput('#s-model-input', draft.models));
  $('#s-key-input').addEventListener('keydown', ev => { if (ev.key === 'Enter') addFromInput('#s-key-input', draft.apiKeys); });
  $('#s-model-input').addEventListener('keydown', ev => { if (ev.key === 'Enter') addFromInput('#s-model-input', draft.models); });
  $('#s-lang').addEventListener('change', ev => { draft.language = ev.target.value; });
  $('#s-apierr').addEventListener('change', ev => { draft.showApiErrors = ev.target.checked; });
  $('#s-mem').addEventListener('change', ev => { draft.projectMemory = ev.target.checked; });
  $('#s-baseurl').addEventListener('input', ev => { draft.baseUrl = ev.target.value.trim(); });

  // Solo l'ultimo click sui preset può scrivere draft/stato: una probe in
  // ritardo (fino a 2s) non deve sovrascrivere una scelta più recente né
  // sopravvivere a chiudi/riapri del pannello.
  let presetEpoch = 0;
  // Chiavi segnaposto piantate dai preset locali (quei backend ignorano il
  // bearer): il ritorno a NVIDIA NIM le toglie, o la catena andrebbe in 401.
  const CHIAVI_SEGNAPOSTO = ['omniroute-local', 'ollama-local', 'llamacpp-local'];

  // Stato del rilevamento dei backend locali sotto i pulsanti preset.
  function setOmniStatus(text, kind) {
    const st = $('#s-omni-status');
    st.textContent = text;
    st.className = 's-help ' + (kind || '');
  }

  // Preset "OmniRoute locale": rileva il gateway su localhost:20128 (il ping lo
  // fa il server: la CSP della UI consente fetch solo verso la stessa origine)
  // e, se c'è, imposta endpoint + modello 'auto'. Nulla è salvato finché non
  // si preme Salva.
  $('#s-preset-omni').addEventListener('click', async () => {
    const epoca = ++presetEpoch;
    setOmniStatus(t('omniChecking'), '');
    try {
      const r = await fetch('/api/local-ai/omniroute');
      const data = await r.json();
      if (epoca !== presetEpoch) return; // superato da un click o chiudi/riapri
      if (!data.found) { setOmniStatus(t('omniNotFound'), 'err'); return; }
      draft.baseUrl = 'http://localhost:20128/v1';
      $('#s-baseurl').value = draft.baseUrl;
      draft.models = ['auto'];
      // OmniRoute di default accetta qualunque chiave: un segnaposto sblocca
      // l'app anche senza chiavi NVIDIA.
      if (!draft.apiKeys.length) draft.apiKeys.push('omniroute-local');
      renderSettingsLists();
      setOmniStatus(t('omniFound', data.count || 0), 'ok');
    } catch {
      if (epoca === presetEpoch) setOmniStatus(t('omniNotFound'), 'err');
    }
  });

  // Preset "Ollama locale": rileva Ollama su localhost:11434 e mette in catena
  // i modelli chat installati (esclusi embedding/reranker, che non chattano).
  // Ollama ignora la chiave API: un segnaposto sblocca l'app se non ce ne sono.
  $('#s-preset-ollama').addEventListener('click', async () => {
    const epoca = ++presetEpoch;
    setOmniStatus(t('ollamaChecking'), '');
    try {
      const r = await fetch('/api/local-ai/ollama');
      const data = await r.json();
      if (epoca !== presetEpoch) return; // superato da un click o chiudi/riapri
      if (!data.found) { setOmniStatus(t('ollamaNotFound'), 'err'); return; }
      const modelli = (data.models || []).filter(m => !/embed|rerank/i.test(m)).slice(0, 10);
      if (!modelli.length) { setOmniStatus(t('ollamaNoModels'), 'err'); return; }
      draft.baseUrl = 'http://localhost:11434/v1';
      $('#s-baseurl').value = draft.baseUrl;
      draft.models = modelli;
      if (!draft.apiKeys.length) draft.apiKeys.push('ollama-local');
      renderSettingsLists();
      setOmniStatus(t('ollamaFound', modelli.length), 'ok');
    } catch {
      if (epoca === presetEpoch) setOmniStatus(t('ollamaNotFound'), 'err');
    }
  });

  // Preset "llama.cpp locale": rileva llama-server su localhost:8080 e usa il
  // modello che riporta (di solito uno solo, il .gguf caricato all'avvio).
  $('#s-preset-llamacpp').addEventListener('click', async () => {
    const epoca = ++presetEpoch;
    setOmniStatus(t('llcppChecking'), '');
    try {
      const r = await fetch('/api/local-ai/llamacpp');
      const data = await r.json();
      if (epoca !== presetEpoch) return; // superato da un click o chiudi/riapri
      if (!data.found) { setOmniStatus(t('llcppNotFound'), 'err'); return; }
      const id = (data.models && data.models[0]) || 'default';
      draft.baseUrl = 'http://localhost:8080/v1';
      $('#s-baseurl').value = draft.baseUrl;
      draft.models = [id];
      if (!draft.apiKeys.length) draft.apiKeys.push('llamacpp-local');
      renderSettingsLists();
      // nello stato si mostra solo il nome del file, non l'eventuale percorso
      setOmniStatus(t('llcppFound', id.split(/[\\/]/).pop()), 'ok');
    } catch {
      if (epoca === presetEpoch) setOmniStatus(t('llcppNotFound'), 'err');
    }
  });

  // Preset "NVIDIA NIM": ripristina endpoint e catena di fabbrica.
  $('#s-preset-nim').addEventListener('click', () => {
    presetEpoch++; // vince la scelta esplicita: le probe pendenti decadono
    // con NIM serve una chiave vera: via i segnaposto dei preset locali
    draft.apiKeys = draft.apiKeys.filter(k => !CHIAVI_SEGNAPOSTO.includes(k));
    if (sDefaults.baseUrl) {
      draft.baseUrl = sDefaults.baseUrl;
      $('#s-baseurl').value = draft.baseUrl;
    }
    if (sDefaults.models && sDefaults.models.length) draft.models = [...sDefaults.models];
    renderSettingsLists();
    setOmniStatus('', 'hidden');
  });

  $('#s-save').addEventListener('click', () => {
    if (!draft.apiKeys.length) { alert(t('sNeedKey')); return; }
    if (!draft.models.length) { alert(t('sNeedModel')); return; }
    send({ type: 'save_settings', settings: { apiKeys: draft.apiKeys, models: draft.models, baseUrl: draft.baseUrl, language: draft.language, showApiErrors: draft.showApiErrors === true, projectMemory: draft.projectMemory !== false } });
  });

  $('#btn-ws').addEventListener('click', async () => {
    let folder = null;
    if (window.pmNative && window.pmNative.pickFolder) {
      folder = await window.pmNative.pickFolder();
    } else {
      folder = prompt(t('wsPrompt'), wsPath.textContent);
    }
    if (folder) send({ type: 'set_workspace', path: folder });
  });

  $('#model-badge').addEventListener('click', ev => {
    ev.stopPropagation();
    modelPanel.classList.toggle('hidden');
    renderChain();
  });
  document.addEventListener('click', ev => {
    if (!modelPanel.classList.contains('hidden') && !modelPanel.contains(ev.target)) {
      modelPanel.classList.add('hidden');
    }
  });

  applyStaticTexts();
  connect();
  showEmpty();
})();
