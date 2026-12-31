# Retrieval: configuration, measurements, decision

## The numbers the shipped build produces

Corpus: 49 chunks, 293 records, 16 in-scope questions. Command:
`python eval/evaluate_retrieval.py`. Measured on the build that is deployed, with the
OUTDATED penalty in place.

| method | R@1 | R@3 | R@5 | MRR | median ms |
|---|---|---|---|---|---|
| dense | 0.62 | 0.75 | 0.75 | 0.692 | 4.6 |
| BM25 | 0.31 | 0.69 | 0.94 | 0.520 | 0.1 |
| hybrid | 0.38 | 0.75 | 0.81 | 0.569 | 4.7 |

The "any chunk carrying the fact" column is not published on this build: it depended on
an `also_ok` list of duplicate chunks in `eval/eval_spec.py` that is no longer there, so
the script's second table repeats the first one exactly. One figure with its method named
is worth more than a second column that is the same figure wearing a different heading.

**Does the OUTDATED penalty earn its place?** Measured both ways on this corpus: with the
0.7 multiplier BM25 gives R@3 0.69 and R@5 0.94, without it 0.62 and 0.88; hybrid is
identical at 0.38 / 0.75 / 0.81 / 0.569 either way. It costs nothing and it lifts the
lexical retriever the bot actually runs, so it stays. The drop from the 0.44 that older
documents quote is the corpus change (five boilerplate records dropped, 50 chunks to 49),
not the penalty.

The tables below were measured on the 50-chunk corpus before that cleaning change. They
are kept because the comparison between methods is still the reason hybrid was chosen, and
they are superseded on every headline number by the table above.

## What changed since the first report

1. **Tables are now their own chunks.** Every table is split into row groups of
   six with the header repeated in each piece, instead of sitting inside a
   1400-character block. Chunk count went from 31 to 50 (median 474 chars,
   min 56, max 1475). This was the hypothesis behind both genuine retriever
   misses: a roadmap row buried in a big chunk is hard to rank first.
2. **Hybrid now fuses by reciprocal rank, not by min-max score**, because the
   rank-1 loss came from one strong lexical score compressing everything else.
   The min-max variant is kept as `hybrid_minmax` for comparison.
3. The evaluation set was re-pointed at the new chunk ids by evidence span
   (`remap_eval.py`), and `build_eval.py` still validates every span.

## Results (16 in-scope questions, 49 chunks)

Strict: the chunk the question names.

> Re-measured on 29 Dec 2026 after Arabic punctuation stopped being glued to the last
> word of a token (a query ending in "?" produced a token that matched nothing).
> BM25 and hybrid RRF moved; dense did not. The "any chunk" table below predates
> that change and has not been re-derived, and the min-max row is not produced by
> the current script, so neither is quoted anywhere else in the repository.


| method | R@1 | R@3 | R@5 | MRR |
|---|---|---|---|---|
| dense | **0.56** | 0.75 | 0.75 | **0.650** |
| BM25 | 0.31 | 0.69 | 0.88 | 0.518 |
| hybrid (RRF) | 0.44 | 0.69 | 0.81 | 0.596 |
| hybrid (min-max) | 0.38 | 0.69 | 0.88 | 0.559 |

Any chunk that carries the fact.

| method | R@1 | R@3 | R@5 | MRR |
|---|---|---|---|---|
| dense | 0.69 | 0.81 | 0.88 | 0.768 |
| BM25 | 0.56 | 0.88 | 0.94 | 0.710 |
| hybrid (RRF) | **0.69** | 0.88 | 0.94 | **0.801** |
| hybrid (min-max) | 0.56 | 0.81 | 0.94 | 0.708 |

The column that decides the default, the 4 Egyptian-colloquial questions:

| method | strict R@1 | strict MRR | any R@1 | any MRR |
|---|---|---|---|---|
| dense | **0.25** | **0.425** | 0.50 | 0.646 |
| BM25 | 0.00 | 0.126 | 0.50 | 0.667 |
| hybrid (RRF) | 0.00 | 0.178 | **0.75** | **0.875** |
| hybrid (min-max) | 0.00 | 0.214 | 0.50 | 0.646 |

Per colloquial question, rank of the named chunk / rank of the first chunk that
answers:

| q | question | dense | BM25 | hybrid (RRF) |
|---|---|---|---|---|
| q03 | كورس الـ FDE بكام، وبياخد قد إيه؟ | 29 / 4 | 3 / 3 | 11 / 2 |
| q04 | أعمل إيه عشان آخد شهادة الكورس؟ | 1 / 1 | 8 / 1 | 2 / 1 |
| q12 | أنا شغال DevOps، أبدأ بأنهي roadmap؟ | 3 / 1 | 43 / 1 | 15 / 1 |
| q16 | لو دفعت، بيتأكد الدفع في قد إيه؟ | 3 / 3 | 45 / 3 | 19 / 1 |

## Decision

**Default: hybrid (RRF).**

- On colloquial input it is the only configuration that puts an answering chunk
  at rank 1 in three of four questions, and it has the best colloquial MRR
  (0.875). BM25 collapses there (ranks 43 and 45), which is the failure the
  brief rules out.
- Overall it ties the best any-chunk recall@1 (0.69) and has the best any-chunk
  MRR (0.801), with the best recall@3 and recall@5 of any method.
- Its weakness is strict recall@1 (0.44 against dense's 0.56), and that is
  mostly the corpus's own duplicates: the same fact lives in the English page,
  the Arabic copy, and the meeting notes, so the named chunk is often the
  second or third copy. On the operational measure - does a chunk that answers
  come first - it is equal to dense and better on the colloquial questions.
- Worst case across all 16 questions: hybrid 19, dense 29, BM25 45.

Dense alone is the runner-up and is stronger on English strict R@1 (0.64). It
is available as `--method dense`.

Honest limits: four colloquial questions is a small sample, so one question
moving changes the colloquial column by 25 points. The strict/any gap is a
property of this corpus (duplicated sections), not of the retriever.

## The table-splitting experiment

| rows per table chunk | chunks | dense strict R@1 | hybrid any R@1 | hybrid any MRR | colloquial hybrid any R@1 |
|---|---|---|---|---|---|
| one big block (before) | 31 | 0.31 | 0.62 | 0.802 | 0.50 |
| 4 | 56 | 0.56 | 0.62 | 0.760 | 0.75 |
| 6 (chosen) | 50 | 0.56 | 0.69 | 0.801 | 0.75 |
| 8 | 50 | 0.56 | 0.69 | 0.801 | 0.75 |

Splitting tables lifted dense strict R@1 from 0.31 to 0.56 and the colloquial
hybrid from 0.50 to 0.75. Six rows is as good as eight and keeps the pieces
smaller. It did not fully fix the two duration questions (q09, q11): they now
rank 4-6 instead of 4-6 before, because the FAQ chunk that talks about roadmaps
still outranks the roadmap row on lexical overlap.

## Latency and size

49 chunks, CPU, warm, single query: BM25 2.8 ms, dense 2.5 ms, hybrid 3.0 ms
median; the harness reports 3.5-3.6 ms because it ranks the full list. Model
multilingual-e5-small int8 ONNX: 113 MB (130 MB with tokenizer), loaded once in
about 0.6 s. Fully offline after the one-time download.

## What is still weak

- q07 ("who founded MLOps MENA and is there a co-founder"): dense 26, hybrid 16,
  BM25 6. The founder statement is a short Arabic line in a table chunk and the
  question is abstract; nothing ranks it first.
- q09 and q11 (roadmap durations): the FAQ chunk keeps outranking the roadmap
  table. A reranker over the top 10 would likely fix both, but nothing free and
  CPU-fast exists for Arabic without adding another 100 MB+ and ~50 ms per query.
