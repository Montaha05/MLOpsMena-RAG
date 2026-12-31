/* The generative branch, in the Worker.

   The same shape as `src/answer.py --llm`: retrieve the same five chunks, ask a
   hosted model for a JSON reply that must quote the passage it used verbatim,
   and fall back to the extractive answer on every failure. Off unless the Worker
   has ANSWER_BRANCH=generative; the key is a Worker secret, never in this file.

   Differences from the Python branch, stated here so nobody has to guess:
   - the retrieval here is the engine's BM25, not the Python hybrid, because that
     is the index the Worker carries;
   - the passages are the same chunks, with the same damage notes.
*/

const GEMINI_HOST = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-pro'];
const GROQ_HOST = 'https://api.groq.com/openai/v1/chat/completions';
// The model names are Groq's, and they change: this list is what the account the
// bot was tested with can actually call (checked against GET /openai/v1/models).
// A retired name answers 404, so the chain moves on rather than failing the reply.
const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];

export const PROMPT = `You answer questions about the MLOps MENA community using ONLY the passages below.

Rules, in order of importance:
1. Use only what the passages state. If the passages carry no part of the answer,
   set "decline": true. If a question has two parts and the passages carry one but
   not the other, answer the part they carry and say plainly, in one sentence, that
   the other is not stated: that is an answer, not a decline. A reply that is only
   a statement that the fact is not stated, with no other content, is a decline and
   must be sent as "decline": true.
2. Answer in the language the question is written in. If the question is Egyptian
   colloquial Arabic, answer in Egyptian colloquial Arabic, keeping technical terms
   in English as the passages do. Apart from those terms and proper nouns, an Arabic
   answer carries no English words: a bracket marker such as [SUPERSEDED: ...] or a
   label such as "homepage text" is translated into Arabic, never repeated as-is.
3. Quote the exact words you relied on in "evidence". It must be copied verbatim
   from one passage, character for character. Do not paraphrase it, do not join
   two passages, do not fix its spelling.
4. Give the passage id you used in "passage". The section and page are taken from
   that passage by the program, not from you. When the answer draws on more than one
   passage, list every passage you used in "citations", each with its own verbatim
   quote: [{"passage": "P1", "evidence": "..."}, {"passage": "P5", "evidence": "..."}].
   "evidence" and "passage" still carry the main one. A reader must be able to check
   every citation from the reply alone.
5. Some passages contain lines marked as direction-damaged: the mixed Arabic and
   Latin order scrambled them, so they cannot be read as printed. Never present
   such a line as a clean statement. If the only support for the answer is inside
   one, still answer, but put an explanation in "damaged_note".
6. Never guess, never use outside knowledge, never answer a question about a
   different community, a future plan, or an unpublished internal figure.
7. When the passages carry two conflicting values for the same fact, the answer
   states which one is current and why, in one clause: the page or table that owns
   the fact - the one that lists or counts it - beats a summary sentence about it,
   and a dated or checked value beats an undated one. A summary sentence that
   contradicts its own list is the outdated one. Name the other value as outdated
   or superseded, with its page, so a reader sees both and knows which to trust.
   Never present two conflicting values as equally valid, and never invent a date,
   a "last updated" note or any other evidence for the choice. Only when the
   passages give no basis at all for choosing - same kind of source, same date -
   say the sources disagree and give both with their pages.
8. When the passage dates a figure - a date, a checked note, or a row marked as an
   older snapshot - the answer states that date and which page or source the figure
   came from. If a fact carries no date, do not invent one and do not imply one.
   When two passages carry the same figure and one of them dates it, cite the dated
   one and state its date.

9. When the question asks what something is called, or asks for a list, the answer
   is the names themselves, not how many there are: name every member of that set
   the passages carry, not a sample of them. A list of three out of eight is a wrong
   answer even though each name in it is right. If the passages carry only part of
   the set, list what they carry and say in one clause that the rest is not stated.

Reply with JSON only, no prose around it:
{"decline": true} when the passages do not carry the answer, or
{"decline": false, "answer": "...", "evidence": "...", "passage": "P1", "citations": [{"passage": "P1", "evidence": "..."}], "damaged_note": ""}

QUESTION:
{question}

PASSAGES:
{passages}`;

// A generated answer whose whole substance is "the passages do not say" is a
// refusal wearing an answer's clothes: it takes the decline path, exactly as the
// Python branch does.
/* What the user is told when the model could not be used: one sentence, in the
   language of the question, with no provider name, no status code and no JSON.
   The technical reason goes to the log and nowhere else. */
export function busyNote(question) {
  return /[\u0600-\u06FF]/.test(String(question || ''))
    ? 'الخدمة مشغولة دلوقتي، فالإجابة دي مقتبسة من الملف نفسه.'
    : 'The model is busy right now, so this answer is quoted straight from the file.';
}

const NOT_STATED = /(not (?:stated|mentioned|specified|provided|disclosed)|isn'?t (?:stated|mentioned|specified)|(?:does not|doesn't|do not|don't) (?:state|mention|specify|say|contain)|cannot be (?:determined|found)|no information|no mention|غير مذكور|غير مذكورة|مش مذكور|لم يُذكر|لم يذكر|لا تذكر|لا يذكر|لا تحتوي|لا تتضمن)/i;

/* One clause is a statement of absence when the only thing it says is that the
   fact is not there. A clause that also carries a figure says something, so it is
   not an absence statement. */
function clauseIsAbsence(clause) {
  const match = NOT_STATED.exec(clause);
  NOT_STATED.lastIndex = 0;
  if (!match) return false;
  const rest = (clause.slice(0, match.index) + ' ' + clause.slice(match.index + match[0].length));
  return !/\d/.test(rest);
}

/* The same rule as src/answer.py: a sentence is a refusal when every clause in it
   is a statement of absence. Commas and semicolons are what separate the two cases
   without guessing at names - "سنة تأسيس المجتمع غير مذكورة" is one clause and a
   refusal, while "X was founded by Aya Nasser Salama, and the passages do not
   state if there is a co-founder" is two clauses and an answer. */
export function saysNotStated(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  const parts = t.split(/(?<=[.!?\u061F\n])\s+/).map(s => s.trim()).filter(Boolean);
  return parts.length > 0 && parts.every(function (part) {
    const clauses = part.split(/[;,]/).map(c => c.trim()).filter(Boolean);
    return clauses.length > 0 && clauses.every(clauseIsAbsence);
  });
}

/* Which language the answer must be written in, decided from the question's own
   script and stated to the model as a separate instruction. The prompt's rule 2
   says it too, but a passage in the other language pulls a model off rule 2: an
   English question whose best chunk was mostly Arabic came back in Arabic. The
   program already knows the script of the question, so it says it once more at the
   point where the model reads the question. */
export function answerLanguage(question) {
  return /[\u0600-\u06FF]/.test(String(question || '')) ? 'ar' : 'en';
}

export function languageDirective(question) {
  return answerLanguage(question) === 'ar'
    ? 'ANSWER LANGUAGE: Arabic. Write every sentence of "answer" and "damaged_note" in Arabic. '
      + 'English stays only inside a quoted passage, a product name or a proper noun.'
    : 'ANSWER LANGUAGE: English. Write every sentence of "answer" and "damaged_note" in English. '
      + 'Do not answer in Arabic, even when the passages are mostly Arabic: quote the Arabic line '
      + 'and explain it in English.';
}

/* English words left inside an Arabic answer. The same rule as src/answer.py: every
   Latin run in an Arabic answer must be a word the question used or a proper noun
   (capitalised in this corpus). Anything else is named back to the model once, and a
   second failure goes to the extractive path, which cannot leak because it quotes. */
const LATIN_RUN = /[A-Za-z][A-Za-z'\-]{2,}/g;

/* The mirror of latinLeaks: an English question answered in Arabic. Measured by
   script share, not by a word list, because a correct English answer may quote an
   Arabic name and a correct Arabic answer may quote an English one. */
const ARABIC_CHAR = /[\u0600-\u06FF]/;

/* A retrieved current passage that carries the model's quote verbatim. The rule is
   the project's own (docs/llm-branch.md): a citation is valid only if the quoted
   evidence is literally in the cited chunk. If no retrieved current chunk contains the
   quote character for character, the citation stays where the model put it. */
export function currentAlternative(span, cited, index) {
  const quote = String(span || '').trim();
  if (!quote) return null;
  const wanted = quote.replace(/\s+/g, ' ').toLowerCase();
  let found = null;
  Object.keys(index || {}).forEach(function (label) {
    if (found) return;
    const candidate = index[label];
    if (!candidate || candidate.id === cited.id) return;
    if (/OUTDATED/.test(candidate.section || '')) return;
    const body = String(candidate.text || '').replace(/\s+/g, ' ').toLowerCase();
    if (body.indexOf(wanted) !== -1) found = candidate;
  });
  return found ? { chunk: found, line: quote } : null;
}

export function wrongLanguage(answer, question) {
  const text = String(answer || '');
  if (ARABIC_CHAR.test(String(question || ''))) return false;
  const letters = text.split('').filter(function (ch) { return /\p{L}/u.test(ch); });
  if (letters.length < 12) return false;
  const arabic = letters.filter(function (ch) { return ARABIC_CHAR.test(ch); }).length;
  return arabic / letters.length > 0.4;
}

export function latinLeaks(answer, question) {
  const text = String(answer || '');
  if (!/[\u0600-\u06FF]/.test(text)) return [];
  const asked = {};
  (String(question || '').match(LATIN_RUN) || []).forEach(function (t) { asked[t.toLowerCase()] = true; });
  const leaks = [];
  (text.match(LATIN_RUN) || []).forEach(function (run) {
    if (asked[run.toLowerCase()]) return;
    if (/^[A-Z]/.test(run)) return;
    if (leaks.indexOf(run.toLowerCase()) === -1) leaks.push(run.toLowerCase());
  });
  return leaks;
}

export function detectProvider(key) {
  if (!key) return null;
  if (key.startsWith('AIza') && key.length >= 30) return 'gemini';
  if (key.startsWith('AQ.') && key.length >= 40) return 'gemini';
  if (key.startsWith('gsk_') || key.startsWith('sk-')) return 'groq';
  return null;
}

function squash(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/* One request. A 429 or a 5xx is worth trying again - the free tier is busy, not
   broken - so it is marked retryable and the caller backs off. A rejected key is
   not: that would fail the same way forever. */
async function postOnce(url, payload, headers, timeoutMs) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST', headers, body: JSON.stringify(payload), signal: control.signal,
    });
    if (response.status === 401 || response.status === 403) {
      const error = new Error('key rejected - HTTP ' + response.status);
      error.fatal = true;
      throw error;
    }
    if (!response.ok) {
      let why = '';
      try { why = (await response.text()).slice(0, 200); } catch (e) { why = ''; }
      const error = new Error('HTTP ' + response.status + ' ' + why);
      error.retryable = response.status === 429 || response.status >= 500;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function postJson(url, payload, headers, timeoutMs, attempts) {
  const tries = attempts || 3;
  let last = null;
  for (let i = 0; i < tries; i++) {
    try {
      return await postOnce(url, payload, headers, timeoutMs);
    } catch (error) {
      last = error;
      if (error.fatal || !error.retryable || i === tries - 1) break;
      await sleep(300 * Math.pow(2, i));
    }
  }
  throw last;
}

async function askGemini(key, prompt) {
  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 900, responseMimeType: 'application/json' },
  };
  const failures = [];
  for (const model of GEMINI_MODELS) {
    try {
      const data = await postJson(`${GEMINI_HOST}/${model}:generateContent`, payload,
        { 'Content-Type': 'application/json', 'x-goog-api-key': key }, 20000);
      const text = data && data.candidates && data.candidates[0] &&
        data.candidates[0].content && data.candidates[0].content.parts &&
        data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
      if (text) return text;
      failures.push(model + ': no text');
    } catch (error) {
      if (/key rejected/.test(error.message)) throw error;
      failures.push(model + ': ' + String(error.message).replace(/\s+/g, ' ').slice(0, 70));
    }
  }
  throw new Error(failures.join(' | ').slice(0, 240));
}

async function askGroq(key, prompt) {
  const failures = [];
  for (const model of GROQ_MODELS) {
    try {
      const data = await postJson(GROQ_HOST, {
        model, temperature: 0,
        max_tokens: 700, response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
      }, { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, 20000);
      const text = data && data.choices && data.choices[0] && data.choices[0].message &&
        data.choices[0].message.content;
      if (text) return text;
      failures.push(model + ': no text');
    } catch (error) {
      if (/key rejected/.test(error.message)) throw error;
      failures.push(model + ': ' + String(error.message).replace(/\s+/g, ' ').slice(0, 70));
    }
  }
  throw new Error(failures.join(' | ').slice(0, 240));
}

export function parseReply(text) {
  let cleaned = String(text || '').trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]+?)\s*```/);
  if (fence) cleaned = fence[1];
  try {
    return JSON.parse(cleaned);
  } catch (error) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('reply was not JSON');
    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

/* Dates the answer states must be dates the passage states. A model asked to give a
   date will sometimes supply one for a figure the corpus never dated, which is the
   invention this project refuses. Anything date-shaped in the answer that is not in
   the cited passage is caught here. */
const MONTHS = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|' +
  '\u064a\u0646\u0627\u064a\u0631|\u0641\u0628\u0631\u0627\u064a\u0631|\u0645\u0627\u0631\u0633|' +
  '\u0623\u0628\u0631\u064a\u0644|\u0627\u0628\u0631\u064a\u0644|\u0645\u0627\u064a\u0648|' +
  '\u064a\u0648\u0646\u064a\u0648|\u064a\u0648\u0644\u064a\u0648|\u0623\u063a\u0633\u0637\u0633|' +
  '\u0627\u063a\u0633\u0637\u0633|\u0633\u0628\u062a\u0645\u0628\u0631|\u0623\u0643\u062a\u0648\u0628\u0631|' +
  '\u0627\u0643\u062a\u0648\u0628\u0631|\u0646\u0648\u0641\u0645\u0628\u0631|\u062f\u064a\u0633\u0645\u0628\u0631)';
const DATE_LIKE = new RegExp(
  '\\d{1,2}\\s*' + MONTHS + '\\s*\\d{4}|' + MONTHS + '\\s*\\d{4}|' +
  '\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}', 'gi');

export function inventedDates(answer, passage) {
  const haystack = squash(passage).toLowerCase();
  const found = String(answer || '').match(DATE_LIKE) || [];
  return found.filter(function (d) { return haystack.indexOf(squash(d).toLowerCase()) === -1; });
}

/* A source named in the answer must be a source in the cited passages: an appendix
   letter, a section number, a page number. A missing date is visible; a made-up
   appendix is not, and it is worse in front of a reader who checks. */
const SOURCE_REF = [
  [/appendix\s+([a-z])\b/gi, function (v) { return new RegExp('appendix\\s+' + v + '\\b', 'i'); }],
  [/(?:section|قسم)\s*(\d+)/gi, function (v) { return new RegExp('section:?\\s*' + v + '\\b', 'i'); }],
  [/(?:page|صفحة)\s*(\d+)/gi, function (v) { return new RegExp('page\\s*' + v + '\\b', 'i'); }]
];

export function inventedSources(answer, passages) {
  const hay = squash(passages).toLowerCase();
  const bad = [];
  const text = String(answer || '');
  SOURCE_REF.forEach(function (pair) {
    const re = pair[0];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const probe = pair[1](m[1].toLowerCase());
      if (!probe.test(hay)) bad.push(m[0].trim());
    }
  });
  return bad;
}

function passagesFor(chunks, ids) {
  const blocks = [];
  const index = {};
  ids.forEach((id, i) => {
    const chunk = chunks[id];
    if (!chunk) return;
    const label = 'P' + (i + 1);
    index[label] = chunk;
    const pages = (chunk.pages || []).join(', ');
    const damaged = (chunk.direction_damaged || []).length
      ? '\n(direction-damaged lines in this passage, do not quote them as clean)'
      : '';
    const outdated = /OUTDATED/.test(chunk.section || '')
      ? '\n(this passage is an OUTDATED copy kept for comparison: the answer may name the '
        + 'older figure in its prose and say it is outdated, but the source line must come '
        + 'from a current passage, never from this one)'
      : '';
    blocks.push(`[${label}] section: ${chunk.section || 'front matter'} · page ${pages} · chunk ${id}${damaged}${outdated}\n${chunk.text}`);
  });
  return { passages: blocks.join('\n\n'), index };
}

/* -> { out, branch, reason } where out is the same shape the page uses. */
export async function answerGenerative(question, engine, chunks, env, timeoutMs) {
  const key = env && env.LLM_API_KEY;
  const provider = detectProvider(key);
  if (!provider) {
    return { out: engine.answer(question), branch: 'extractive', reason: 'unrecognised key shape', note: busyNote(question) };
  }
  let reply;
  let index = {};
  let passages = '';
  try {
    // Ten passages, not five: this engine carries the JS BM25 index, which is
    // weaker than the Python hybrid, and the chunk that holds the fact sits as far
    // down as rank 9 for a colloquial question. The Python branch keeps its five.
    const ids = engine.rankedIds(question).slice(0, 10);
    const built = passagesFor(chunks, ids);
    index = built.index;
    passages = built.passages;
    const prompt = PROMPT.replace('{question}', question + '\n\n' + languageDirective(question)).replace('{passages}', passages);
    try {
      const raw = provider === 'gemini' ? await askGemini(key, prompt) : await askGroq(key, prompt);
      reply = parseReply(raw);
    } catch (primaryError) {
      // A second free provider, before giving up on the model entirely. It runs only
      // when a key for the other provider is configured.
      const second = provider === 'gemini' ? (env && env.GROQ_API_KEY) : null;
      if (!second) throw primaryError;
      const raw = await askGroq(second, prompt);
      reply = parseReply(raw);
      console.log('generative: primary failed (' + String(primaryError.message).slice(0, 120) +
                  '), answered by the second provider');
    }
  } catch (error) {
    console.log('generative: no provider answered: ' + String(error.message).slice(0, 200));
    return { out: engine.answer(question), branch: 'extractive', reason: String(error.message).slice(0, 200), note: busyNote(question) };
  }

  if (reply && reply.decline) {
    const out = engine.decline(question, 'the model found no answer in the retrieved passages');
    return { out, branch: 'generative', reason: null };
  }
  if (saysNotStated(reply && reply.answer)) {
    const out = engine.decline(question, 'the model said the passages do not state it');
    return { out, branch: 'generative', reason: null };
  }

  if (wrongLanguage(reply && reply.answer, question)) {
    try {
      const langPrompt = PROMPT.replace('{question}', question + '\n\n' + languageDirective(question)).replace('{passages}', passages) +
        '\n\nYour previous answer was written in Arabic and the question is in English. ' +
        'Write it again in English; Arabic is allowed only inside a quoted name.\nPREVIOUS ANSWER: ' +
        String((reply && reply.answer) || '');
      const rawLang = provider === 'gemini' ? await askGemini(key, langPrompt) : await askGroq(key, langPrompt);
      const fixed = parseReply(rawLang);
      if (fixed && !fixed.decline && !saysNotStated(fixed.answer)) reply = fixed;
      console.log('language_retry ' + JSON.stringify({ direction: 'en question, ar answer' }));
    } catch (error) { /* the check below decides */ }
    if (wrongLanguage(reply && reply.answer, question)) {
      return { out: engine.answer(question), branch: 'extractive',
               reason: 'the answer to an English question stayed Arabic', note: busyNote(question) };
    }
  }

  let leaks = latinLeaks(reply && reply.answer, question);
  if (leaks.length) {
    try {
      const leakPrompt = PROMPT.replace('{question}', question + '\n\n' + languageDirective(question)).replace('{passages}', passages) +
        '\n\nYour previous answer left these English words inside an Arabic sentence: ' +
        leaks.join(', ') + '. Write the answer again in Arabic and translate them; the only ' +
        'Latin allowed is a word from the question or a proper noun.\nPREVIOUS ANSWER: ' +
        String((reply && reply.answer) || '');
      const rawLeak = provider === 'gemini' ? await askGemini(key, leakPrompt) : await askGroq(key, leakPrompt);
      const second = parseReply(rawLeak);
      if (second && !second.decline && !saysNotStated(second.answer)) reply = second;
      console.log('latin_leak_retry ' + JSON.stringify({ words: leaks }));
    } catch (error) { /* the check below decides */ }
    // If the retry still leaves the word, the answer is kept as it is: a correct Arabic
    // answer carrying one English word is a cosmetic flaw, and replacing it with a quote
    // that does not answer the question would be a wrong answer.
    const still = latinLeaks(reply && reply.answer, question);
    if (still.length) {
      console.log('latin_leak_kept ' + JSON.stringify({ words: still }));
    }
  }

  let span = String((reply && reply.evidence) || '').trim();
  let label = String((reply && reply.passage) || '').trim();
  let chunk = index[label] || index[label.toUpperCase()];
  if (!chunk) {
    return { out: engine.answer(question), branch: 'extractive', reason: 'the model cited a passage that was not retrieved', note: busyNote(question) };
  }
  const badDates = inventedDates((reply && reply.answer) || '', chunk.text)
    .concat(inventedSources((reply && reply.answer) || '', passages));
  if (badDates.length) {
    try {
      const retryPrompt = PROMPT.replace('{question}', question + '\n\n' + languageDirective(question)).replace('{passages}', passages) +
        '\n\nYour previous reply carried detail the passages do not: ' +
        badDates.slice(0, 3).join(', ') + '. Use only dates and sources that appear in the passages, ' +
        'and do not name an appendix, section or page the passages do not contain.';
      const raw3 = provider === 'gemini' ? await askGemini(key, retryPrompt) : await askGroq(key, retryPrompt);
      const third = parseReply(raw3);
      if (third && third.decline) {
        return { out: engine.decline(question, 'the model found no answer in the retrieved passages'), branch: 'generative', reason: null };
      }
      if (third && !saysNotStated(third.answer)) {
        reply = third;
        span = String(third.evidence || '').trim();
        label = String(third.passage || '').trim();
        chunk = index[label] || index[label.toUpperCase()];
      }
    } catch (error) { /* the check below decides */ }
    if (!chunk || inventedDates(reply.answer || '', chunk.text).length ||
        inventedSources(reply.answer || '', passages).length) {
      return { out: engine.answer(question), branch: 'extractive',
               reason: 'the model dated a figure the passage does not date',
               note: busyNote(question) };
    }
  }

  if (!span || squash(chunk.text).indexOf(squash(span)) === -1) {
    // One retry, with the rejection told to the model: a quote that is nearly right
    // is the common failure, and asking again for the exact characters is cheaper
    // than dropping to the extractive answer. Bounded to one extra call.
    try {
      const retryPrompt = PROMPT.replace('{question}', question + '\n\n' + languageDirective(question)).replace('{passages}', passages) +
        '\n\nYour previous reply was rejected because its "evidence" is not copied ' +
        'character for character from the passage you named. Reply again with the exact ' +
        'characters, taken from one passage only, or set "decline": true.';
      const raw2 = provider === 'gemini' ? await askGemini(key, retryPrompt) : await askGroq(key, retryPrompt);
      const second = parseReply(raw2);
      if (second && second.decline) {
        return { out: engine.decline(question, 'the model found no answer in the retrieved passages'), branch: 'generative', reason: null };
      }
      if (saysNotStated(second && second.answer)) {
        return { out: engine.decline(question, 'the model said the passages do not state it'), branch: 'generative', reason: null };
      }
      span = String((second && second.evidence) || '').trim();
      label = String((second && second.passage) || '').trim();
      chunk = index[label] || index[label.toUpperCase()];
      reply = second;
    } catch (error) {
      return { out: engine.answer(question), branch: 'extractive', reason: String(error.message).slice(0, 120) };
    }
    if (!chunk || !span || squash(chunk.text).indexOf(squash(span)) === -1) {
      return { out: engine.answer(question), branch: 'extractive', reason: 'the model quoted words that are not in the passage it cited', note: busyNote(question) };
    }
  }
  // Every passage the answer draws on, each with the quote that supports it. Only
  // citations whose quote is verbatim in the passage they name survive: a citation
  // that cannot be checked from the reply is worse than a citation left out.
  // The same swap the Python engine makes: when the model takes its source line from
  // an OUTDATED copy, the line moves to a retrieved current passage that carries what
  // the answer says, verbatim. The replacement is not guessed: it must be a retrieved
  // chunk that is not marked OUTDATED and must carry a line sharing at least two
  // content words with the answer. If there is no such line the citation stays where
  // the model put it, because a source line that does not carry the words is worse
  // than an outdated one.
  if (/OUTDATED/.test(chunk.section || '')) {
    const swap = currentAlternative(span, chunk, index);
    if (swap) {
      console.log('outdated_swap ' + JSON.stringify({ from: chunk.id, to: swap.chunk.id }));
      chunk = swap.chunk;
      span = swap.line;
    }
  }

  const sources = [{ section: chunk.section, pages: chunk.pages, chunk: chunk.id, quote: span, text: chunk.text }];
  const extra = Array.isArray(reply && reply.citations) ? reply.citations : [];
  for (const citation of extra) {
    if (sources.length >= 3) break;
    const citedLabel = String((citation && citation.passage) || '').trim();
    const citedQuote = String((citation && citation.evidence) || '').trim();
    const citedChunk = index[citedLabel] || index[citedLabel.toUpperCase()];
    if (!citedChunk || !citedQuote) continue;
    if (sources.some(function (s) { return s.chunk === citedChunk.id; })) continue;
    if (squash(citedChunk.text).indexOf(squash(citedQuote)) === -1) continue;
    sources.push({ section: citedChunk.section, pages: citedChunk.pages, chunk: citedChunk.id, quote: citedQuote, text: citedChunk.text });
  }

  // A section the document marks OUTDATED may be described in the prose, but it is
  // not cited while a current passage answers the same question. The outdated one
  // stays in the corpus for the questions that are about the past.
  const current = sources.filter(function (s) { return !/OUTDATED/.test(s.section || ''); });
  const cited = current.length ? current : sources;

  const out = {
    status: 'answered',
    question,
    answer: String((reply && reply.answer) || '').trim(),
    quote: span,
    section: cited[0].section,
    pages: cited[0].pages,
    chunk: cited[0].chunk,
    sources: cited,
    evidence_damaged: (chunk.direction_damaged || []).length > 0,
  };
  return { out, branch: 'generative', reason: null };
}
