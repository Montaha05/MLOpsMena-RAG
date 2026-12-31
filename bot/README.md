# The Telegram bot (Cloudflare Worker)

A webhook bot that answers with the **measured system's own engine**: it imports
`../demo/answer.js` and `../demo/data.js` rather than carrying its own copy, so it cannot answer
differently from the Python that `check_parity.py` measures. It runs 24/7 with no server to keep
alive, because Cloudflare calls it when a message arrives, and it is the project's only public
surface.

**It is deployed**, on the owner's Cloudflare account, free plan:

    https://mlops-mena-bot.mlops-mena.workers.dev

The bot is `@mlopsmena_mo_bot`. Both secrets are set on the Worker, and Telegram is pointed at
`POST /telegram` with the matching secret (`getWebhookInfo` shows the URL, no pending updates
and no last error).

Live checks against that URL: `GET /` answers `MLOps MENA bot: webhook at POST /telegram`,
`POST /telegram` with no secret header or the wrong one answers 403, and with the right one
answers 200. A synthetic update pushed through the live URL reaches the Telegram API, which
answers HTTP 400 "chat not found" for the fake chat id it carries - 400 rather than 401, so the
bot token authenticates. What has not happened yet is a real message from a person: the first
one sent to the bot is the last mile, and the Worker answers it in the chat.

## What it needs

Two Worker secrets, set once from your machine — never in this repository, never in a file:

| secret | where it comes from |
|---|---|
| `TELEGRAM_BOT_TOKEN` | BotFather (`/newbot`) → the token it prints |
| `TELEGRAM_WEBHOOK_SECRET` | you choose it: any random string, e.g. `openssl rand -hex 24` |

The webhook secret is the `secret_token` you pass to `setWebhook`. Telegram echoes it in the
`X-Telegram-Bot-Api-Secret-Token` header on every call, and the Worker refuses any request
whose header does not match (403), so only Telegram can make it answer.

## Deploy, in five commands (already done once, for the record)

```bash
cd bot
npm install                     # wrangler, the only dependency
npx wrangler login              # opens the browser once
npx wrangler secret put TELEGRAM_BOT_TOKEN         # paste the BotFather token at the prompt
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET    # paste a random string you generated
npx wrangler deploy             # prints https://<name>.<account>.workers.dev
```

Then point Telegram at it, once, with the same secret:

```bash
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d "url=https://<name>.<account>.workers.dev/telegram" \
  -d "secret_token=$TELEGRAM_WEBHOOK_SECRET"
```

Check it is alive with `curl https://<name>.<account>.workers.dev/` (one line back), then send
the bot a message. `GET /` is public and carries nothing; `POST /telegram` is the only other
route.

The click-path for getting the account id and a deploy token is in
[`../docs/cloudflare-worker.md`](../docs/cloudflare-worker.md).

## What a reply looks like

The bot sends HTML, so every piece of corpus text is escaped. A reply is two parts and nothing else:

    Roadmaps | 7 | homepage text ("Seven roadmaps") | homepage text says 7 but lists 8 names

    <i>المصدر: الأرقام · صفحة 4</i>

1. The quoted passage, verbatim, with no label around it. That is the answer.
2. One source line under it, in italics: the section and page of the passage, in the language of
   the question ("المصدر: الأرقام · صفحة 4" for Arabic, "Source: Statistics · page 3" for English).
   The section is the half of the corpus's bilingual heading that matches the language, without its
   number; an appendix passage is named by its own heading letter. The chunk id stays in the log,
   out of the message.

A refusal is just the refusal, in the language of the question, with the community's channels in it.
Nothing in a reply ever names a model, a provider, a status code or a response body, because there
is no model in this build.

A reply is kept under 3800 characters; if a passage would push it over, it is cut and the source
line is kept.

### Dates

A figure is dated only when the passage that carries it is dated. `datedMarker` (in `worker.js`)
pulls a date or a snapshot marker already written in the quoted line and repeats it verbatim on the
source line, so a dated figure arrives dated. If the quote carries none, nothing is added: no date
is ever invented.

So "54 students" answers without a date (the corpus never dates it), while the LinkedIn figure
answers as "as of 9 Dec 2026" because the row it quotes carries that date.

## Test it without Telegram

```bash
node selfcheck.js
```

Imports the Worker the way Cloudflare does, compares its reply with the engine's answer for all
20 evaluation questions, and checks that a webhook call without the secret — or with the wrong
one — is refused. `python eval/check_parity.py` runs this as part of the release gate.

## The alternative, if you have a server

`src/bot.py` is a long-polling bot for any host that can keep a process running: same answers,
same engine (it calls `answer.py`, the measured path), token read from a file at run time. Use
it when a webhook is inconvenient; it needs nothing from Cloudflare.
