# Deployment

The whole project runs on one Cloudflare Worker, and the bot is already live. What follows is what
you have to do, and what to check afterwards.

## 1. The repository on GitHub

1. Create a new repository called `mlops-mena-rag`.
2. Upload the **contents** of the folder inside the zip, not the folder itself: `README.md`, `src/`,
   `bot/`, `demo/`, `docs/`, `data/`, `eval/`, `requirements.txt`, `LICENSE`.
3. Commit.
4. Do not upload any token or key, and no `.env` or `.dev.vars` file. Keys belong in Worker Secrets
   only.

## 2. Check the bot is up

- URL: `https://mlops-mena-bot.mlops-mena.workers.dev`
- Open `https://mlops-mena-bot.mlops-mena.workers.dev/health`. It must return `"ok": true` and
  `"chunks": 49`.
- Open the bot in Telegram: [@mlopsmena_mo_bot](https://t.me/mlopsmena_mo_bot) and send a question.
- A correct reply is the quote, then a source line under it (section and page), then the quote
  folded.

## 3. The secrets (only if you redeploy from your own account)

In Cloudflare: **Workers & Pages** -> `mlops-mena-bot` -> **Settings** -> **Variables and Secrets** ->
**Add**, type **Secret**:

| Name | Where it comes from |
|---|---|
| `TELEGRAM_BOT_TOKEN` | BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | any long random string you choose |
| `LLM_API_KEY` | Google AI Studio (Gemini) or Groq |
| `GROQ_API_KEY` | optional: a second provider used when the first fails |
| `ANSWER_BRANCH` | optional: `generative` (default) or `extractive` |

Rules: the token and the keys are never written into the repository, never into the chat, never into
a screenshot. If a key is exposed, create a new one at the provider and revoke the old one.

## 4. Redeploying (optional)

From the `bot/` folder:

```bash
npx wrangler deploy
```

The first time it asks you to log in to your Cloudflare account. The webhook already registered with
Telegram stays as it is; you do not register it again.

If you need to register it yourself:

```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://mlops-mena-bot.mlops-mena.workers.dev/telegram", "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"}'
```

The `secret_token` must match the `TELEGRAM_WEBHOOK_SECRET` secret exactly. If it does not, Telegram's
updates reach the Worker and the Worker answers `401`, so the bot looks dead in the app while
`/health` still says `ok`. That is the step that goes wrong most often.

`ANSWER_BRANCH` switches which path answers a question: `generative` (the default, the language model
writes the answer and the program attaches the source line) or `extractive` (the program assembles
the answer from the retrieved passage with no model call). Changing it needs a redeploy. To compare the two paths without redeploying, send the bot `/compare` and then a
question, or post `{"question": ..., "branch": "extractive"}` to `/api/chat`.

## 5. Signs it worked

- `/health` returns `ok: true` and `chunks: 49`.
- A question the file answers comes back with a quote and a source line.
- A question from outside the file comes back with: "This is not in the knowledge base, so I will not
  guess", or its Arabic version.
- `/api/chat` returns JSON with `answer` and `sources`, and every source carries `section` and `page`.
