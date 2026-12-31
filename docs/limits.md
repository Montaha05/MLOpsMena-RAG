# Limits, and what production would need

The README is the summary. This file is the detail behind it.

## Honest limits

- A few mixed-direction lines still put a clause on the wrong side (pages 9, 12, 14).
  Two lines are broken past reading (page 10, the Arabic duplicate of the LLMOps entry):
  they are marked, the answer layer looks for clean evidence before quoting them, and says
  the line is damaged when it finds none (on this corpus it finds none: the only clean twin
  is the English line, which the anchor rule will not accept for an Arabic question). Neither
  is repaired, and twenty milder breaks are audited but unmarked.
- Four numerals stay exactly as the PDF draws them, flagged, because the document itself
  does not prove what was meant.
- The retrieval numbers are not the ones the first report published. On the shipped
  49-chunk corpus, hybrid scores R@1 0.38, R@3 0.75, R@5 0.81, MRR 0.569, against the
  0.44 / 0.69 / 0.81 / 0.596 of the 50-chunk corpus. The difference is the cleaning change
  (five boilerplate records dropped, chunk ids re-cut), not a change to the retriever, and
  `docs/retrieval-report.md` carries both tables with which corpus each came from.
- The "any chunk carrying the fact" column is not available on this build: it depended on
  an `also_ok` list of duplicate chunks that was removed from `eval/eval_spec.py`, so the
  script's second table now repeats the first. The published figure is the strict one.
- A list question can draw on more than one passage, and the reply cites the passage the
  quoted evidence came from, not every passage the answer used. The roadmap-names question
  is the example: the full list of eight names lives in section 7, page 12, while the
  cited line is page 16 (three of the names) or, when the model quotes the older snapshot,
  the appendix. One citation per reply is the format; covering a synthesis would mean
  multi-citation, which is a change to the reply and to the evaluation, not a patch.
- The OUTDATED appendix is still in the index and can still be the cited page when the
  model quotes the older snapshot instead of a current row. Removing it from the passage
  set was tried on 31 Dec 2026 and reverted the same hour: with the appendix gone, the
  roadmap-names question answered with one name instead of eight, because the chunk that
  carries the full list ranks eighth for that phrasing. An answer that names all eight and
  cites an outdated page was judged better than an answer that names one and cites a
  current one, and the reader can see the OUTDATED label on the cited section.
- The colloquial comparison rests on five questions. One question moves it 20 points.
- Two duration questions ("how long does this roadmap take") still miss: the FAQ chunk
  outranks the roadmap row on vocabulary.
- The answer layer was not deterministic until decisions #21: the anchors of a question were
  ordered by IDF alone, ties fell back to set iteration order, and the in-scope score moved
  between 8, 9 and 10 of 16 from run to run. It is 9 of 16 on every run now.
- The bot runs BM25 alone, because the dense half needs a 113 MB model the Worker cannot carry. On
  the 20 questions that changes no verdict; on a question phrased in words the corpus never uses,
  the dense half would earn its place and the bot does not have it.

## Demo versus production

This is a workshop project that is honest about being one. It answers real questions from a real
document, and it is deployed where a stranger can open it — but "production" would mean six things
it does not have:

- **Incremental indexing.** Today the index is rebuilt from the whole corpus at load. Production
  needs an ingest path: a new or changed page updates only its own chunks, with the old ones
  retired rather than silently left in.
- **Several sources.** One PDF is the whole world here. Production needs a corpus that grows:
  more documents, several languages, and a per-source freshness marker so a reader can see which
  document an answer came from and how old it is.
- **Permissions.** Everyone who opens the bot sees the same corpus. Production needs to know who
  is asking, and to answer only from the documents that person may read.
- **Monitoring.** The bot logs its branch, its fallbacks and its refusals; nobody watches them.
  Production needs alerts on the refusal rate, on provider failures and on answer latency, and a
  way to see the questions that were refused most often.
- **Evaluation in CI.** The 20 questions and the parity gate run when a person runs them.
  Production needs them to run on every change, and to fail the change when a verdict moves.
- **A cost and rate-limit model that holds under load.** The free tiers are enough for a demo
  audience; a queue of simultaneous users would hit the provider's per-minute limits, and the
  extractive fallback would carry more of the traffic than it does today.

None of these is hidden by the project: the README says what it is, and this list says what it
would take to be more.

## What not to claim in a demo

Three sentences to keep out of your mouth, and the true version of each:

- **Not "it's production-ready".** It is a workshop project that is deployed, and the list above is
  what it would take to be more. Say "it is live and you can try it", not "it is production-grade".
- **Not "it scores 18 out of 20".** That is one measurement of one hosted model on one day. Say
  "on the 20 questions I wrote, it answered 18, and the run is in `docs/evaluation.md`".
- **Not "Arabic retrieval is strong".** It is strong where the question is worded the way the
  document words it: on the four colloquial questions it finds a passage carrying the fact in 3 of
  4, and the fourth is the one it misses. Say that number, not "it handles Arabic".

## Next improvement, not in this build

The chunk schema carries the section, the page and which source lines each chunk came from. It does
not carry which table and which row a line belongs to (`table_number`, `row_index`, `row_headers`).
Adding those fields would mean re-chunking the corpus and re-measuring all 20 questions, so it is
not in this build; a reader who wants to check a table row today opens the chunk in
`data/clean-chunks.jsonl` and reads the row there.
