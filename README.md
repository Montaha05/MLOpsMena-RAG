# MLOps MENA — the no-LLM build (BM25 + quoted answers)

**This is the `no-llm` branch of the MLOps MENA assistant.** It retrieves with BM25 over 50 chunks and answers by quoting the document, with the section and page: no language model, no API key, no network call anywhere in the path.
It scores **13 of 20** on the project's 20 questions. `main`, which puts a language model on the same retrieval and the same answer layer, scores **18 of 20**.

## Run it and test it

Two commands. No bot, no key, no model file, nothing to install beyond `requirements.txt`.

```bash
python src/answer.py --method=bm25 "How many LinkedIn followers does MLOps MENA have?"
node demo/parity.js
```

The first prints one answer as JSON: the quoted line, its section, its page, its chunk id. The second runs all 20 evaluation questions through the same engine the bot uses and prints a pass/fail line for each: 13 PASS, 7 FAIL.

## The comparison the project asks for

| build | score | what the model adds | what it costs | latency | hallucination risk |
|---|---|---|---|---|---|
| **`no-llm`, this branch** | **13 / 20** | nothing, and it does not need to | $0, no network, no key | milliseconds | none by construction: the answer is a quote from the chunk it cites |
| **`main`, with the language model** | 18 / 20 | fluent phrasing, synthesis across two passages, questions whose wording is not in the document | one free-tier call per reply, two when the quote needs a retry | one round-trip, about a second | real, and guarded: a non-verbatim quote, an invented date or an invented source is rejected and retried once |

## Limits of this build

- **The answer is literal.** It quotes a window of consecutive lines and names the section and page; when the question is worded the way the document words it, that is enough (9 of 16 in-scope questions). When the wording drifts, it misses, and it refuses rather than guessing.
- **Colloquial Arabic is partial.** On the four colloquial questions it finds a passage carrying the fact in 3 of 4; the fourth is the one it misses.
- **BM25 only.** There is no dense half here, so a question written in words the corpus never uses will miss where an embedding would have found it. On these 20 questions it changes no verdict.
- **One document, no permissions.** Everyone sees the same corpus, and the corpus is one 19-page PDF.

The detail behind every number is in `docs/`: `evaluation.md` for the 20 questions, `parity.md` for how this engine is held to the Python, `limits.md` for what the project does not do.

## What is not here

The model, its prompt, the guards that check its quote and its dates, the deployed bot, and the cost table for a hosted provider. Those are on `main`. This branch is the same retrieval and the same answer layer with that layer removed, and it is the path `main` falls back to when the model fails.

---

MIT licensed, see [LICENSE](LICENSE). Copyright © 2026 Montaha Otify.

The MLOps MENA name and logo belong to the community; this is an independent project built on their public knowledge base.
