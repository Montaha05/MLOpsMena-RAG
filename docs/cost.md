# What it costs

The README is the summary. This file is the detail behind it.

Everything that ships is free and runs on the machine it is installed on.

| what | service | free tier / limit that applies | expected monthly cost |
|---|---|---|---|
| PDF extraction, chunking, retrieval, answering, evaluation | local Python, CPU only | none — no service is called | **$0** |
| embeddings | `intfloat/multilingual-e5-small`, ONNX int8, run locally | none — the model file is read from disk | **$0** |
| the Telegram bot | Cloudflare Workers, free plan | the request and CPU limits are Cloudflare's and this project does not quote them: [Cloudflare's limits page](https://developers.cloudflare.com/workers/platform/limits/) owns them. One request per message, and no other call | **$0** on the free plan |


The bot's cost being zero is not a marketing line, it is a property of the design: 50 chunks and a
BM25 index fit inside one Worker, so there is no vector database, no inference service and no
server to pay for. Nothing in this branch can cost money, which is exactly
why the shipped answer layer does not use one.

---

## What happens when a free-tier limit is hit

The system degrades in a fixed order, and every step of it is free:

1. **A 429 or a 5xx from the model provider** is retried twice on the same model with a short
   backoff, then on the next model in the list (three Gemini names, three Groq names).
2. **If the second provider has a key**, the same question goes to it with the same prompt.
3. **If neither answers**, the extractive path answers: the same retrieved passages, a verbatim
   quote, no model call, no quota. The reply then ends with one short sentence saying the model
   is busy and the answer is quoted from the file, so a reader knows which path answered.
4. **Retrieval has no quota at all.** BM25 is arithmetic, and the embedding model runs on the
   CPU of the machine serving the request, so a day with no model quota still answers - at the
   extractive branch's score, not the LLM branch's.

Nothing in that chain needs a card. The failure mode of a hit limit is a lower-quality answer,
never a bill and never an error page.
