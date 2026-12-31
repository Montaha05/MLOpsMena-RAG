# Extractive (no-LLM) answers: pass/fail

pass 15/20 at coverage threshold 0.5; leave-one-out 14/20

| q | scope | lang | status | coverage | verdict | why | section | pages | quote |
|---|---|---|---|---|---|---|---|---|---|
| q01 | in | en | answered | 0.607 | PASS | quoted the fact | 2. Statistics — community size (الأرقام) | [3] | LinkedIn followers (live page) \| 7,388 \| linkedin.com/company/mlops-mena, 9 Dec 2026 \| newer than the homepage figure |
| q02 | in | en | answered | 0.616 | PASS | quoted the fact | 2. Statistics — community size (الأرقام) | [3] | YouTube subscribers \| 3.52K \| YouTube channel, 9-12-2026 \| i.e. ≈3,520 / YouTube videos \| 108 \| YouTube channel \| 108 فيديو |
| q03 | in | ar-EG | answered | 1.0 | PASS | quoted the fact | 6. Courses — Arabic catalogue, page 10 | [10] | كورس 6:Forward Deployed Engineer (FDE) أسابيع، 5 ساعات في الأسبوع، Mid إلى Senior، السعر 5000 |
| q04 | in | ar-EG | answered | 1.0 | FAIL | quote lacks ['80'] | 6. Courses — Arabic catalogue, page 10 | [10] | كورس ال :MLOps Practitioner مجاني، بالسرعة اللي تناسبك (self-paced)، 12 درس فيديو، المستوى Junior / إلى .Mid شهادة حضور (Certificate of Attendance) بتطلع أوتوما |
| q05 | in | en | answered | 0.654 | PASS | quoted the fact | 12. Policies — Refunds (سياسة الاسترداد) | [17] | Paid courses. Full refund any time before the course starts. After the start: full refund if you cancel / within 7 days of the first session (self-paced courses |
| q06 | in | en | answered | 1.0 | PASS | quoted the fact | 4. Notes — content sync (compiled notes, | [7] | * capstone submission deadline: Sunday 13 December, 7:00 pm Cairo time (homepage |
| q07 | in | en | answered | 0.821 | PASS | quoted the fact | 5. MLOps MENA Academy — academy.mlopsmen | [8] | Aya Nasser Salama (Founder, Senior MLOps Engineer); Abdallah Elmalawany (DevOps Engineer); / Mahmoud Sharif (DevOps Engineer); Mohamed Rashad (Engineering Lead  |
| q08 | in | en | answered | 1.0 | PASS | quoted the fact | 3. Team & leadership — (فريق العمل) CURR | [5] | AI Content Lead (roadmaps, articles, session materials) \| Zakaria Ahmed / AI Research Lead (research direction, papers the community reads & publishes, academi |
| q09 | in | en | answered | 1.0 | FAIL | quote lacks ['6-9', '51'] | 11. FAQ / الأسئلة الشائعة | [16] | A: Not for the community or the roadmaps. The Basic MLOps Engineer Roadmap starts from / programming fundamentals. The MLOps Practitioner course expects basic P |
| q10 | in | en | declined | 0.714 | FAIL | declined an answerable question | — | — | The community publishes open-source learning roadmaps — the homepage paragraph says "Seven / roadmaps" but the roadmaps page lists 8, with 322 free resources in |
| q11 | in | en | answered | 1.0 | PASS | quoted the fact | 7. Roadmaps / خرائط التعلم | [11] | Roadmap \| Level \| Time \| Phases \| Resources / DevOps to MLOps Transition \| DevOps → MLOps \| 5–3 شهور، 15–10 ساعة أسبوعيا \| 5 \| 31 |
| q12 | in | ar-EG | answered | 1.0 | FAIL | quote lacks ['devops to mlops'] | 7. Roadmaps / خرائط التعلم | [12] | Which roadmap should I start with? / ؟roadmap أبدأ بأنهي / لو جديد في المجال: Basic MLOps Engineer Roadmap (حوالي 6–9 شهور، 10–15 ساعة في الأسبوع) — أول / backe |
| q13 | in | ar | answered | 0.669 | PASS | quoted the fact | 8. Live sessions | [13] | Docker Deep Dive \| 22 أغسطس 2026 \| 3 h 5 min \| Mahmoud Sharif, Aya Nasser Salama |
| q14 | in | en | answered | 0.52 | PASS | quoted the fact | 4. Notes — content sync (compiled notes, | [7] | - #2 Attention Is All You Need pt 1 - Eng. Ahmed Abdelaal - - 28 نوفمبر 2026 2h53m / - who owns paper club officially? research lead (Khadija) owns "papers the  |
| q15 | in | en | answered | 0.705 | PASS | quoted the fact | 4. Notes — content sync (compiled notes, | [7] | * BOOK CLUB: we are reading "Designing Machine Learning Systems" (Chip Huyen, O'Reilly |
| q16 | in | ar-EG | answered | 0.569 | FAIL | quote lacks ['1-2 business days'] | 5. MLOps MENA Academy — academy.mlopsmen | [8] | Vodafone Cash (محفظة موبايل) وارفع إثبات الدفع. 3) الفريق بيراجع الدفع عادة خلال 2–1 يوم عمل. 4) الكورس بيظهر |
| q17 | out | ar-EG | declined | 1.0 | PASS | declined | — | — | MLOps MENA — Knowledge Base / قاعدة معرفة مجتمع ام ال اوبس مينا |
| q18 | out | en | declined | 0.47 | PASS | declined | — | — | The ML Ops Mena community has more than 4000+ engineers (WhatsApp 4K+), around 900+ people on / Discord and the course students are 1.2k+. [numbers copied from  |
| q19 | out | en | declined | 0.092 | PASS | declined | — | — | - who owns paper club officially? research lead (Khadija) owns "papers the community / reads" — not confirmed as club lead / * ACADEMY: FDE + LLMOps program app |
| q20 | out | en | declined | 0.456 | PASS | declined | — | — | MLOps MENA is one of the larger bilingual ML communities in the region. (the "one of the larger" claim is opinion, / not a published fact) / Disclaimer. Statist |
