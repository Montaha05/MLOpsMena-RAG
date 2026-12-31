/* The Telegram bot, as a Cloudflare Worker: a webhook, not a polling loop.

   This is the no-LLM build. There is no model, no key and no network call beyond
   Telegram itself: the reply is text copied from the corpus.

   It answers with the SAME engine the Python is checked against - `../demo/answer.js`
   over `../demo/data.js`, the port that `check_parity.py` keeps honest - so the
   bot cannot answer differently from the Python.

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

/* Telegram is sent parse_mode HTML, so the few tags we emit are interpreted. Any
   markdown emphasis characters the corpus carries would still read as noise, so
   they are removed rather than escaped. */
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

/* Telegram is given HTML, so every piece of text that comes from the corpus is
   escaped. The layout is: the quoted passage, one source line under it, then one
   sentence when the reply needs explaining. */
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
    text += '\n\n' + esc(done.note || '');
    return text.trim();
  }

  const quote = esc(plain(out.quote));

  // The quote is the answer, and one sentence says why.
  const marker = datedMarker(out.quote);
  const sourceDated = marker ? source.replace('</i>', ' \u00b7 ' + esc(marker) + '</i>') : source;
  let text = quote + '\n\n' + sourceDated + (done.note ? '\n\n' + esc(done.note) : '');
  if (text.length > LIMIT) text = text.slice(0, LIMIT - 1) + '\u2026';
  return text;
}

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
  'Ask in Arabic, English, or Egyptian colloquial.\n'
).replace(/&/g, '&amp;');


/* ---------------------------------------------------------------------------
   A JSON face on the same engine, for anyone who wants the answer without
   Telegram. Same retrieval, same gate, same citations as the bot's reply; no
   secret is read, echoed or named in either response.
--------------------------------------------------------------------------- */
function apiSources(out) {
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

function apiPayload(out) {
  const answered = out.status === 'answered';
  return {
    status: answered ? 'answered' : 'declined',
    answer: answered ? (out.quote || '') : (out.message || ''),
    sources: answered ? apiSources(out) : [],
    branch: 'extractive',
  };
}

function apiAnswer(question) {
  return apiPayload(getEngine().answer(question, 0.5, 1));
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
        branch: 'extractive',
        provider: 'none: this build has no model',
      });
    }
    if (request.method === 'POST' && url.pathname === '/api/chat') {
      let body;
      try { body = await request.json(); } catch (error) { return json({ error: 'body must be JSON' }, 400); }
      const question = typeof body.question === 'string' ? body.question.trim() : '';
      if (!question) return json({ error: 'question is required' }, 400);
      if (question.length > 500) return json({ error: 'question is too long (max 500 characters)' }, 413);
      return json(apiAnswer(question));
    }
    if (request.method === 'GET' && url.pathname === '/') {
      return new Response('MLOps MENA bot: webhook at POST /telegram, JSON at POST /api/chat, health at GET /health\n', { status: 200 });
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

    console.log(`update ${update.update_id} chat ${chatId} chars ${text.length}`);

    let reply;
    if (text.startsWith('/start') || text.startsWith('/help')) {
      // The welcome text the user asked for, verbatim. Only '&' needs escaping in HTML mode,
      // so the line breaks and emoji reach Telegram exactly as written.
      reply = START_TEXT;
    } else if (text.startsWith('/about')) {
      reply = 'بوت مبني على قاعدة معرفة MLOps MENA (19 صفحة، عربي وإنجليزي): بحث BM25 ومحرك ' +
              'اقتباس بدون أي موديل لغوي، فكل إجابة نص من الملف نفسه.\n\n' +
              'Built on the MLOps MENA knowledge base: BM25 search plus a quote-only answer ' +
              'layer with no language model, so every answer is text from the document itself.';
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
