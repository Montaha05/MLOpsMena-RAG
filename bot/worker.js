/* The Telegram bot, as a Cloudflare Worker: a webhook, not a polling loop.

   It answers with the SAME engine the Python is checked against - `../demo/answer.js`
   over `../demo/data.js`, the port that `check_parity.py` keeps honest - so the
   bot cannot answer differently from the page or from the Python.

   Two secrets, both from Worker secrets, never from this file:
     TELEGRAM_BOT_TOKEN         from BotFather
     TELEGRAM_WEBHOOK_SECRET    the secret_token you pass to setWebhook

   Routes:
     POST /telegram   the webhook (Telegram only: the secret header is checked)
     GET  /           a health line
*/
import './shim.js';
import '../demo/data.js';
import * as answerModule from '../demo/answer.js';
import { answerGenerative } from './generative.js';

/* The page script exports itself the CommonJS way (`module.exports`) because it
   was written for a <script> tag; a bundler hands that back as the default. */
const Rag = answerModule.default || globalThis.RagAnswer || answerModule;

const API = 'https://api.telegram.org/bot';
const MAX_TEXT = 3800;          // Telegram's cap is 4096; leave room

let engine = null;
function getEngine() {
  if (!engine) engine = new Rag.Extractive(globalThis.RAG_DATA);
  return engine;
}

/* Chunks by id, for the generative branch's passages. Built once. */
let chunkIndex = null;
function getChunks() {
  if (!chunkIndex) {
    chunkIndex = {};
    for (const chunk of globalThis.RAG_DATA.chunks || []) chunkIndex[chunk.id] = chunk;
  }
  return chunkIndex;
}

/* Which branch answers is a Worker setting, not a code change:
     ANSWER_BRANCH=generative   the model answers, the extractive path is the floor
     anything else (the default) the extractive path answers, exactly as before
   LLM_API_KEY holds the provider key; it is never read from the repository. */
export function branch(env) {
  return env && env.ANSWER_BRANCH === 'generative' && env.LLM_API_KEY
    ? 'generative' : 'extractive';
}

/* Telegram shows whatever it is given; no parse_mode is set, so nothing is
   interpreted. Markdown emphasis characters would still read as noise, so they
   are removed rather than escaped. */
export function plain(text) {
  return String(text || '')
    .replace(/[*_`~]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '· ')
    .trim();
}

export function renderAnswer(out) {
  let text;
  if (out.status === 'answered') {
    const where = [out.section || 'front matter'];
    if (out.pages && out.pages.length) where.push('page ' + out.pages.join(', '));
    if (out.chunk) where.push('chunk ' + out.chunk);
    text = '«' + plain(out.quote) + '»\n\n— ' + where.join(' · ');
    if (out.evidence_damaged && out.damage_note) {
      text += '\n\nNote: ' + plain(out.damage_note);
    }
  } else {
    text = plain(out.message);
    if (out.why) text += '\n\n(why: ' + plain(out.why) + ')';
  }
  return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT - 1) + '…' : text;
}

export function answerText(question) {
  return renderAnswer(getEngine().answer(question, 0.5, 1));
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function send(token, chatId, text) {
  const response = await fetch(`${API}${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
  });
  if (!response.ok) {
    // Telegram's own description is the diagnosis ("chat not found", "message is
    // too long"). It carries no secret, and the URL is never logged.
    let why = '';
    try {
      const body = await response.json();
      why = body && body.description ? ': ' + String(body.description).slice(0, 120) : '';
    } catch (error) { /* body was not JSON; the status is enough */ }
    console.log(`sendMessage failed: HTTP ${response.status}${why}`);
  }
}

/* A generative answer says what it found in its own words, then shows the words it
   relied on and where they are, and which branch answered. */
/* Telegram is given HTML, so every piece of text that comes from the corpus or the
   model is escaped. The layout is: the answer, one source line, then the verbatim
   quote folded into an expandable blockquote. The branch is named only when the
   extractive path answered, and then in one sentence. */
export function esc(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const LIMIT = 3800;                       // Telegram's cap is 4096; keep headroom

/* A figure the corpus dates should carry its date where it can be seen, not only
   inside the folded quote. This finds a date or a checked marker already written in
   the quoted line and repeats it verbatim in the source line. If the quote has none,
   nothing is added - no date is ever invented. */
const DATE_MARK = /(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})|(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+\d{4})|(checked\s+\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i;

export function datedMarker(quote) {
  // Only a date written on the same line as a figure counts: a date elsewhere in the
  // chunk may belong to something else, and repeating it would date the wrong fact.
  for (const line of String(quote || '').split('\n')) {
    const found = line.match(DATE_MARK);
    if (!found) continue;
    if (/\d/.test(line.replace(found[0], ''))) return found[0].trim();
  }
  return '';
}
                       // Telegram's cap is 4096; keep headroom

/* The corpus names a section bilingually - "2. Statistics - community size (الأرقام)"
   - so the source line takes the half that matches the answer's language, without the
   numbering. Nothing is invented: with no Arabic half, the English one stands. */
export function sectionLabel(section, arabic) {
  let name = String(section || '').replace(/^\s*\d+[.)]\s*/, '').trim();
  const arabicPart = name.match(/\(([^)]*[\u0600-\u06FF][^)]*)\)/);
  if (arabic) {
    if (arabicPart) return arabicPart[1].trim();
    const after = name.split('/');
    if (after.length > 1 && /[\u0600-\u06FF]/.test(after[1])) return after[1].trim();
    return name;
  }
  name = name.replace(/\([^)]*\)/g, '').trim();
  return name.split(' \u2014 ')[0].split(' / ')[0].trim() || name;
}

/* An appendix chunk is labelled by its own heading letter, not by the section
   heading the file gave the page: "Appendix A" reads as "الملحق أ" in Arabic. Only
   a chunk whose section is an appendix is relabelled, so a passing mention of an
   appendix elsewhere changes nothing. */
const ARABIC_LETTER = { A: 'أ', B: 'ب', C: 'ج', D: 'د', E: 'ه' };

export function appendixLabel(section, text, arabic, quote) {
  if (!/appendix/i.test(String(section || ''))) return '';
  const body = String(text || '');
  const firstLine = String(quote || '').split('\n')[0];
  const at = firstLine ? body.indexOf(firstLine) : -1;
  let before = '';
  let any = '';
  let offset = 0;
  body.split('\n').forEach(function (line) {
    // A bracketed line is the page header the cleaner added, not a heading: its
    // "Appendix C" names the section, not the appendix the quoted text sits under.
    const found = /^\s*\[/.test(line) ? null : line.match(/Appendix\s+([A-Z])\b/);
    if (found) {
      if (at >= 0 && offset <= at) before = found[1];
      if (!any) any = found[1];
    }
    offset += line.length + 1;
  });
  const letter = before || any;
  if (!letter) return '';
  return arabic ? 'الملحق ' + (ARABIC_LETTER[letter] || letter) : 'Appendix ' + letter;
}

export function renderBranch(done) {
  const out = done.out || {};
  const arabic = /[\u0600-\u06FF]/.test(String(out.question || ''));
  const label = arabic ? 'المصدر' : 'Source';
  const pageWord = arabic ? 'صفحة' : 'page';
  const sources = (out.sources && out.sources.length) ? out.sources
    : [{ section: out.section, pages: out.pages, quote: out.quote }];
  // One line for every passage the answer used, in the order it used them.
  const whereParts = sources.map(function (item) {
    const where = appendixLabel(item.section, item.text, arabic, item.quote) ||
      (item.section ? sectionLabel(item.section, arabic) : (arabic ? 'المقدمة' : 'front matter'));
    const pages = (item.pages || []).join(', ');
    return where + (pages ? ' · ' + pageWord + ' ' + pages : '');
  });
  // The source line is metadata, not part of the answer: italic sets it apart without
  // shouting, and it keeps the three-part shape (answer, source, quote) intact.
  const source = '<i>' + esc(label + ': ' + whereParts.join(' · ')) + '</i>';

  if (out.status !== 'answered') {
    let text = esc(plain(out.message));
    if (done.branch !== 'generative') text += '\n\n' + esc(done.note || '');
    return text.trim();
  }

  const quote = esc(plain(out.quote));
  const answer = esc(plain(out.answer || ''));

  if (done.branch === 'generative') {
    // Every cited passage is quoted, stacked in the one folded block with a blank
    // line between. The source line is never dropped; the quotes are, if they
    // would push the message past the limit.
    const quotes = sources.map(function (item) { return esc(plain(item.quote)); })
      .filter(function (q) { return q; });
    const folded = '<blockquote expandable>' + quotes.join('\n\n') + '</blockquote>';
    let text = (answer ? answer + '\n\n' : '') + source + '\n\n' + folded;
    if (text.length > LIMIT) text = (answer ? answer + '\n\n' : '') + source;
    if (text.length > LIMIT) text = text.slice(0, LIMIT - 1) + '\u2026';
    return text;
  }

  // The extractive path stands in: the quote is the answer, and one sentence says why.
  const marker = datedMarker(out.quote);
  const sourceDated = marker ? source.replace('</i>', ' \u00b7 ' + esc(marker) + '</i>') : source;
  let text = quote + '\n\n' + sourceDated + (done.note ? '\n\n' + esc(done.note) : '');
  if (text.length > LIMIT) text = text.slice(0, LIMIT - 1) + '\u2026';
  return text;
}


/* The page at GET /. One self-contained HTML document: no build step, no framework, no
   external font or script, so it loads in one request. It talks to /api/chat exactly the
   way any other client does, and it changes nothing about the bot. */
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MLOps MENA Assistant</title>
<style>
  :root { --ink: #111; --muted: #555; --line: #ddd; --accent: #0b5f4a; --bg: #fff; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink);
         font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  .wrap { max-width: 720px; margin: 0 auto; padding: 32px 20px 48px; }
  h1 { font-size: 24px; margin: 0 0 6px; letter-spacing: -0.01em; }
  p.lead { color: var(--muted); margin: 0 0 24px; }
  form { display: flex; gap: 8px; }
  input[type=text] { flex: 1 1 auto; min-width: 0; padding: 14px 14px; font-size: 16px;
                     border: 1px solid var(--line); border-radius: 8px; background: #fff; color: var(--ink); }
  input[type=text]:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
  button { flex: 0 0 auto; padding: 14px 20px; font-size: 16px; border: 0; border-radius: 8px;
           background: var(--accent); color: #fff; cursor: pointer; }
  button:disabled { opacity: .5; cursor: default; }
  #answer { margin-top: 28px; }
  .card { border-top: 1px solid var(--line); padding: 20px 0; }
  .q { color: var(--muted); font-size: 15px; margin-bottom: 10px; }
  .a { white-space: pre-wrap; unicode-bidi: plaintext; }
  .q { unicode-bidi: plaintext; }
  .src { margin-top: 12px; color: var(--muted); font-size: 14px; direction: ltr; text-align: left; unicode-bidi: isolate; }
  .path { margin-top: 6px; color: var(--muted); font-size: 13px; }
  .note { margin-top: 10px; color: var(--muted); font-size: 14px; }
  .src.rtl { direction: ltr; text-align: left; }
  .rtl { direction: rtl; text-align: right;
         font-family: "Segoe UI", Tahoma, "Noto Naskh Arabic", "Geeza Pro", Arial, sans-serif; }
  .err { color: var(--ink); }
  footer { margin-top: 36px; color: var(--muted); font-size: 14px; border-top: 1px solid var(--line); padding-top: 16px; }
  @media (max-width: 520px) {
    .wrap { padding: 20px 14px 36px; }
    h1 { font-size: 21px; }
    form { flex-wrap: wrap; }
    input[type=text] { flex: 1 1 100%; }
    button { flex: 1 1 100%; padding: 15px 20px; }
  }
</style>
</head>
<body>
<div class="wrap">
  <h1>MLOps MENA Assistant</h1>
  <p class="lead">Ask about the community: its courses, roadmaps, sessions, team and numbers.</p>
  <form id="ask">
    <input id="q" type="text" name="q" autocomplete="off" placeholder="Ask a question, in Arabic or English" aria-label="Your question">
    <button id="send" type="submit">Ask</button>
  </form>
  <div id="answer" aria-live="polite"></div>
  <footer>Answers are quoted from the community's document with the section and page. A question the document does not answer is declined rather than guessed.</footer>
</div>
<script>
(function () {
  var form = document.getElementById('ask');
  var input = document.getElementById('q');
  var send = document.getElementById('send');
  var out = document.getElementById('answer');
  var AR = /[\u0600-\u06FF]/;

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function sourceLine(sources) {
    if (!sources || !sources.length) return '';
    var first = sources[0];
    var page = first.page != null ? ' · page ' + first.page : '';
    var more = sources.length > 1 ? ' (+' + (sources.length - 1) + ' more)' : '';
    return esc('— ' + (first.section || '') + page + more);
  }

  function pathLine(branch) {
    return branch === 'extractive'
      ? 'no model: this is a quote from the document'
      : 'with the model, one call per answer';
  }

  function render(question, data) {
    var rtl = AR.test(question) ? ' rtl' : '';
    var html = '<div class="card">' +
      '<div class="q' + rtl + '">' + esc(question) + '</div>' +
      '<div class="a' + rtl + '">' + esc(data.answer || '') + '</div>' +
      (data.sources && data.sources.length ? '<div class="src' + rtl + '">' + sourceLine(data.sources) + '</div>' : '') +
      '<div class="path">' + esc(pathLine(data.branch)) + '</div>' +
      (data.note ? '<div class="note' + rtl + '">' + esc(data.note) + '</div>' : '') +
      '</div>';
    out.innerHTML = html;
  }

  function fail() {
    out.innerHTML = '<div class="card"><div class="a err">Something went wrong on the way to the answer. Try again in a moment.</div></div>';
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var question = input.value.trim();
    if (!question) return;
    send.disabled = true;
    send.textContent = 'Asking';
    fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: question })
    }).then(function (response) {
      if (!response.ok) throw new Error('bad status');
      return response.json();
    }).then(function (data) {
      if (!data || typeof data.answer !== 'string') throw new Error('bad body');
      render(question, data);
    }).catch(fail).then(function () {
      send.disabled = false;
      send.textContent = 'Ask';
    });
  });
})();
</script>
</body>
</html>`;

const START_TEXT = (
  '👋 Welcome to the MLOps MENA bot\n' +
  'A guide that answers from the community\'s knowledge base: 19 pages, Arabic and English.\n' +
  '\n' +
  'Ask me about:\n' +
  '📚 Academy & courses\n' +
  '🗺 Roadmaps\n' +
  '🎙 Sessions & events\n' +
  '📖 Book & Paper Club\n' +
  '👥 Team & community\n' +
  '▶️ YouTube & resources\n' +
  '\n' +
  'Every answer is quoted from the document with its section and page. If it\'s not there, I\'ll say so instead of guessing.\n' +
  '\n' +
  'Try:\n' +
  '• How many roadmaps are there?\n' +
  '• What is the Book Club reading?\n' +
  '• كام عدد الـ roadmaps؟\n' +
  '\n' +
  'Ask in Arabic, English, or Egyptian colloquial.\n' +
  '\n' +
  '/compare ثم سؤالك يقارن المسارين: الاقتباس أولاً ثم إجابة الموديل.\n' +
  '/compare then your question shows both paths: the quote first, the model answer second.\n'
).replace(/&/g, '&amp;');


/* ---------------------------------------------------------------------------
   A JSON face on the same engine, for anyone who wants the answer without
   Telegram. Same retrieval, same gate, same citations as the bot's reply; no
   secret is read, echoed or named in either response.
--------------------------------------------------------------------------- */
function apiSources(out, branchName) {
  const list = (out.sources && out.sources.length)
    ? out.sources
    : [{ section: out.section, pages: out.pages, chunk: out.chunk }];
  return list.map(function (item) {
    const pages = item.pages || [];
    return {
      section: item.section || null,
      page: pages.length ? pages[0] : null,
      pages: pages,
      chunk_id: item.chunk || item.chunk_id || out.chunk || null,
    };
  }).filter(function (item) { return item.section || item.page; });
}

function apiPayload(out, branchName, note) {
  const answered = out.status === 'answered';
  const payload = {
    status: answered ? 'answered' : 'declined',
    answer: answered ? (out.answer || out.quote || '') : (out.message || ''),
    sources: answered ? apiSources(out, branchName) : [],
    branch: branchName,
  };
  // A fallback says so, in the same words the bot uses, so a client cannot mistake
  // an extractive answer for a model one.
  if (note) payload.note = note;
  return payload;
}

async function apiAnswer(question, env, wanted) {
  // An explicit branch in the request wins over the deployment's own setting, so an API
  // user can compare the two paths without a redeploy.
  const chosen = (wanted === 'extractive' || wanted === 'generative') ? wanted : branch(env);
  if (chosen === 'generative') {
    try {
      const done = await answerGenerative(question, getEngine(), getChunks(), env, 20000);
      // done.branch is what actually answered, which is 'extractive' when the model fell over.
      return apiPayload(done.out, done.branch || 'generative',
        done.branch === 'extractive' ? done.note : null);
    } catch (error) {
      console.log('api: generative failed: ' + String(error && error.message).slice(0, 120));
    }
  }
  return apiPayload(getEngine().answer(question, 0.5, 1), 'extractive');
}

/* A best-effort per-IP throttle, held in isolate memory. It does not span edge
   nodes and it resets when the isolate recycles, which is fine: its job is to stop
   a script from spending the free tier in a loop, not to be a rate limiter. A
   throttled request never reaches the model. */
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 1000;
const recentHits = new Map();

function throttled(request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  const hits = (recentHits.get(ip) || []).filter(function (t) { return now - t < RATE_WINDOW_MS; });
  if (hits.length >= RATE_LIMIT) {
    recentHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  recentHits.set(ip, hits);
  if (recentHits.size > 5000) recentHits.clear();
  return false;
}

function json(body, status) {
  return new Response(JSON.stringify(body, null, 2) + '\n', {
    status: status || 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS' && url.pathname === '/api/chat') {
      return new Response(null, { status: 204, headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
      } });
    }
    if (request.method === 'GET' && url.pathname === '/health') {
      return json({
        ok: true,
        service: 'mlops-mena-bot',
        chunks: (globalThis.RAG_DATA.chunks || []).length,
        branch: branch(env),
        provider: branch(env) === 'generative'
          ? (env.GROQ_API_KEY ? 'gemini, groq fallback' : 'gemini')
          : 'none: the extractive path answers',
      });
    }
    if (request.method === 'POST' && url.pathname === '/api/chat') {
      if (throttled(request)) return json({ error: 'too many requests; try again in a minute' }, 429);
      let body;
      try { body = await request.json(); } catch (error) { return json({ error: 'body must be JSON' }, 400); }
      const question = typeof body.question === 'string' ? body.question.trim() : '';
      if (!question) return json({ error: 'question is required' }, 400);
      if (question.length > 500) return json({ error: 'question is too long (max 500 characters)' }, 413);
      return json(await apiAnswer(question, env, body.branch));
    }
    if (request.method === 'GET' && url.pathname === '/') {
      return new Response(PAGE, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
      });
    }
    if (url.pathname !== '/telegram') return new Response('not found', { status: 404 });
    if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });

    const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!env.TELEGRAM_WEBHOOK_SECRET ||
        !timingSafeEqual(secret, env.TELEGRAM_WEBHOOK_SECRET)) {
      return new Response('forbidden', { status: 403 });
    }

    let update;
    try {
      update = await request.json();
    } catch (error) {
      return new Response('bad request', { status: 400 });
    }

    const message = update.message || {};
    const text = (message.text || '').trim();
    const chatId = message.chat && message.chat.id;
    if (!text || chatId === undefined || chatId === null) {
      return new Response('ignored', { status: 200 });
    }


/* /compare <question>: the same question through both paths on the same corpus, side by
   side. The extractive block comes first because it is the floor: no model, no key, a
   quote and a source line. The generative block says what actually answered, including
   when the model fell back, so a reader can see the difference instead of being told
   about it. Each block is trimmed to fit Telegram's 3800-character cut; a block that
   would not fit says so rather than ending mid-sentence. */
const COMPARE_BUDGET = 1700;

function trimBlock(text, budget) {
  const body = String(text || '').trim();
  if (body.length <= budget) return body;
  const cut = body.slice(0, budget);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
  return (stop > 200 ? cut.slice(0, stop + 1) : cut) +
    '\n[... trimmed here so the reply fits in one message]';
}

async function compareReply(question, env) {
  let extractive;
  try {
    extractive = renderAnswer(getEngine().answer(question, 0.5, 1));
  } catch (error) {
    extractive = 'the extractive path failed on this question';
  }
  let generative;
  if (!(env && env.LLM_API_KEY)) {
    generative = 'no model key is configured on this deployment, so this block is empty';
  } else {
    try {
      const done = await answerGenerative(question, getEngine(), getChunks(), env, 20000);
      generative = renderBranch(done);
      if (done.branch === 'extractive') {
        generative = 'the model did not answer this one (' + (done.reason || 'no reason given') +
          '), so the extractive path answered instead:\n\n' + generative;
      }
    } catch (error) {
      generative = 'the model path failed on this question: ' +
        String(error && error.message ? error.message : error).slice(0, 120);
    }
  }
  return 'same question, both paths, same corpus\n\n' +
    '1) extractive, no model, quote only\n' + trimBlock(extractive, COMPARE_BUDGET) + '\n\n' +
    '2) generative, with the model\n' + trimBlock(generative, COMPARE_BUDGET);
}
    console.log(`update ${update.update_id} chat ${chatId} chars ${text.length}`);

    let reply;
    if (text.startsWith('/compare')) {
      const asked = text.replace(/^\/compare(@\S+)?/, '').trim();
      if (!asked) {
        reply = 'Send /compare and then your question: /compare How many roadmaps are there?';
      } else {
        try {
          reply = await compareReply(asked, env);
        } catch (error) {
          // A broken comparison must never break the bot: answer the question normally.
          console.log('compare failed: ' + String(error && error.message).slice(0, 120));
          reply = answerText(asked);
        }
      }
    } else if (text.startsWith('/start') || text.startsWith('/help')) {
      // The welcome text the user asked for, verbatim. Only '&' needs escaping in HTML mode,
      // so the line breaks and emoji reach Telegram exactly as written.
      reply = START_TEXT;
    } else if (text.startsWith('/about')) {
      reply = 'بوت مبني على قاعدة معرفة MLOps MENA (19 صفحة، عربي وإنجليزي): بحث BM25 ومحرك ' +
              'اقتباس بدون أي موديل لغوي، فكل إجابة نص من الملف نفسه.\n\n' +
              'Built on the MLOps MENA knowledge base: BM25 search plus a quote-only answer ' +
              'layer with no language model, so every answer is text from the document itself.';
    } else if (branch(env) === 'generative') {
      try {
        const done = await answerGenerative(text, getEngine(), getChunks(), env, 20000);
        reply = renderBranch(done);
        console.log('generative: branch ' + done.branch +
                    (done.reason ? ' fallback(' + done.reason + ')' : '') +
                    ' chars ' + reply.length);
      } catch (error) {
        reply = answerText(text) + '\n\n- answered by the extractive branch';
        console.log('generative failed: ' + String(error && error.message).slice(0, 120));
      }
    } else {
      try {
        reply = answerText(text);
      } catch (error) {
        reply = 'Something went wrong on my side. Try again, or ask the community: ' +
                'hello@mlopsmena.com';
        console.log('answer failed: ' + String(error && error.message).slice(0, 120));
      }
    }

    console.log('reply: ' + reply.slice(0, 1500));
    try {
      await send(env.TELEGRAM_BOT_TOKEN, chatId, reply);
    } catch (error) {
      console.log('send failed: ' + String(error && error.message).slice(0, 120));
    }
    // always 200: a non-2xx makes Telegram retry the same update
    return new Response('ok', { status: 200 });
  },
};
