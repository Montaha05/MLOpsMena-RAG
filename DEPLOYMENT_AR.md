# خطوات النشر — بالعربي

المشروع ده بيشتغل على Cloudflare Worker واحد، والبوت شغّال بالفعل. اللي تحت هو اللي محتاجة تعمليه،
واللي تتأكدي منه بعد كده.

## 1. المستودع على GitHub

1. أنشئي Repository جديد اسمه `mlops-mena-rag`.
2. ارفعي **محتويات** المجلد اللي جوّه الـzip، مش المجلد نفسه: `README.md`, `src/`, `bot/`, `demo/`,
   `docs/`, `data/`, `eval/`, `requirements.txt`, `LICENSE`.
3. اعملي Commit.
4. ما ترفعيش أي توكن أو مفتاح، ولا ملف `.env` أو `.dev.vars`. المفاتيح مكانها Worker Secrets فقط.

## 2. التأكد إن البوت شغّال

- الرابط: `https://mlops-mena-bot.mlops-mena.workers.dev`
- افتحي `https://mlops-mena-bot.mlops-mena.workers.dev/health` — لازم يرجع `"ok": true` و`"chunks": 50`.
- افتحي البوت في تلجرام: [@mlopsmena_mo_bot](https://t.me/mlopsmena_mo_bot)، وابعتي سؤال.
- الرد الصح = الاقتباس، وتحته سطر المصدر (القسم والصفحة)، وتحته الاقتباس مطوي.

## 3. الأسرار (لو احتجتِ إعادة النشر من حسابك)

من Cloudflare: **Workers & Pages** → `mlops-mena-bot` → **Settings** → **Variables and Secrets** →
**Add** → نوعها **Secret**:

| الاسم | من فين |
|---|---|
| `TELEGRAM_BOT_TOKEN` | BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | قيمة عشوائية طويلة تختاريها |
| `LLM_API_KEY` | Google AI Studio (Gemini) أو Groq |
| `GROQ_API_KEY` | اختياري: مزوّد ثانٍ لو الأول فشل |

القواعد: التوكن والمفاتيح ما تتكتبش في المستودع، ولا في الشات، ولا في لقطة شاشة. لو انكشف مفتاح،
اعملي واحد جديد من عند المزوّد والقديم يتلغي.

## 4. إعادة النشر (اختياري)

من مجلد `bot/`:

```bash
npx wrangler deploy
```

أول مرة بس بيسألك تسجيل الدخول على حساب Cloudflare. الـwebhook المسجّل عند تلجرام بيفضل زي ما هو،
مش محتاج تعمليه تاني.

## 5. علامات النجاح

- `/health` بيرجع `ok: true` و`chunks: 50`.
- سؤال من الملف بيرجع باقتباس وسطر مصدر.
- سؤال من برّه الملف بيرجع الردّ: "This is not in the knowledge base, so I will not guess" أو نسخته
  بالعربي.
- `/api/chat` بيرجع JSON فيه `answer` و`sources`، وكل مصدر فيه `section` و`page`.
