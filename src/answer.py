"""Answer a question by quoting the knowledge base. No LLM, no API key.

Retrieval is the hybrid (dense + BM25, fused by reciprocal rank). The answer is
a verbatim window of one to three consecutive lines from a retrieved chunk,
returned with its section and page. If the retrieved evidence does not carry
the answer, the system says so and points at the community channels instead of
quoting something adjacent.

The gate is deliberately explainable:
  anchors   - the question's rare words (high IDF in this corpus) must all
              appear in the window; if the question has no rare word, the
              window must cover at least half of the question's vocabulary;
  number    - a question that contains a number must be answered from a window
              that contains a number;
  withheld  - if the best window says the fact is not published ("TODO",
              "not published", "غير مذكورة"), the system declines and says so
              instead of quoting that line as an answer.

One preference sits on top of the score, and only one: a window that rests on
a line the mixed-direction damage broke beyond reading (direction_damaged in
clean.jsonl) is passed over for a clean window that carries the same answer,
when the retrieved evidence holds one. If it does not, the answer is still
given, with the damage said out loud instead of the line presented as clean.
Nothing else about the selection changes: the highest-scoring window still
decides what is quoted.
"""
import json
import math
import re
import sys

import numpy as np

import paths
from retrieval import Retriever, tokenise

DECLINE = {
    'en': ('This is not in the knowledge base, so I will not guess. '
           'Ask the community: hello@mlopsmena.com, or the academy contact page '
           'academy.mlopsmena.com/en/contact.'),
    'ar': ('الموضوع ده مش موجود في قاعدة المعرفة، فمش هخمّن. اسأل المجتمع على '
           'hello@mlopsmena.com، أو صفحة التواصل مع الأكاديمية '
           'academy.mlopsmena.com/en/contact.'),
}

# A generated answer whose content is "the passages do not say" is a refusal
# wearing an answer's clothes. It takes the decline path, so the refusal text and
# the channel pointer are the same ones the extractive path gives, in the same
# language. Screened narrowly: only claims that the fact itself is not stated.
NOT_STATED = re.compile(
    r"(not (?:stated|mentioned|specified|provided|disclosed)"
    r"|isn'?t (?:stated|mentioned|specified)"
    r"|(?:does not|doesn't|do not|don't) (?:state|mention|specify|say|contain)"
    r"|cannot be (?:determined|found)"
    r"|no information|no mention"
    r"|غير مذكور|غير مذكورة|مش مذكور|لم يُذكر|لم يذكر|لا تذكر|لا يذكر"
    r"|لا تحتوي|لا تتضمن)", re.I)


def _clause_is_absence(clause):
    """One clause is a statement of absence when the only thing it says is that the
    fact is not there. A clause that also carries a figure says something, so it is
    not an absence statement."""
    match = NOT_STATED.search(clause)
    if not match:
        return False
    rest = (clause[:match.start()] + ' ' + clause[match.end():]).strip()
    return not any(ch.isdigit() for ch in rest)


def _sentence_is_absence(sentence):
    """A sentence is a refusal when every clause in it is a statement of absence.

    Splitting on commas and semicolons is what separates the two cases without
    guessing at names: "سنة تأسيس المجتمع غير مذكورة" is one clause and a refusal,
    while "MLOps MENA was founded by Aya Nasser Salama, and the passages do not
    state if there is a co-founder" is two clauses and an answer, because the first
    clause states a fact. An earlier version tested for "a proper noun" instead and
    read the subject of an Arabic refusal as a fact, which turned q17 - the brief's
    own example of an unpublished fact - into an answer.
    """
    clauses = [c.strip() for c in re.split(r'[;,]', sentence) if c.strip()]
    return bool(clauses) and all(_clause_is_absence(c) for c in clauses)


def says_not_stated(text):
    """True when an answer's whole substance is that the passages do not say it.

    A two-part question can be answered honestly as "Aya Nasser Salama is the
    founder; the passages do not state whether there is a co-founder": one real
    fact plus a statement of absence. That is an answer, and it stays one however
    the model punctuates it. A reply whose every clause carries nothing but an
    absence statement is a refusal wearing an answer's clothes, and it takes the
    decline path.
    """
    if not text:
        return False
    parts = [p.strip() for p in re.split(r'(?<=[.!?\u061F\n])\s+', text) if p.strip()]
    return bool(parts) and all(_sentence_is_absence(p) for p in parts)


NOT_PUBLISHED = re.compile(
    r'(TODO|not published|not announced|no bio|غير مذكورة|غير معلن|مش منشور|'
    r'not on site|prices?: none published|not published publicly)', re.I)

STOP = set('''
a an the is are was were do does did can could should would i you we they he she it
of in on at to for from with by about as that this these those there here what which
who whom whose when where why how much many my our your their its and or but
if then than so such not no yes please tell give show me know long take takes
من في على عن إلى الى مع بدون عند لدي هل ما ماذا متى ايمتى إمتى فين وين كام كم كمية
ايه إيه هو هي هم انا أنا انت أنت احنا إحنا ازاي إزاي عشان علشان ده دي دا دة كده
و او أو لكن بس يعني فيه فيها كان كانت يكون تكون ال لي له لها بي با
'''.split())

# How much of the question's weight a clean window may give up and still be
# preferred over a damaged one that carries the answer. One tenth of the
# question is about one anchor hit; below that the two windows are no longer
# answering the same question.
def content_terms(text):
    return [t for t in tokenise(text) if t not in STOP and len(t) > 1]


def windows(chunk, max_lines=4):
    """Verbatim windows of consecutive lines; table rows keep their header.

    Each window carries the records its lines came from, so the caller can tell
    whether the quote rests on a line the extraction marked as damaged.
    """
    raw = chunk['text'].split('\n')
    ids = chunk.get('line_records') or []
    if len(ids) != len(raw):
        ids = [None] * len(raw)
    pairs = [(l.strip(), r) for l, r in zip(raw, ids) if l.strip()]
    if pairs and pairs[0][0].startswith('[') and ']' in pairs[0][0]:
        pairs = pairs[1:]
    lines = [p[0] for p in pairs]
    is_table = '|' in chunk['text'] and (chunk.get('roles') or []) and 'table-row' in chunk['roles']

    def record_ids(part):
        return tuple(sorted({r for _, r in part if r}))

    out = []
    if is_table:
        header = next((p for p in pairs if '|' in p[0]), None)
        rows = [p for p in pairs if '|' in p[0] and (header is None or p[0] != header[0])]
        for i in range(len(rows)):
            for n in (1, 2, 3, 4):
                part = rows[i:i + n]
                if not part:
                    break
                whole = ([header] if header else []) + part
                out.append({'text': '\n'.join(p[0] for p in whole),
                            'records': record_ids(whole)})
    for i in range(len(pairs)):
        for n in (1, 2, 3, 4):
            part = pairs[i:i + n]
            if len(part) < n:
                break
            out.append({'text': '\n'.join(p[0] for p in part),
                        'records': record_ids(part)})
    return out


class Extractive:
    def __init__(self, chunks_path=None, method='hybrid'):
        chunks_path = chunks_path or str(paths.CHUNKS)
        self.r = Retriever(chunks_path)
        self.method = method
        self.by_id = {c['id']: c for c in self.r.chunks}
        self.idf = self.r.bm25.idf
        vals = sorted(self.idf.values())
        self.max_idf = vals[-1] if vals else 1.0
        self.rare_cut = vals[int(0.75 * (len(vals) - 1))] if vals else 0.0
        # how many chunks use a term: the bar for "distinctive" when two windows
        # are compared with each other rather than with a question. In this
        # corpus most terms appear in exactly one chunk, so IDF cannot separate
        # a name from a common word; document frequency can.
        self.df = {}
        for chunk in self.r.chunks:
            for term in set(tokenise(chunk['text'])):
                self.df[term] = self.df.get(term, 0) + 1
        self.df_cut = max(2, int(0.2 * len(self.r.chunks)))

    def idf_of(self, term):
        # in-vocabulary terms only: a word the corpus never uses carries no
        # weight in the coverage score, it is handled by the unknown-word rule
        return self.idf.get(term, 0.0)

    def best(self, question, top_k=5):
        hits = self.r.ranked_ids(question, self.method)[:top_k]
        q_terms = content_terms(question)
        q_set = set(q_terms)
        if not q_set:
            return {'decline': 'no content words', 'coverage': 0.0}
        in_vocab = {t for t in q_set if t in self.idf}
        total = sum(self.idf_of(t) for t in in_vocab) or 1.0
        # the tie-break is part of the rule, not an accident: without it the two
        # anchors of a question with equal-IDF terms come out in set iteration
        # order, which depends on the process hash seed, and the same question
        # then answers differently from one run to the next
        anchors = sorted(in_vocab, key=lambda t: (-self.idf_of(t), t))[:2]
        unknown = sorted(t for t in q_set if t not in self.idf and len(t) >= 5)
        # A count question wants a number even when it carries no digit: "how many",
        # "how much", and their Arabic forms. Without this, a question like
        # كام عدد الـ roadmaps؟ was satisfied by any window that mentioned roadmaps.
        wants_number = bool(re.search(
            r'[\d٠-٩]|how many|how much|كام|كم|عدد|بكام|قد إيه|قد ايه', question, re.I))
        hint = None
        for name, (ask, has) in self.HINTS.items():
            if ask.search(question):
                hint = (name, has)
                break

        candidates = []
        for rank, cid in enumerate(hits, 1):
            chunk = self.by_id[cid]
            damaged_records = set(chunk.get('direction_damaged') or [])
            for w in windows(chunk):
                text = w['text']
                wt = set(content_terms(text))
                if not wt:
                    continue
                covered = q_set & wt
                cov = sum(self.idf_of(t) for t in (covered & in_vocab)) / total
                anchor_hits = sum(1 for t in anchors if t in wt)
                score = cov + 0.15 * anchor_hits + 0.4 / rank - 0.02 * text.count('\n')
                # Same rule as the engine: a window in an OUTDATED section ranks below
                # a current section that covers the question.
                if 'OUTDATED' in (chunk.get('section') or ''):
                    score *= 0.7
                if hint and not hint[1].search(text):
                    continue
                damaged = sorted(damaged_records & set(w['records']))
                candidates.append({'score': score, 'coverage': cov, 'quote': text,
                                   'chunk': chunk, 'rank': rank,
                                   'missing_rare': sorted(set(anchors) - wt),
                                   'anchor_hits': anchor_hits,
                                   'has_number': bool(re.search(r'[\d٠-٩]', text)),
                                   'records': w['records'],
                                   'damaged': bool(damaged),
                                   'damaged_records': damaged})
        if not candidates:
            if hint:
                return {'decline': f'no passage has the {hint[0]} the question asks for',
                        'coverage': 0.0}
            return {'decline': 'nothing retrieved', 'coverage': 0.0}
        candidates.sort(key=lambda c: -c['score'])     # stable: ties keep retrieval order
        best = dict(candidates[0])
        best['candidates'] = candidates
        best['anchors'] = anchors
        best['unknown'] = unknown
        best['wants_number'] = wants_number
        return best

    HINTS = {
        'duration': (re.compile(r'(how long|duration|take|takes|مدة|مدتها|قد ايه|قد إيه|كم ساعة|كم شهر|أسابيع|اسابيع)', re.I),
                     re.compile(r'(\d+\s*(min|mins|minute|minutes|h|hr|hrs|hour|hours|day|days|week|weeks|'
                                r'month|months|mo|ساعة|ساعات|يوم|أيام|ايام|أسبوع|أسابيع|اسابيع|شهر|شهور|دقيقة|دقائق))', re.I)),
        'price': (re.compile(r'(بكام|السعر|سعر|ثمن|cost|price|fee|fees)', re.I),
                  re.compile(r'(EGP|جنيه|ج\.م|USD|\$|€)', re.I)),
        'count': (re.compile(r'(how many|كم عدد|عدد|كم)', re.I),
                  re.compile(r'\d')),
    }

    DATE_ASK = re.compile(r'(متى|امتى|إمتى|when|deadline|date|ميعاد|وقت)', re.I)
    DATE_HAS = re.compile(r'(\d{4}|\d{1,2}\s*[/.-]\s*\d{1,2}|january|february|march|april|may|june|july|'
                          r'august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|'
                          r'sept|oct|nov|dec|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|'
                          r'سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر)', re.I)

    def answer(self, question, min_coverage=0.5, anchor_need=1, top_k=5):
        return self.gate(question, self.best(question, top_k), min_coverage, anchor_need)

    def gate(self, question, b, min_coverage=0.5, anchor_need=1):
        """Judge the best window; if it is damaged, look for a clean one."""
        if 'decline' in b:
            return self._decline(question, b['decline'], b)
        refusal = self._refusal(question, b, min_coverage, anchor_need)
        if refusal is not None:
            return refusal
        if b.get('damaged'):
            clean = self._clean_alternative(question, b, min_coverage, anchor_need)
            if clean is not None:
                b = clean
        return self._answered(question, b)

    def _refusal(self, question, b, min_coverage, anchor_need):
        """None if this window may answer the question, else the decline."""
        need = min(anchor_need, len(b['anchors']))
        if b['anchor_hits'] < need:
            return self._decline(
                question, 'the words that carry the question are not in the evidence', b)
        if b['coverage'] < min_coverage:
            return self._decline(question, 'the evidence covers too little of the question', b)
        if self.DATE_ASK.search(question) and not self.DATE_HAS.search(b['quote']):
            return self._decline(question, 'the question asks for a date and the evidence has none', b)
        if b['wants_number'] and not b['has_number']:
            return self._decline(question, 'the question asks for a number and the evidence has none', b)
        if NOT_PUBLISHED.search(b['quote']):
            return self._decline(question, 'the knowledge base says this is not published', b,
                                 extra='The document itself marks this as not published, so there '
                                       'is no answer to quote.')
        return None

    def _distinctive(self, text):
        """Content terms of a window that carry the fact: numbers and rare words."""
        tokens = tokenise(text)
        numbers = {t for t in tokens if any(ch.isdigit() for ch in t)}
        words = {t for t in tokens
                 if t not in STOP and len(t) > 1 and self.df.get(t, 0) <= self.df_cut}
        return numbers, words

    def _clean_alternative(self, question, damaged, min_coverage, anchor_need):
        """The best undamaged window that carries the same fact, if there is one.

        "The same fact" is enforced, not assumed, and the test is deliberately
        narrow, because the corpus states the same fact in Arabic and in
        English and the question's own words only exist in one of them:

          * the clean window comes from the same chunk as the damaged one, so it
            is the same paragraph region on the same page, not a look-alike
            elsewhere in the document;
          * it carries every quantity the damaged window carries, so it cannot
            be another course at another price;
          * it shares a distinctive term with it - a name, a code, a domain word;
          * it breaks none of the gate's rules that are about the fact itself
            (a number when a number is asked for, a date when a date is asked
            for, no "not published" line).

        The gate's anchor and coverage rules are not applied to the replacement:
        they compare the question's words with the window's words, and the clean
        twin of an Arabic line is usually the English one, which shares the
        numbers and the name but none of the Arabic. Without this the rule could
        never fire, which is the case it exists for. If no window passes, the
        damaged one keeps its place and the answer says so.
        """
        numbers, words = self._distinctive(damaged['quote'])
        for cand in damaged['candidates']:
            if cand['damaged'] or cand['chunk']['id'] != damaged['chunk']['id']:
                continue
            # the replacement has to answer the question, by the same gate as
            # everything else. Without this an FDE question about this same
            # paragraph was answered with the LLMOps line: both courses are
            # 6 weeks at 5 h/week for the same currency, so the quantities and
            # the shared term do not tell them apart. A cross-language twin
            # fails the anchor rule and is therefore never swapped in; that is
            # the limit recorded in docs/direction-damage-audit.md.
            probe = dict(cand, anchors=damaged['anchors'],
                         wants_number=damaged['wants_number'])
            if self._refusal(question, probe, min_coverage, anchor_need) is not None:
                continue
            cand_numbers, cand_words = self._distinctive(cand['quote'])
            if not numbers <= cand_numbers:
                continue
            if not (words & cand_words):
                continue
            if NOT_PUBLISHED.search(cand['quote']):
                continue
            if self.DATE_ASK.search(question) and not self.DATE_HAS.search(cand['quote']):
                continue
            if damaged['wants_number'] and not cand['has_number']:
                continue
            cand = dict(cand)
            cand['candidates'] = damaged['candidates']
            cand['anchors'] = damaged['anchors']
            cand['unknown'] = damaged['unknown']
            cand['wants_number'] = damaged['wants_number']
            cand['replaced_damaged'] = damaged['damaged_records']
            return cand
        return None

    def _answered(self, question, b):
        out = {
            'status': 'answered',
            'question': question,
            'quote': b['quote'],
            'section': b['chunk']['section'],
            'pages': b['chunk']['pages'],
            'chunk': b['chunk']['id'],
            'coverage': round(b['coverage'], 3),
            'rank': b['rank'],
            'doubt': b['chunk'].get('doubt') or [],
            'evidence_damaged': bool(b.get('damaged')),
        }
        if b.get('damaged'):
            out['damage_note'] = (
                'The line this answer is quoted from is direction-damaged: the '
                'mixed Arabic and Latin order scrambled it, so it cannot be read '
                'as printed. Quote it as the page\'s raw text, not as a clean '
                'statement, and check the fact on another page before relying on '
                'it. Damaged record(s): ' + ', '.join(b['damaged_records']))
        if b.get('replaced_damaged'):
            out['passed_over_damaged'] = b['replaced_damaged']
        return out

    def _decline(self, question, why, b=None, extra=None):
        lang = 'ar' if re.search(r'[\u0600-\u06FF]', question) else 'en'
        msg = DECLINE[lang] + ((' ' + extra) if extra else '')
        return {'status': 'declined', 'question': question, 'why': why,
                'message': msg,
                'best_coverage': round(b['coverage'], 3) if b and 'coverage' in b else 0.0,
                'closest': b.get('quote') if b else None,
                'closest_chunk': b['chunk']['id'] if b and 'chunk' in b else None}


def main():
    if '--llm' in sys.argv[1:]:
        return main_llm([a for a in sys.argv[1:] if a != '--llm'])
    if len(sys.argv) > 1 and sys.argv[1] == '--eval':
        import evaluate_answers
        return evaluate_answers.main()
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    method = 'hybrid'
    for a in sys.argv[1:]:
        if a.startswith('--method'):
            method = a.split('=', 1)[1] if '=' in a else 'hybrid'
    q = ' '.join(args) or 'Who founded MLOps MENA?'
    out = Extractive(method=method).answer(q)
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0



# --------------------------------------------------------------------------
# The optional generative branch: the same retrieval, a model instead of a
# window. Off unless `--llm` is passed, and it falls back to the extractive
# path for every failure it can meet, so nothing here can break the demo.

PROMPT_HEAD = """You answer questions about the MLOps MENA community using ONLY the passages below.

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
   that passage by the program, not from you.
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
{"decline": false, "answer": "...", "evidence": "...", "passage": "P1", "damaged_note": ""}

QUESTION:
{question}

PASSAGES:
{passages}
"""


def _damaged_line_indexes(chunk):
    """Line indexes of the chunk whose record the extraction marked damaged."""
    damaged_records = set(chunk.get('direction_damaged') or [])
    if not damaged_records:
        return set()
    lines = chunk['text'].split('\n')
    line_records = chunk.get('line_records') or [None] * len(lines)
    return {i for i, rid in enumerate(line_records) if rid in damaged_records}


LATIN_RUN = re.compile(r"[A-Za-z][A-Za-z'\-]{2,}")


ARABIC_CHAR = re.compile(r"[\u0600-\u06FF]")


def wrong_language(answer, question):
    """An English question answered in Arabic.

    The mirror of latin_leaks: the same failure in the other direction, and the one
    that put an Arabic sentence under an English question. It is measured by script
    share rather than by a word list, because a correct English answer may quote an
    Arabic name and a correct Arabic answer may quote an English one; what is wrong is
    an answer whose letters are mostly the other script.
    """
    text = answer or ''
    if ARABIC_CHAR.search(question or ''):
        return False
    letters = [ch for ch in text if ch.isalpha()]
    if len(letters) < 12:
        return False
    arabic = sum(1 for ch in letters if ARABIC_CHAR.match(ch))
    return arabic / len(letters) > 0.4

def latin_leaks(answer, question):
    """English words left inside an Arabic answer.

    The rule is the language rule, and a model that follows it most of the time still
    drops a quoted label from the passage into an Arabic sentence ("homepage text").
    The program can see that, so it checks: every Latin run in an Arabic answer must
    be a term the question itself used, or a proper noun, which in this corpus is
    capitalised. Anything else is a leak and is named back to the model.
    """
    text = answer or ''
    if not re.search(r'[\u0600-\u06FF]', text):
        return []
    asked = set(t.lower() for t in LATIN_RUN.findall(question or ''))
    leaks = []
    for run in LATIN_RUN.findall(text):
        if run.lower() in asked:
            continue
        if run[:1].isupper():
            continue
        if run.lower() not in leaks:
            leaks.append(run.lower())
    return leaks


def _terms_of(text):
    """Lower-case word tokens of a sentence, for comparing an answer with a line."""
    return {t for t in re.findall(r'[0-9a-z\u0600-\u06FF]+', (text or '').lower())
            if len(t) > 2 and t not in STOP}


def _current_alternative(span, cited, chunk_ids, by_id, question=''):
    """A retrieved current passage that carries the model's quote verbatim.

    The rule is the project's own: a citation is valid only if the quoted evidence is
    literally in the cited chunk (docs/llm-branch.md). So the swap does not look for
    words the answer shares with a page; it looks for the quote itself. If no retrieved
    current chunk contains the quote character for character, the citation stays where
    the model put it, even when that is an outdated copy: a source line that does not
    carry the evidence is worse than an outdated one.
    """
    if not span:
        return None
    for cid in chunk_ids:
        if cid == cited['id']:
            continue
        candidate = by_id[cid]
        if 'OUTDATED' in (candidate.get('section') or ''):
            continue
        if _verbatim(span, candidate):
            return candidate, span
    return None


def _passages(by_id, chunk_ids):
    """The retrieved chunks as the model sees them, with their damage marks."""
    blocks, index = [], {}
    for number, cid in enumerate(chunk_ids, start=1):
        chunk = by_id[cid]
        label = f'P{number}'
        index[label] = chunk
        head = (f'[{label}] section: {chunk.get("section") or "front matter"} · '
                f'page {", ".join(str(p) for p in chunk.get("pages") or [])} · '
                f'chunk {cid}')
        damaged = _damaged_line_indexes(chunk)
        note = ''
        if 'OUTDATED' in (chunk.get('section') or ''):
            note = ('\n(this passage is an OUTDATED copy kept for comparison: the answer '
                    'may name the older figure in its prose and say it is outdated, but the '
                    'source line must come from a current passage, never from this one)')
        if damaged:
            note = ('\n(direction-damaged lines in this passage, do not quote them as '
                    'clean: ' + ', '.join(f'line {i + 1}' for i in sorted(damaged)) + ')')
        blocks.append(head + note + '\n' + chunk['text'])
    return '\n\n'.join(blocks), index


def _span_damaged(chunk, span):
    """Is any line of the cited span one the extraction marked damaged?"""
    damaged = _damaged_line_indexes(chunk)
    if not damaged:
        return False
    lines = [l.strip() for l in chunk['text'].split('\n')]
    wanted = [l.strip() for l in span.split('\n') if l.strip()]
    for start in range(len(lines)):
        if lines[start:start + len(wanted)] == wanted:
            return any(start + k in damaged for k in range(len(wanted)))
    return False


def _verbatim(span, chunk):
    """The span must be literally in the chunk; whitespace is normalised only."""
    def squash(text):
        return re.sub(r'\s+', ' ', text).strip()
    return bool(span) and squash(span) in squash(chunk['text'])


class Generative:
    """Answer from the retrieved passages with a hosted model, or fall back."""

    def __init__(self, chunks_path=None, method='hybrid', key_file=None):
        self.extractive = Extractive(chunks_path, method)
        self.method = method
        self.key_file = key_file

    def _prompt(self, question, passages):
        question = question + '\n\n' + language_directive(question)
        return PROMPT_HEAD.replace('{question}', question).replace('{passages}', passages)

    def answer(self, question, top_k=5, min_coverage=0.5, anchor_need=1):
        import llm

        ranking = self.extractive.r.ranked_ids(question, self.method)
        hits = ranking[:top_k]
        # An OUTDATED chunk stays in the set: the model may describe the older figure
        # in its prose, and the citation is moved to a current passage below when the
        # model takes its source line from the outdated copy. Pulling extra chunks in
        # here was tried and removed: it added whatever ranked highest rather than the
        # twin of the outdated chunk, and it pushed the passage the answer needed out.
        passages, index = _passages(self.extractive.by_id, hits)
        fallback = None
        try:
            provider, raw = llm.ask(self._prompt(question, passages), self.key_file)
            reply = llm.parse_reply(raw)
        except llm.LLMUnavailable as exc:
            fallback = f'{exc.reason}{(" - " + exc.detail) if exc.detail else ""}'
            out = self.extractive.answer(question, min_coverage, anchor_need, top_k)
            out['llm'] = {'status': 'unavailable', 'reason': fallback,
                          'fell_back_to': 'extractive'}
            return out

        if reply.get('decline'):
            out = self.extractive._decline(
                question,
                'the model found no answer in the retrieved passages', None)
            out['llm'] = {'status': 'declined', 'provider': provider}
            return out

        # A model that writes "the passages do not state this" instead of setting
        # decline has still refused. Route it through the same decline path so the
        # message, the language and the channel pointer match the extractive one.
        if says_not_stated((reply.get('answer') or '').strip()):
            out = self.extractive._decline(
                question,
                'the model said the passages do not state it', None)
            out['llm'] = {'status': 'declined', 'provider': provider,
                          'declined_from': 'not-stated answer'}
            return out

        # An Arabic answer that leaves English words in it is a language failure the
        # program can see, so it is sent back once with the words named. If the retry
        # leaks too, the extractive path answers instead: it quotes the Arabic line
        # and cannot leak at all.
        if wrong_language((reply.get('answer') or ''), question):
            retry = self._prompt(question, passages) + (
                '\n\nYour previous answer was written in Arabic and the question is in '
                'English. Write it again in English; Arabic is allowed only inside a quoted '
                'name.\nPREVIOUS ANSWER: ' + (reply.get('answer') or ''))
            try:
                provider, raw = llm.ask(retry, self.key_file)
                reply = llm.parse_reply(raw)
                print(json.dumps({'language_retry': {'direction': 'en question, ar answer'}},
                                 ensure_ascii=False))
            except llm.LLMUnavailable:
                pass
            if wrong_language((reply.get('answer') or ''), question):
                out = self.extractive.answer(question, min_coverage, anchor_need, top_k)
                out['llm'] = {'status': 'rejected',
                              'reason': 'the answer to an English question stayed Arabic',
                              'fell_back_to': 'extractive'}
                return out

        leaks = latin_leaks((reply.get('answer') or ''), question)
        if leaks:
            retry = self._prompt(question, passages) + (
                '\n\nYour previous answer left these English words inside an Arabic '
                'sentence: ' + ', '.join(leaks) + '. Write the answer again in Arabic and '
                'translate them; the only Latin allowed is a word from the question or a '
                'proper noun.\nPREVIOUS ANSWER: ' + (reply.get('answer') or ''))
            try:
                provider, raw = llm.ask(retry, self.key_file)
                reply = llm.parse_reply(raw)
                print(json.dumps({'latin_leak_retry': {'words': leaks}}, ensure_ascii=False))
            except llm.LLMUnavailable:
                pass
            # If the retry still leaves the word, the answer is kept as it is. A correct
            # Arabic answer carrying one English word is a cosmetic flaw; replacing it
            # with a quote that does not answer the question is a wrong answer.
            still = latin_leaks((reply.get('answer') or ''), question)
            if still:
                print(json.dumps({'latin_leak_kept': {'words': still}}, ensure_ascii=False))

        span = (reply.get('evidence') or '').strip()
        label = (reply.get('passage') or '').strip()
        chunk = index.get(label) or index.get(label.upper())
        if chunk is None:
            fallback = 'the model cited a passage that was not retrieved'
        elif not _verbatim(span, chunk):
            fallback = 'the model quoted words that are not in the passage it cited'
        if fallback:
            out = self.extractive.answer(question, min_coverage, anchor_need, top_k)
            out['llm'] = {'status': 'rejected', 'reason': fallback,
                          'fell_back_to': 'extractive'}
            return out

        if 'OUTDATED' in (chunk.get('section') or ''):
            swap = _current_alternative(span, chunk,
                                        [c['id'] for c in index.values()],
                                        self.extractive.by_id, question)
            if swap is not None:
                print(json.dumps({'outdated_swap': {'from': chunk['id'],
                                                    'to': swap[0]['id']}},
                                 ensure_ascii=False))
                chunk, span = swap

        damaged = _span_damaged(chunk, span)
        out = {
            'status': 'answered',
            'question': question,
            'answer': (reply.get('answer') or '').strip(),
            'quote': span,
            'section': chunk.get('section'),
            'pages': chunk.get('pages'),
            'chunk': chunk['id'],
            'evidence_damaged': damaged,
            'llm': {'status': 'answered', 'provider': provider},
        }
        note = (reply.get('damaged_note') or '').strip()
        if damaged:
            out['damage_note'] = (
                'The line this answer rests on is direction-damaged: the mixed Arabic '
                'and Latin order scrambled it, so it cannot be read as printed. Quote it '
                'as the page\'s raw text, not as a clean statement.')
        elif note:
            out['damaged_note'] = note
        return out


def answer_language(question):
    """The script of the question decides the language of the answer.

    Rule 2 of the prompt states it, and a passage in the other language still pulls
    the model off it: an English question whose best chunk was mostly Arabic came
    back in Arabic. The program knows the script, so it says it again next to the
    question.
    """
    return 'ar' if re.search(r'[\u0600-\u06FF]', question or '') else 'en'


def language_directive(question):
    if answer_language(question) == 'ar':
        return ('ANSWER LANGUAGE: Arabic. Write every sentence of "answer" and '
                '"damaged_note" in Arabic. English stays only inside a quoted '
                'passage, a product name or a proper noun.')
    return ('ANSWER LANGUAGE: English. Write every sentence of "answer" and '
            '"damaged_note" in English. Do not answer in Arabic, even when the '
            'passages are mostly Arabic: quote the Arabic line and explain it in '
            'English.')


def main_llm(args):
    """--llm: the generative path, with the extractive path as its floor."""
    key_file = None
    question_parts = []
    skip_next = False
    for i, arg in enumerate(args):
        if skip_next:
            skip_next = False
            continue
        if arg.startswith('--key-file='):
            key_file = arg.split('=', 1)[1]
        elif arg == '--key-file' and i + 1 < len(args):
            key_file = args[i + 1]
            skip_next = True
        elif not arg.startswith('--'):
            question_parts.append(arg)
    question = ' '.join(question_parts) or 'Who founded MLOps MENA?'
    out = Generative(key_file=key_file).answer(question)
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0
if __name__ == '__main__':
    sys.exit(main())
