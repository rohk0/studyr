/* =========================================================
   Studyr — client-side study app
   Providers: Groq (default), Anthropic, OpenAI, Demo
   Storage:   localStorage (notebooks + settings)
   ========================================================= */

// ---------- storage keys ----------
const LS_NOTEBOOKS = 'studyr.notebooks.v1';
const LS_ACTIVE    = 'studyr.activeId.v1';
const LS_SETTINGS  = 'studyr.settings.v1';

// ---------- built-in Groq proxy (Cloudflare Worker) ----------
// Holds the API key server-side so it's never exposed in the public site.
// Paste your deployed Worker URL here after deploying worker/worker.js.
// Example: 'https://studyr-proxy.rohk0.workers.dev'
const BUILTIN_PROXY_URL = 'https://studyr-proxy.drrahul1978.workers.dev';

// ---------- state ----------
let notebooks = loadNotebooks();
let activeId  = localStorage.getItem(LS_ACTIVE) || null;
let settings  = loadSettings();

// ---------- tiny helpers ----------
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const uid = () => Math.random().toString(36).slice(2, 10);

function loadNotebooks() {
  try { return JSON.parse(localStorage.getItem(LS_NOTEBOOKS)) || []; }
  catch { return []; }
}
function saveNotebooks() {
  localStorage.setItem(LS_NOTEBOOKS, JSON.stringify(notebooks));
}
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_SETTINGS)) || {};
    const provider = s.provider || 'groq';
    return {
      provider,
      apiKey: s.apiKey || '',
      model:  s.model  || defaultModelFor(provider),
    };
  } catch {
    return { provider: 'groq', apiKey: '', model: defaultModelFor('groq') };
  }
}
function saveSettings() { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); }
function defaultModelFor(p) {
  if (p === 'groq')      return 'llama-3.3-70b-versatile';
  if (p === 'anthropic') return 'claude-sonnet-4-6';
  if (p === 'openai')    return 'gpt-4o-mini';
  return 'demo';
}
function getActive() { return notebooks.find(n => n.id === activeId); }

function toast(msg, ms = 2200) {
  const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}

// escape HTML
function esc(s='') {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

// very small markdown → html (headings, bold, lists, paragraphs, code)
function md(text='') {
  let t = esc(text).replace(/\r\n/g, '\n');
  // code
  t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // bold
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // headings
  t = t.replace(/^###\s+(.*)$/gm, '<h3>$1</h3>')
       .replace(/^##\s+(.*)$/gm,  '<h2>$1</h2>')
       .replace(/^#\s+(.*)$/gm,   '<h1>$1</h1>');
  // lists
  t = t.replace(/(^|\n)([*\-]) (.*(?:\n[*\-] .*)*)/g, (_, p, __, block) => {
    const items = block.split(/\n[*\-] /).map(s => `<li>${s.replace(/^[*\-] /, '')}</li>`).join('');
    return `${p}<ul>${items}</ul>`;
  });
  t = t.replace(/(^|\n)(\d+)\. (.*(?:\n\d+\. .*)*)/g, (_, p, __, block) => {
    const items = block.split(/\n\d+\. /).map(s => `<li>${s.replace(/^\d+\. /, '')}</li>`).join('');
    return `${p}<ol>${items}</ol>`;
  });
  // paragraphs
  t = t.split(/\n{2,}/).map(p =>
    /^\s*<(h\d|ul|ol|pre|blockquote)/.test(p) ? p : `<p>${p.replace(/\n/g,'<br/>')}</p>`
  ).join('\n');
  return t;
}

/* ========================================================
   LANDING <-> APP
   ======================================================== */
$('#openAppBtn').addEventListener('click', openApp);
$('#heroStart' ).addEventListener('click', openApp);
$('#ctaStart'  ).addEventListener('click', openApp);
$('#backHomeBtn').addEventListener('click', () => {
  $('#app').classList.add('hidden');
  $('#landing').classList.remove('hidden');
  window.scrollTo({ top: 0 });
});

function openApp() {
  $('#landing').classList.add('hidden');
  $('#app').classList.remove('hidden');
  renderSidebar();
  renderWorkspace();
}

/* ========================================================
   NOTEBOOKS
   ======================================================== */
$('#newNotebookBtn').addEventListener('click', newNotebook);
$('#emptyNewBtn'   ).addEventListener('click', newNotebook);
$('#deleteNotebookBtn').addEventListener('click', deleteActive);
$('#notebookTitle').addEventListener('input', (e) => {
  const nb = getActive(); if (!nb) return;
  nb.title = e.target.value;
  nb.updatedAt = Date.now();
  saveNotebooks();
  renderSidebar();
});

function newNotebook() {
  const nb = {
    id: uid(),
    title: 'Untitled notebook',
    sources: [],
    outputs: {},   // { summary:'', flashcards:[], quiz:[], guide:'', concepts:'', mindmap:[] }
    chat:    [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  notebooks.unshift(nb);
  activeId = nb.id;
  localStorage.setItem(LS_ACTIVE, activeId);
  saveNotebooks();
  renderSidebar();
  renderWorkspace();
}
function deleteActive() {
  if (!activeId) return;
  if (!confirm('Delete this notebook?')) return;
  notebooks = notebooks.filter(n => n.id !== activeId);
  activeId = notebooks[0]?.id || null;
  localStorage.setItem(LS_ACTIVE, activeId || '');
  saveNotebooks();
  renderSidebar();
  renderWorkspace();
}
function renderSidebar() {
  const list = $('#notebookList');
  list.innerHTML = '';
  if (notebooks.length === 0) {
    list.innerHTML = '<div style="font-size:12px;color:#6b7280;padding:8px 4px;">No notebooks yet.</div>';
    return;
  }
  notebooks.forEach(nb => {
    const el = document.createElement('div');
    el.className = 'notebook-item' + (nb.id === activeId ? ' active' : '');
    el.innerHTML = `<span class="nb-title">${esc(nb.title)}</span>
                    <span class="nb-count">${nb.sources.length}</span>`;
    el.addEventListener('click', () => {
      activeId = nb.id;
      localStorage.setItem(LS_ACTIVE, activeId);
      renderSidebar();
      renderWorkspace();
    });
    list.appendChild(el);
  });
}
function renderWorkspace() {
  const nb = getActive();
  if (!nb) {
    $('#emptyState').classList.remove('hidden');
    $('#notebook').classList.add('hidden');
    return;
  }
  $('#emptyState').classList.add('hidden');
  $('#notebook').classList.remove('hidden');
  $('#notebookTitle').value = nb.title;
  renderSources();
  renderOutput(nb._activeTool);
  renderChat();
}

/* ========================================================
   SOURCES
   ======================================================== */
$$('.chip[data-add]').forEach(btn => {
  btn.addEventListener('click', () => handleAdd(btn.dataset.add));
});

function handleAdd(kind) {
  if (!getActive()) { newNotebook(); }
  if (kind === 'text') openModal('#textModal');
  if (kind === 'url')  openModal('#urlModal');
  if (kind === 'file') $('#fileInput').click();
  if (kind === 'find') openModal('#findModal');
}

// Text source
$('#saveTextBtn').addEventListener('click', () => {
  const title = $('#textTitle').value.trim() || 'Pasted text';
  const body  = $('#textBody').value.trim();
  if (!body) return toast('Paste some text first.');
  addSource({ type: 'text', title, content: body });
  $('#textTitle').value = ''; $('#textBody').value = '';
  closeModal('#textModal');
});

// File source
$('#fileInput').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  for (const f of files) {
    try {
      const content = await readFile(f);
      addSource({ type: 'file', title: f.name, content });
    } catch (err) {
      toast(`Couldn't read ${f.name}: ${err.message}`);
    }
  }
  e.target.value = '';
});
function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('read failed'));
    r.onload = () => resolve(String(r.result || ''));
    if (/pdf$/i.test(file.name)) {
      // PDFs: we don't bundle pdf.js; ask user to paste text for PDFs.
      reject(new Error('PDF text extraction not supported in-browser; paste the text instead.'));
    } else {
      r.readAsText(file);
    }
  });
}

// URL source
$('#fetchUrlBtn').addEventListener('click', async () => {
  const url = $('#urlInput').value.trim();
  if (!url) return toast('Enter a URL.');
  toast('Fetching…');
  try {
    // Try direct fetch first
    let text = '';
    try {
      const res = await fetch(url);
      text = await res.text();
    } catch {
      // fallback through a public CORS reader
      const res = await fetch('https://r.jina.ai/' + url);
      text = await res.text();
    }
    const stripped = text
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200_000);
    addSource({ type: 'url', title: url, content: stripped, url });
    $('#urlInput').value = '';
    closeModal('#urlModal');
  } catch (err) {
    toast('Fetch failed — paste the text instead.');
  }
});

// Find sources (AI)
$('#runFindBtn').addEventListener('click', async () => {
  const topic = $('#findTopic').value.trim();
  if (!topic) return toast('Enter a topic.');
  const box = $('#findResults');
  box.innerHTML = '<div class="tool-loading"><div class="spinner"></div><span>Finding credible sources…</span></div>';
  try {
    const prompt =
`You are a research librarian. The user wants to study: "${topic}".
Suggest 5 high-quality freely-available sources (textbook chapters, Wikipedia, Khan Academy, MIT OCW, reputable articles, etc).
Respond with ONLY valid JSON in this shape:
{"sources":[{"title":"...","url":"...","summary":"1-2 sentence why it's useful","snippet":"3-5 sentence overview of the topic pulled from general knowledge (this will be added as a study source)"}]}`;
    const raw = await callLLM([{ role: 'user', content: prompt }], { json: true });
    const data = parseJSON(raw);
    const items = (data && data.sources) || [];
    if (!items.length) { box.innerHTML = '<p style="color:#8b93a1;font-size:13px;">No results. Try a different topic.</p>'; return; }
    box.innerHTML = '';
    items.forEach(it => {
      const row = document.createElement('div');
      row.className = 'find-result';
      row.innerHTML = `
        <div class="fr-body">
          <div class="fr-title">${esc(it.title || 'Untitled')}</div>
          <div class="fr-desc">${esc(it.summary || '')}</div>
          ${it.url ? `<div class="fr-desc" style="margin-top:4px;"><a href="${esc(it.url)}" target="_blank" style="color:#7c5cff;">${esc(it.url)}</a></div>` : ''}
        </div>
        <button class="btn btn-outline btn-sm">+ Add</button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        addSource({
          type: 'ai',
          title: it.title || topic,
          url: it.url || '',
          content: `Topic: ${topic}\n\n${it.summary || ''}\n\n${it.snippet || ''}`,
        });
        row.querySelector('button').textContent = '✓ Added';
        row.querySelector('button').disabled = true;
      });
      box.appendChild(row);
    });
  } catch (err) {
    box.innerHTML = `<p style="color:#ff8080;font-size:13px;">${esc(err.message)}</p>`;
  }
});

function addSource(src) {
  const nb = getActive(); if (!nb) return;
  src.id = uid();
  src.addedAt = Date.now();
  nb.sources.push(src);
  nb.updatedAt = Date.now();
  // auto-title from first source if still untitled
  if (nb.title === 'Untitled notebook' && nb.sources.length === 1) {
    nb.title = src.title.length > 40 ? src.title.slice(0, 40) + '…' : src.title;
    $('#notebookTitle').value = nb.title;
  }
  saveNotebooks();
  renderSidebar();
  renderSources();
  toast('Source added.');
}
function removeSource(id) {
  const nb = getActive(); if (!nb) return;
  nb.sources = nb.sources.filter(s => s.id !== id);
  saveNotebooks();
  renderSidebar();
  renderSources();
}
function renderSources() {
  const nb = getActive(); if (!nb) return;
  $('#sourceCount').textContent = nb.sources.length;
  const list = $('#sourceList');
  list.innerHTML = '';
  if (nb.sources.length === 0) {
    list.innerHTML = '<div style="color:#6b7280;font-size:13px;text-align:center;padding:20px 0;">Add a source to get started.</div>';
    return;
  }
  nb.sources.forEach(s => {
    const icon = s.type === 'file' ? '📄' : s.type === 'url' ? '🔗' : s.type === 'ai' ? '🤖' : '✍️';
    const card = document.createElement('div');
    card.className = 'source-card';
    card.innerHTML = `
      <div class="src-row">
        <span class="src-icon">${icon}</span>
        <span class="src-title">${esc(s.title)}</span>
        <button class="src-del" title="Remove">✕</button>
      </div>
      <div class="src-meta">${(s.content || '').length.toLocaleString()} chars · ${s.type}</div>
    `;
    card.querySelector('.src-del').addEventListener('click', (e) => {
      e.stopPropagation(); removeSource(s.id);
    });
    list.appendChild(card);
  });
}

/* ========================================================
   TOOLS (summary / flashcards / quiz / guide / concepts / mindmap)
   ======================================================== */
$$('.tool-btn').forEach(b => {
  b.addEventListener('click', () => runTool(b.dataset.tool));
});

async function runTool(tool) {
  const nb = getActive(); if (!nb) return;
  if (nb.sources.length === 0) return toast('Add at least one source first.');
  nb._activeTool = tool;
  $$('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  const out = $('#toolOutput');
  out.innerHTML = `<div class="tool-loading"><div class="spinner"></div><span>Generating ${tool}…</span></div>`;

  const src = sourcesAsContext(nb);
  try {
    if (tool === 'summary') {
      const prompt = `You are a study assistant. Write a clear, well-structured study summary of the sources below. Use markdown with headings and bullet points. Focus on what a student needs to know.

SOURCES:
${src}`;
      const text = await callLLM([{ role: 'user', content: prompt }]);
      nb.outputs.summary = text;

    } else if (tool === 'flashcards') {
      const prompt = `Create study flashcards from the sources below. Make 10-15 cards covering the most important concepts. Return ONLY valid JSON:
{"cards":[{"q":"question","a":"concise answer"}]}

SOURCES:
${src}`;
      const raw = await callLLM([{ role: 'user', content: prompt }], { json: true });
      nb.outputs.flashcards = parseJSON(raw)?.cards || [];

    } else if (tool === 'quiz') {
      const prompt = `Create a multiple-choice quiz (8 questions) from the sources below. Return ONLY valid JSON:
{"questions":[{"q":"question","options":["A","B","C","D"],"correct":0,"explanation":"why"}]}
The "correct" field is the 0-based index of the correct option.

SOURCES:
${src}`;
      const raw = await callLLM([{ role: 'user', content: prompt }], { json: true });
      nb.outputs.quiz = parseJSON(raw)?.questions || [];

    } else if (tool === 'guide') {
      const prompt = `Write an exam-ready study guide from the sources below. Structure with clear markdown: overview, key topics (with sub-bullets), key terms (bold them), and a 'things likely to appear on a test' section at the end.

SOURCES:
${src}`;
      const text = await callLLM([{ role: 'user', content: prompt }]);
      nb.outputs.guide = text;

    } else if (tool === 'concepts') {
      const prompt = `List the 10-15 most important key concepts from the sources below. For each: bold term, one-line definition, and why it matters. Use markdown bullets.

SOURCES:
${src}`;
      const text = await callLLM([{ role: 'user', content: prompt }]);
      nb.outputs.concepts = text;

    } else if (tool === 'mindmap') {
      const prompt = `Build a hierarchical mind map from the sources below. Return ONLY valid JSON:
{"root":"central topic","branches":[{"label":"main branch","children":[{"label":"sub-topic","children":[{"label":"detail"}]}]}]}
3 levels deep is ideal. 4-6 main branches.

SOURCES:
${src}`;
      const raw = await callLLM([{ role: 'user', content: prompt }], { json: true });
      nb.outputs.mindmap = parseJSON(raw);
    }
    nb.updatedAt = Date.now();
    saveNotebooks();
    renderOutput(tool);
  } catch (err) {
    out.innerHTML = `<div style="color:#ff8080;padding:20px;">⚠️ ${esc(err.message)}</div>
      <p style="color:#8b93a1;font-size:13px;">Check your API key in Settings, or try Demo mode.</p>`;
  }
}

function renderOutput(tool) {
  const nb = getActive(); if (!nb) return;
  const out = $('#toolOutput');
  if (!tool) { out.innerHTML = '<div class="tool-empty"><p>Pick a tool above to generate study materials from your sources.</p></div>'; return; }
  $$('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));

  if (tool === 'summary')  return renderMD(out, nb.outputs.summary);
  if (tool === 'guide')    return renderMD(out, nb.outputs.guide);
  if (tool === 'concepts') return renderMD(out, nb.outputs.concepts);
  if (tool === 'flashcards') return renderFlashcards(out, nb.outputs.flashcards || []);
  if (tool === 'quiz')       return renderQuiz(out, nb.outputs.quiz || []);
  if (tool === 'mindmap')    return renderMindmap(out, nb.outputs.mindmap);
}
function renderMD(out, text) {
  if (!text) return out.innerHTML = '<div class="tool-empty"><p>Click the tool again to generate.</p></div>';
  out.innerHTML = md(text);
}
function renderFlashcards(out, cards) {
  if (!cards.length) return out.innerHTML = '<div class="tool-empty"><p>No flashcards yet.</p></div>';
  out.innerHTML = `<div class="flash-deck">${cards.map((c, i) => `
    <div class="flash-card" data-i="${i}">
      <div class="q">${esc(c.q)}</div>
      <div class="a">${esc(c.a)}</div>
      <div class="flash-hint">Click to flip</div>
    </div>`).join('')}</div>`;
  $$('.flash-card', out).forEach(el => el.addEventListener('click', () => el.classList.toggle('flipped')));
}
function renderQuiz(out, qs) {
  if (!qs.length) return out.innerHTML = '<div class="tool-empty"><p>No quiz yet.</p></div>';
  out.innerHTML = qs.map((q, i) => `
    <div class="quiz-q" data-i="${i}">
      <div class="qn">${i+1}. ${esc(q.q)}</div>
      ${(q.options||[]).map((o, j) => `<button class="quiz-opt" data-q="${i}" data-o="${j}">${esc(o)}</button>`).join('')}
      <div class="quiz-expl hidden">${esc(q.explanation || '')}</div>
    </div>
  `).join('') + `<div class="quiz-score hidden" id="quizScore"></div>`;
  const answered = new Set();
  let correct = 0;
  $$('.quiz-opt', out).forEach(btn => {
    btn.addEventListener('click', () => {
      const qi = +btn.dataset.q, oi = +btn.dataset.o;
      if (answered.has(qi)) return;
      answered.add(qi);
      const q = qs[qi];
      const parent = btn.closest('.quiz-q');
      const opts = $$('.quiz-opt', parent);
      opts.forEach((o, idx) => {
        if (idx === q.correct) o.classList.add('correct');
        if (idx === oi && idx !== q.correct) o.classList.add('wrong');
      });
      parent.querySelector('.quiz-expl').classList.remove('hidden');
      if (oi === q.correct) correct++;
      if (answered.size === qs.length) {
        const s = $('#quizScore');
        s.classList.remove('hidden');
        s.textContent = `Score: ${correct} / ${qs.length}`;
      }
    });
  });
}
function renderMindmap(out, data) {
  if (!data || !data.root) return out.innerHTML = '<div class="tool-empty"><p>No mind map yet.</p></div>';
  const renderNode = (n) => {
    const kids = n.children && n.children.length
      ? `<ul>${n.children.map(c => `<li>${renderNode(c)}</li>`).join('')}</ul>` : '';
    return `<span class="mm-node">${esc(n.label || n.root || '')}</span>${kids}`;
  };
  const html = `<div class="mindmap"><ul><li>
    <span class="mm-node">${esc(data.root)}</span>
    ${data.branches && data.branches.length ? `<ul>${data.branches.map(b => `<li>${renderNode(b)}</li>`).join('')}</ul>` : ''}
  </li></ul></div>`;
  out.innerHTML = html;
}

/* ========================================================
   CHAT
   ======================================================== */
$('#chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nb = getActive(); if (!nb) return;
  const input = $('#chatInput');
  const q = input.value.trim();
  if (!q) return;
  if (nb.sources.length === 0) return toast('Add a source first so chat has something to cite.');
  input.value = '';
  nb.chat.push({ role: 'user', content: q });
  renderChat();

  nb.chat.push({ role: 'ai', content: '…', loading: true });
  renderChat();

  try {
    const src = sourcesAsContext(nb);
    const system = `You are a study assistant. Answer the user's question using ONLY the sources below. Cite the source title in brackets like [Source: <title>] at the end of claims. If the answer isn't in the sources, say so.

SOURCES:
${src}`;
    const messages = [
      { role: 'system', content: system },
      ...nb.chat.filter(m => !m.loading).slice(-12).map(m => ({
        role: m.role === 'ai' ? 'assistant' : 'user',
        content: m.content,
      })),
    ];
    const answer = await callLLM(messages);
    nb.chat.pop(); // remove loading
    nb.chat.push({ role: 'ai', content: answer });
  } catch (err) {
    nb.chat.pop();
    nb.chat.push({ role: 'ai', content: `⚠️ ${err.message}` });
  }
  nb.updatedAt = Date.now();
  saveNotebooks();
  renderChat();
});
function renderChat() {
  const nb = getActive(); if (!nb) return;
  const log = $('#chatLog');
  if (!nb.chat.length) {
    log.innerHTML = '<div class="chat-empty">Ask anything about your sources. Answers will cite the source used.</div>';
    return;
  }
  log.innerHTML = nb.chat.map(m => {
    if (m.loading) return `<div class="chat-msg ai"><div class="spinner" style="display:inline-block;vertical-align:middle;"></div> thinking…</div>`;
    if (m.role === 'user') return `<div class="chat-msg user">${esc(m.content)}</div>`;
    // pull [Source: ...] citations out
    const citeMatches = [...m.content.matchAll(/\[Source:\s*([^\]]+)\]/g)].map(x => x[1].trim());
    const cleaned = m.content.replace(/\[Source:[^\]]+\]/g, '').trim();
    const cite = citeMatches.length
      ? `<div class="cite">Cited: ${[...new Set(citeMatches)].map(esc).join(' · ')}</div>` : '';
    return `<div class="chat-msg ai">${md(cleaned)}${cite}</div>`;
  }).join('');
  log.scrollTop = log.scrollHeight;
}

/* ========================================================
   LLM PROVIDERS
   ======================================================== */
function sourcesAsContext(nb) {
  return nb.sources.map((s, i) =>
    `--- Source ${i+1}: "${s.title}" ---\n${(s.content || '').slice(0, 20_000)}`
  ).join('\n\n').slice(0, 90_000);
}

function parseJSON(raw) {
  if (!raw) return null;
  // try direct
  try { return JSON.parse(raw); } catch {}
  // extract first {...} block
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  return null;
}

async function callLLM(messages, opts = {}) {
  const { provider, apiKey, model } = settings;
  if (provider === 'demo') return demoResponse(messages, opts);

  // Groq can fall back to the built-in proxy when the user hasn't set their own key
  if (provider === 'groq') return callGroq(messages, model, apiKey, opts);

  if (!apiKey) throw new Error('No API key set. Open Settings and add one, or switch to Demo mode.');
  if (provider === 'anthropic') return callAnthropic(messages, model, apiKey, opts);
  if (provider === 'openai')    return callOpenAI(messages, model, apiKey, opts);
  throw new Error('Unknown provider: ' + provider);
}

async function callGroq(messages, model, apiKey, opts) {
  const body = {
    model: model || 'llama-3.3-70b-versatile',
    messages: messages.map(m => ({
      role: m.role === 'ai' ? 'assistant' : m.role,
      content: m.content,
    })),
    temperature: 0.3,
  };
  if (opts.json) body.response_format = { type: 'json_object' };

  // Route: user's own key → direct to Groq; otherwise → our proxy (no key exposed)
  let url, headers;
  if (apiKey) {
    url = 'https://api.groq.com/openai/v1/chat/completions';
    headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey };
  } else if (BUILTIN_PROXY_URL) {
    url = BUILTIN_PROXY_URL.replace(/\/$/, '') + '/chat';
    headers = { 'Content-Type': 'application/json' };
  } else {
    throw new Error('No Groq key set and no built-in proxy configured. Add a key in Settings or switch to Demo mode.');
  }

  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Groq error (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

async function callOpenAI(messages, model, apiKey, opts) {
  const body = {
    model: model || 'gpt-4o-mini',
    messages,
    temperature: 0.3,
  };
  if (opts.json) body.response_format = { type: 'json_object' };
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + apiKey,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

async function callAnthropic(messages, model, apiKey, opts) {
  // Anthropic has a separate system field
  let system = '';
  const msgs = [];
  for (const m of messages) {
    if (m.role === 'system') system += (system ? '\n\n' : '') + m.content;
    else msgs.push({ role: m.role === 'ai' ? 'assistant' : m.role, content: m.content });
  }
  const body = {
    model: model || 'claude-sonnet-4-6',
    max_tokens: 2048,
    system: system || undefined,
    messages: msgs,
  };
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Anthropic API error (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  return (data.content || []).map(b => b.text || '').join('\n');
}

/* ---------- Demo (offline) ---------- */
function demoResponse(messages, opts) {
  const last = messages[messages.length - 1]?.content || '';
  if (opts.json) {
    if (/flashcard|cards/i.test(last)) {
      return JSON.stringify({ cards: Array.from({length: 6}, (_, i) => ({
        q: `Demo question ${i+1}?`, a: `Demo answer ${i+1}. (Connect a real API key in Settings for real content.)`
      })) });
    }
    if (/quiz|questions/i.test(last)) {
      return JSON.stringify({ questions: Array.from({length: 4}, (_, i) => ({
        q: `Demo quiz question ${i+1}?`,
        options: ['Option A','Option B','Option C','Option D'],
        correct: i % 4,
        explanation: 'This is a demo. Plug in an API key for real quizzes.',
      })) });
    }
    if (/mind map|mindmap|root/i.test(last)) {
      return JSON.stringify({ root: 'Demo Topic', branches: [
        { label: 'Concept A', children: [{ label: 'Detail 1' }, { label: 'Detail 2' }] },
        { label: 'Concept B', children: [{ label: 'Detail 3' }, { label: 'Detail 4' }] },
        { label: 'Concept C', children: [{ label: 'Detail 5' }] },
      ] });
    }
    if (/sources/i.test(last)) {
      return JSON.stringify({ sources: [
        { title: 'Demo source 1', url: 'https://example.com/1', summary: 'A demo suggestion.', snippet: 'Demo snippet text.' },
        { title: 'Demo source 2', url: 'https://example.com/2', summary: 'Another demo suggestion.', snippet: 'Demo snippet text.' },
      ] });
    }
    return '{}';
  }
  return `# Demo mode\n\nThis is placeholder output. Open **Settings** and add a Groq, Anthropic, or OpenAI API key for real AI-generated study materials.\n\n- Your sources *are* being saved.\n- Try adding a key, then click the tool again.`;
}

/* ========================================================
   SETTINGS MODAL
   ======================================================== */
$('#settingsBtn').addEventListener('click', openSettings);
function openSettings() {
  $('#providerSel').value = settings.provider;
  $('#apiKeyInput').value = settings.apiKey;
  $('#modelInput').value  = settings.model;
  openModal('#settingsModal');
}
$('#providerSel').addEventListener('change', (e) => {
  $('#modelInput').value = defaultModelFor(e.target.value);
});
$('#saveSettingsBtn').addEventListener('click', () => {
  settings.provider = $('#providerSel').value;
  settings.apiKey   = $('#apiKeyInput').value.trim();
  settings.model    = $('#modelInput').value.trim() || defaultModelFor(settings.provider);
  saveSettings();
  closeModal('#settingsModal');
  toast('Settings saved.');
});

/* ========================================================
   MODAL PLUMBING
   ======================================================== */
function openModal(sel) { $(sel).classList.remove('hidden'); }
function closeModal(sel) { $(sel).classList.add('hidden'); }
$$('.modal').forEach(m => {
  m.addEventListener('click', (e) => {
    if (e.target === m) m.classList.add('hidden');
  });
  $$('[data-close]', m).forEach(b => b.addEventListener('click', () => m.classList.add('hidden')));
});

/* ========================================================
   BOOT
   ======================================================== */
// start on landing; openApp() switches views
