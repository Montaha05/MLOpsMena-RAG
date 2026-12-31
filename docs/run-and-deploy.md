# Run it, and deploy it

The README is the summary. This file is the detail behind it.

## Run it locally

```bash
pip install -r requirements.txt

# 1. rebuild the clean corpus from the PDF (the PDF is not in this folder)
python src/extract.py mlops-mena-knowledge-base-messy.pdf -o data/clean.jsonl --check
#    --check re-runs ten anchor strings and prints PASS/FAIL

# 2. rebuild the chunks
python src/chunker.py

# 3. put the embedding model here, once, offline after that
#    models/e5-small/onnx/model_quantized.onnx  and  models/e5-small/tokenizer.json
#    (intfloat/multilingual-e5-small, ONNX export by Xenova, int8, ~113 MB)

# 4. ask
python src/ask.py "ايه سعر كورس FDE؟"         # retrieval only
python src/answer.py "ايه سعر كورس FDE؟"      # answer with citation, or refusal

# 5. measure
python eval/evaluate_retrieval.py
python eval/evaluate_answers.py
python eval/build_readme_table.py  # rewrite the 20-question table below from that run
python eval/export_demo.py         # rebuild the bot's data files from data/
python eval/check_parity.py        # the bot's engine and the Python must agree, or this fails
```

Steps 1 and 3 need the PDF and the model file; the corpus and the chunks are committed, so
steps 4 and 5 run from a fresh clone once the model is in place. `python eval/check_parity.py` needs
Node for the bot's side; without the model it skips the hybrid leg and still checks the engine
against BM25.

The bot's engine can be run on its own, without Python's retrieval stack:

```bash
node demo/parity.js               # the engine over the 20 questions, as a table
node bot/selfcheck.js             # the Worker's replies against the engine's words
```

---

## Deploy it

The deployable artifact is the Telegram bot: one Cloudflare Worker, no server to keep running and
no build step beyond the deploy itself. [docs/bot.md](bot.md) has the commands, the two secrets and
the click-path for the Cloudflare account; [docs/cloudflare-worker.md](cloudflare-worker.md) has
the account, id and token setup in full.

There is no website to deploy. The static page that used to live in `demo/` was removed on 30
December 2026, so the bot is the only public surface and the only link to share.

After a deploy, `GET /health` on the Worker URL is the first thing to open: it reports the chunk
count, the branch that is live and which provider is configured. `POST /api/chat` answers the same
question the bot would. `DEPLOYMENT.md` is the full step-by-step for the deploy.

The Python side is a command-line tool, not a service: there is nothing to deploy and no
endpoint to expose.

---

## Environment variables and secrets

**The Python pipeline needs no key and no environment variable.** It runs offline; the only
thing it needs from outside is the embedding model file in step 3 of *Run it locally*. The
optional generative path reads its key from a **file** you name, never from the repository:
`python src/answer.py --llm --key-file /path/to/key "سؤالك"`. The file is read at run time, used
for that call and never logged or written anywhere.

**The Telegram bot runs on a Worker, so its secrets live in the Worker.** They are set once from
your machine with `wrangler secret put <NAME>` and never appear in this repository:

| name | where it comes from | needed for |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | BotFather, `/newbot` | every reply |
| `TELEGRAM_WEBHOOK_SECRET` | you choose it: `openssl rand -hex 24` | every reply; Telegram echoes it in a header and the Worker refuses a request without it |
| `LLM_API_KEY` | Google AI Studio (Gemini free tier) or Groq | the generative branch only |
| `GROQ_API_KEY` | console.groq.com | optional: the second provider, used only when the first fails |
| `ANSWER_BRANCH` | a plain Worker variable, not a secret: `generative` or unset | optional; unset means the extractive path answers |

No key, token or credential is in any file in this repository, and none is written to one. The
Worker's own deployment is described in `docs/cloudflare-worker.md`.

---
