<div align="center">

<img src="docs/images/banner.jpg" alt="MLOps MENA RAG Assistant: bilingual AI knowledge assistant" width="100%">

<h1>MLOps MENA RAG Assistant</h1>

<p>A bilingual Arabic and English Retrieval-Augmented Generation assistant that answers questions about the MLOps MENA community from its own 19-page document, and names the section and page every answer came from.</p>

<p>
<a href="https://www.python.org/"><img src="https://img.shields.io/badge/python-3.11-3776ab?logo=python&logoColor=white" alt="Python 3.11"></a>
<a href="docs/run-and-deploy.md"><img src="https://img.shields.io/badge/runs%20on-CPU-4b5563" alt="Runs on CPU"></a>
<a href="docs/cost.md"><img src="https://img.shields.io/badge/cost-%240-2f7d4f" alt="Cost: $0"></a>
<a href="https://t.me/mlopsmena_mo_bot"><img src="https://img.shields.io/badge/telegram-@mlopsmena__mo__bot-26a5e4?logo=telegram&logoColor=white" alt="Telegram bot"></a>
<a href="docs/evaluation.md"><img src="https://img.shields.io/badge/tests-passing-2f7d4f" alt="Tests passing"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f7d4f" alt="License: MIT"></a>
</p>

</div>

- [What it is](#-what-it-is) · [Results](#-results) · [Live](#-live) · [Quick start](#-quick-start)
- [What is verified](#-what-is-verified) · [Guard examples](#-guard-examples) · [Why these choices](#-why-these-choices)
- [Limits](#-limits) · [Demo versus production](#-demo-versus-production) · [Documentation](#-documentation)
- Two branches, one system: `main` is the full build with the language model, `no-llm` is the same
  system with no model in it, [details](#-the-two-branches)

---

## 🌍 What it is

MLOps MENA RAG Assistant answers questions about the MLOps MENA community in Arabic or English, from
the community's own 19-page document, and names the section and page every answer came from. When the
document cannot answer, it says so and points at the community's channels instead of guessing.

The project ships two retrievers over the same 49 chunks. **BM25** lexical search is what the live
Telegram bot and the web chat run, because it fits inside a Cloudflare Worker with no model file. The
Python engine also carries **hybrid** search, BM25 fused with multilingual E5 dense embeddings, for
anyone running it where the 113 MB model fits. Both answer in the language of the question, Egyptian
colloquial included.

Alongside them the repository holds the extraction and cleaning pipeline, chunking and indexing with a
section and page on every chunk, the retrieval and answer evaluation on 20 questions, the `no-llm`
branch with its comparison, and the Telegram bot and JSON API.

<div align="center">
<img src="docs/images/bot.png" width="300" alt="The bot on Telegram: profile photo, name, username, short description and a START button">
<br><em>The bot on Telegram. Its description, short description and command list are set through the API.</em>
</div>

What it does, in four lines:

- **Every answer is a quote** with the section and page it came from.
- **It refuses** when the document cannot answer, and points at the community's channels instead.
- **The model is optional and measured both ways**: 19 of 20 with it, 15 of 20 without it, on the same 20 questions.
- **It runs at zero cost**: CPU only, open-source models, free tiers.

## 📊 Results

| build | score | what the model adds | what it costs | latency | hallucination risk |
|---|---|---|---|---|---|
| **`main`, with the language model** | **19 / 20** | fluent phrasing, synthesis across two passages, questions whose wording is not in the document | one free-tier call per reply, two when the quote needs a retry | one round-trip, about a second | real, and guarded: a non-verbatim quote, an invented date or an invented source is rejected and retried once |
| **`no-llm` branch, extractive only** | 15 / 20 | nothing, and it does not need to | $0, no network, no key | milliseconds | none by construction: the answer is a quote from the chunk it cites |

Try both paths on the live bot: send `/compare` and then a question, and it replies with the
extractive answer first (no model, a quote and a source line) and the model answer second.
The JSON API takes the same switch: `POST /api/chat` with `{"question": ..., "branch": "extractive"}`
or `"generative"`, defaulting to the deployment's own setting.

The 19 is the score when every call reaches the provider. When the provider fails, times out, or
returns a quote that is not in the passage it cites, that one reply is answered by the extractive
path instead and the reply says so; the eval counts those replies and the run on the deployed build
had one, on an out-of-scope question that passed. A build where every call failed would score the
extractive 14, not zero, and it would never invent an answer.

Retrieval, hybrid: **R@1 0.38 · R@3 0.75 · R@5 0.81 · MRR 0.569** on the 49-chunk corpus. Every
number is produced by a command in [What is verified](#-what-is-verified).

## 🚀 Live

**Telegram bot**: [@mlopsmena_mo_bot](https://t.me/mlopsmena_mo_bot). Open it, ask in Arabic or
English, nothing to install and nothing to run.

**Web chat**: https://mlops-mena-bot.mlops-mena.workers.dev/ . The same engine in a browser page, with
the same answers and the same source line under each one.

**JSON API**, on the same Worker and the same engine: `POST /api/chat` with `{"question": "..."}`
returns `{status, answer, sources: [{section, page, chunk_id}], branch}`, and `GET /health` returns
the corpus size and which provider is configured. No secret is read or returned by either.
`DEPLOYMENT.md` is the step-by-step for the deploy.

When the free tier is exhausted or the provider is down, the bot degrades to the quoted
answer and says so in one line; it never returns an error page.

## ⚡ Quick start

Four commands. None of them needs the PDF or the embedding model. They run the bot's engine and
the checks against the corpus already in `data/`.

```bash
pip install -r requirements.txt
python eval/export_demo.py --check             # the bot's data matches the corpus
python eval/check_parity.py                    # the bot's engine and the Python agree on all 20
node bot/selfcheck.js                          # the bot replies with the engine's words
```

The full pipeline is in [docs/run-and-deploy.md](docs/run-and-deploy.md), with the deploy steps and
the environment variables. Two files are not in the repository because they are large: the source
PDF (put it in the project root before step 1) and the embedding model (one download, ~113 MB). The
clean corpus and the chunks built from it **are** committed, so everything after step 1 runs from a
fresh clone, and `python src/answer.py --method=bm25 "<question>"` answers with no model at all.

## ✅ What is verified

| claim | number | how it is checked |
|---|---|---|
| pages in the source document | 19 | `pdfinfo <pdf>` |
| clean records after the pipeline | 298 | `wc -l data/clean.jsonl` |
| chunks, each with its section and page | 50 | `wc -l data/clean-chunks.jsonl` |
| cleaning anchors still present | 10 of 10 | `python src/extract.py <pdf> -o data/clean.jsonl --check` |
| Arabic-Indic numerals normalised | 61 runs · 9 corrected · 4 flagged | `docs/dates-numerals-audit.md` |
| 20 questions, with the model (`main`) | 19 / 20 | `python eval/evaluate_llm.py --key-file <key>` |
| 20 questions, no model (`no-llm` branch) | 15 / 20 | `python eval/evaluate_answers.py` |
| retrieval, hybrid | R@1 0.38 · R@3 0.75 · R@5 0.81 · MRR 0.569 | `python eval/evaluate_retrieval.py` |
| the bot's engine and Python agree on all 20 | 20 / 20 | `python eval/check_parity.py` |
| the bot replies with the engine's words | 20 / 20 | `node bot/selfcheck.js` |
| the bot's data matches the corpus | up to date | `python eval/export_demo.py --check` |

## 🛡️ Guard examples

**A question the document cannot answer**: `Who is the CEO of OpenAI?`

> This is not in the knowledge base, so I will not guess. Ask the community: hello@mlopsmena.com,
> or the academy contact page academy.mlopsmena.com/en/contact.

**An answer you can check**: `How many LinkedIn followers does MLOps MENA have?`

> LinkedIn followers (live page) | 7,388 | linkedin.com/company/mlops-mena, 9 Dec 2026 | newer
> than the homepage figure

with `2. Statistics — community size (الأرقام) · page 3 · chunk c005` under it. Open that chunk in
`data/clean-chunks.jsonl` and the quoted line is there, unchanged.

## 📁 What is inside

| path | what it is |
|---|---|
| `src/` | extract, chunk, embed, retrieve, answer |
| `eval/` | the 20 questions, the scoring, the parity gate |
| `demo/` | the answer engine the bot imports: `answer.js`, `data.js`, `eval-set.js`, `parity.js`. Not a web page |
| `bot/` | the Telegram bot, a Worker that imports `demo/` |
| `docs/` | the detail behind every number here |

## 🧭 Why these choices

- **PyMuPDF for letters, pdfplumber for geometry, not pdftotext and not OCR.** pdftotext breaks
  lam-alef here, and OCR reads a digital PDF worse than the PDF reads itself. [decisions](docs/decisions.md)
- **49 chunks, one per section-or-table unit.** A quote stays inside one topic, and the whole index
  is small enough to ship inside the Worker. [decisions](docs/decisions.md)
- **Hybrid retrieval over dense alone.** On the four colloquial questions hybrid finds a chunk
  carrying the fact in 3 of 4, against 2 of 4 for either method alone. [retrieval](docs/retrieval-report.md)
- **The model is a layer on top, never the floor.** Retrieval, the quote and the refusal are
  extractive; the model only rephrases what those already found, and it falls back to the
  extractive reply when it fails. [decisions](docs/decisions.md)
- **The refusal rule is part of the answer.** A fact the document marks unpublished is reported as
  unpublished. [decisions](docs/decisions.md)

## 🧩 The two branches

`main` is the full build: hybrid retrieval (BM25 + E5), an extractive answer layer, and a language
model on top of it that turns the retrieved passages into a fluent answer, in the language of the
question, with the same section, page and quote underneath. If the model is unavailable, rate-limited
or produces a quote that is not verbatim, the reply falls back to the extractive answer and says so.

`no-llm` is the same system with no language model in it at all: no key, no network, no model call.
It is the same code path `main` falls back to, and it scores 15 of 20 against `main`'s 19 of 20 on
the same 20 questions, in [docs/evaluation.md](docs/evaluation.md).

The model can be turned off on `main` by removing `ANSWER_BRANCH=generative` from the Worker (any
other value, or none, means extractive), or by leaving `--llm` off on the command line.

## ⚠️ Limits

- **Without the model the answer is literal**: 9 of 16 in scope, and it misses wording that drifts
  from the document's. That is what the `no-llm` branch is for, and what the full build falls back to.
- **With the model it is a hosted service**: one question fell back on a provider error, one answered
  with the wrong fact, and the free tier is somebody else's quota.
- **One document, no permissions**: everyone sees the same corpus.

[docs/limits.md](docs/limits.md) has the detail.

## 🏭 Demo versus production

A workshop project that says so. Production would need incremental indexing, several sources,
per-user permissions, monitoring, evaluation in CI and a cost model that survives load, each
spelled out in [docs/limits.md](docs/limits.md#demo-versus-production).

## 📚 Documentation

| file | what it covers |
|---|---|
| [architecture.md](docs/architecture.md) | how a question flows, the pipeline in order, the layout |
| [run-and-deploy.md](docs/run-and-deploy.md) | run locally, deploy, environment variables |
| [evaluation.md](docs/evaluation.md) | the 20 questions, the scores, the parity gate |
| [bot.md](docs/bot.md) | the Telegram bot and how it is deployed |
| [parity.md](docs/parity.md) | how the Python and the bot's engine are held together |
| [cost.md](docs/cost.md) · [limits.md](docs/limits.md) | every free tier; what it does badly |
| [decisions.md](docs/decisions.md) | why each tool and method was chosen |

---

MIT licensed, see [LICENSE](LICENSE). Copyright © 2026 Montaha Otify.

The MLOps MENA name and logo belong to the community; this is an independent project built on their public knowledge base.

## Compare the two paths yourself

1. **In the chat.** Send the bot `/compare` and then your question, on one line:

   `/compare How many roadmaps are there?`

   It replies with two labelled blocks on the same corpus: `1) extractive, no model, quote only`
   and `2) generative, with the model`, each with its own source line. If the model path falls back,
   its block says so and names the reason.

2. **In the API.** Send the same body twice, changing only `branch`:

   ```
   curl -X POST https://mlops-mena-bot.mlops-mena.workers.dev/api/chat \
     -H "Content-Type: application/json" \
     -d '{"question": "How many roadmaps are there?", "branch": "extractive"}'
   ```

   With `"extractive"` the reply is a quote from the retrieved chunk, the same shape with `"generative"`.
   `branch` is optional and defaults to the deployment's own `ANSWER_BRANCH`; a value that is neither
   is ignored. The `branch` field in the response says which path actually answered, and `note` is
   present when the model fell back.

3. **The full comparison.** `docs/evaluation.md` holds the 20-question table for both branches, written
   by `eval/build_readme_table.py` from `eval/results/answer-results.json`; `eval/results/llm-comparison.md`
   holds the same questions with the model. The model adds fluent phrasing and answers questions whose
   wording is not in the document; it costs one free-tier call per reply, about a second, and it is
   guarded against invented quotes, dates and sources.
