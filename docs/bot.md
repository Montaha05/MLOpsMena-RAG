# The Telegram bot

The README is the summary. This file is the detail behind it.

The bot is the project's public surface: a Cloudflare Worker that imports `demo/answer.js` and
`demo/data.js`, so a message gets the measured system's answer, its citation, its refusal and its
damaged-line note. It runs 24/7 with no server, because Telegram calls it when a message arrives.

- `bot/` — the Worker (`worker.js`), its config (`wrangler.toml`), and `selfcheck.js`, which
  proves its reply equals the engine's for all 20 questions and that a call without Telegram's
  secret header is refused.
- `python eval/check_parity.py` is the gate: it fails if the engine's answers drift from the
  Python's, and it runs `bot/selfcheck.js` as its last leg, so a drifting bot fails the gate.
- Its secrets are Worker secrets, never in the repository: `TELEGRAM_BOT_TOKEN` and
  `TELEGRAM_WEBHOOK_SECRET` for every reply, plus `LLM_API_KEY` (and optionally `GROQ_API_KEY`)
  only for the generative branch. The webhook checks the secret header on every request, so only
  Telegram can make the bot answer. The full table is under *Environment variables and secrets*.
- `/start` and `/help` give the same short English welcome, listing what the bot answers and three
  questions to try; `/about` answers in Arabic and English. The command list is set on the bot
  itself, so Telegram shows it in the chat menu.
- The same Worker serves a JSON face on the same engine: `POST /api/chat` with
  `{"question": "..."}` returns `{status, answer, sources: [{section, page, pages, chunk_id}], branch}`,
  and `GET /health` returns `{ok, service, chunks, branch, provider}`. Both are read-only, neither
  reads or returns a secret, and both answer with the same retrieval, the same gate and the same
  citations as the bot's reply.
- The profile card is set through the API, not through BotFather. Short description (the line under
  the name): "Your AI guide to the MLOps MENA community. Ask about courses, roadmaps, events and
  resources." (93 of the 120 characters the API allows). Description (shown in the empty chat):
  "Your AI guide to the MLOps MENA community. Ask me anything about courses, roadmaps, events,
  resources, or community activities. Every answer is quoted from the knowledge base with its
  section and page, and if it is not there I will say so." (239 of 512). Both are set with
  `setMyShortDescription` and `setMyDescription` and read back with `getMyShortDescription` and
  `getMyDescription`.
- Deploy in five commands — see [`bot/README.md`](../bot/README.md); the click-path for the
  Cloudflare account, account id and deploy token is in
  [`docs/cloudflare-worker.md`](cloudflare-worker.md).
- `src/bot.py` is the alternative for anyone with a server: long polling, same answers, same
  engine (it calls `answer.py`).

**The bot is live**: <https://mlops-mena-bot.mlops-mena.workers.dev>, Telegram handle
`@mlopsmena_mo_bot`. Both secrets are set on the Worker, the webhook is registered with the
matching secret, and the live URL answers its health line, refuses any request without that
secret (403) and answers 200 with it. A synthetic update pushed through the live URL reached
the Telegram API, which rejected only the fake chat id it carried, so the chain from an update
to a reply is wired. The first real message sent to the bot is what closes it, and the bot
answers that in the chat.

---
