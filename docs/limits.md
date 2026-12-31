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
- The retrieval figures are lower than the ones in `docs/retrieval-report.md` (0.69 / 0.80).
  That report was written when `eval_spec.py` carried an `also_ok` list of duplicate chunks
  that state the same fact; the list is no longer there, so the "any chunk that carries the
  fact" column in `eval/evaluate_retrieval.py` currently repeats the strict column, and the
  reproducible figures are the strict ones: hybrid recall@1 0.44, MRR 0.60. Restoring the
  `also_ok` entries is a data job in `eval/eval_spec.py`, not a code change.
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
- **Not "it scores 13 out of 20" as if that were the whole project.** It is one measurement of this
  branch on the 20 questions I wrote; `main` answers 18 with a model, and both runs are in
  `docs/evaluation.md`. Say which build you mean.
- **Not "Arabic retrieval is strong".** It is strong where the question is worded the way the
  document words it: on the four colloquial questions it finds a passage carrying the fact in 3 of
  4, and the fourth is the one it misses. Say that number, not "it handles Arabic".

## Next improvement, not in this build

The chunk schema carries the section, the page and which source lines each chunk came from. It does
not carry which table and which row a line belongs to (`table_number`, `row_index`, `row_headers`).
Adding those fields would mean re-chunking the corpus and re-measuring all 20 questions, so it is
not in this build; a reader who wants to check a table row today opens the chunk in
`data/clean-chunks.jsonl` and reads the row there.
